//! The client identity: PEM, PKCS#12 or (macOS) a keychain identity, as a rustls certified key.

use crate::cert::{self, pem_blocks};
use crate::frame::{Identity, MAX_PEM_CHAIN_CERTS};
use crate::p12::{self, P12Error};
use crate::status::{Code, Failure};
use rustls::client::ResolvesClientCert;
use rustls::pki_types::{CertificateDer, PrivateKeyDer, PrivatePkcs1KeyDer, PrivatePkcs8KeyDer, PrivateSec1KeyDer};
use rustls::sign::{CertifiedKey, SigningKey};
use rustls::SignatureScheme;
use std::sync::Arc;

fn refused(reason: &'static str) -> Failure {
    Failure::because(Code::Identity, reason)
}

/// Loads the identity, or `None` for `identity: none`.
pub fn load(identity: &Identity) -> Result<Option<Arc<CertifiedKey>>, Failure> {
    match identity {
        Identity::None => Ok(None),
        Identity::Pem { cert_chain, key } => {
            let mut chain = Vec::new();
            for block in pem_blocks(cert_chain.as_bytes(), &["CERTIFICATE"]) {
                let (_, der) = block.map_err(|_| refused("bad_certificate"))?;
                cert::parse(&der).map_err(|_| refused("bad_certificate"))?;
                chain.push(CertificateDer::from(der.to_vec()));
            }
            if chain.is_empty() || chain.len() > MAX_PEM_CHAIN_CERTS {
                return Err(refused("bad_certificate"));
            }
            // The first private key block, decoded into a zeroizing buffer and only borrowed.
            let (label, der) = pem_blocks(key.as_bytes(), &[PKCS8_LABEL, PKCS1_LABEL, SEC1_LABEL])
                .next()
                .and_then(Result::ok)
                .ok_or(refused("bad_key"))?;
            let key = match label.as_str() {
                PKCS8_LABEL => PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(&der[..])),
                PKCS1_LABEL => PrivateKeyDer::Pkcs1(PrivatePkcs1KeyDer::from(&der[..])),
                _ => PrivateKeyDer::Sec1(PrivateSec1KeyDer::from(&der[..])),
            };
            let signing = signing_key(&key)?;
            if !key_matches(&*signing, &chain[0]) {
                return Err(refused("key_mismatch"));
            }
            Ok(Some(Arc::new(CertifiedKey::new(chain, signing))))
        }
        Identity::P12 { data, password } => {
            let parsed = p12::parse(data, password).map_err(|e| {
                refused(match e {
                    P12Error::BadPassword => "p12_password",
                    P12Error::Decrypt => "p12_decrypt",
                    P12Error::Unsupported => "p12_unsupported",
                    P12Error::Malformed => "p12_malformed",
                    P12Error::NoKey => "no_key",
                    P12Error::TooManyIterations => "p12_iterations",
                })
            })?;
            // Borrowed from the zeroizing buffer p12::parse returned: no other copy is made.
            let signing = signing_key(&PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(&parsed.key[..])))?;
            // As OpenSSL's PKCS12_parse: the certificate is the first one matching the key; the
            // others follow it as the chain, in file order.
            let certs: Vec<CertificateDer<'static>> = parsed.certs.into_iter().map(CertificateDer::from).collect();
            let position = certs.iter().position(|c| key_matches(&*signing, c)).ok_or(refused("key_mismatch"))?;
            let mut chain = vec![certs[position].clone()];
            chain.extend(certs.iter().enumerate().filter(|(i, _)| *i != position).map(|(_, c)| c.clone()));
            Ok(Some(Arc::new(CertifiedKey::new(chain, signing))))
        }
        Identity::Keychain { label } => keychain(label).map(Some),
    }
}

const PKCS8_LABEL: &str = "PRIVATE KEY";
const PKCS1_LABEL: &str = "RSA PRIVATE KEY";
const SEC1_LABEL: &str = "EC PRIVATE KEY";

/// The signing key, from a borrowed DER key. ring's own loader, as the provider's `key_provider`
/// would call it — which takes the key by value, so the caller's buffer could not be zeroized.
fn signing_key(key: &PrivateKeyDer<'_>) -> Result<Arc<dyn SigningKey>, Failure> {
    rustls::crypto::ring::sign::any_supported_type(key).map_err(|_| refused("bad_key"))
}

/// Whether the key's public half is the certificate's.
fn key_matches(key: &dyn SigningKey, certificate: &CertificateDer<'_>) -> bool {
    let Ok(info) = cert::parse(certificate) else { return false };
    match key.public_key() {
        Some(spki) => spki.as_ref() == info.spki,
        None => false,
    }
}

#[cfg(target_os = "macos")]
fn keychain(label: &str) -> Result<Arc<CertifiedKey>, Failure> {
    crate::keychain::load(label)
}

#[cfg(not(target_os = "macos"))]
fn keychain(_label: &str) -> Result<Arc<CertifiedKey>, Failure> {
    Err(refused("keychain_unsupported"))
}

/// Presents the one identity whatever the server asks for; rustls then picks a scheme the key and
/// the server share, or fails the handshake.
#[derive(Debug)]
pub struct Always(pub Arc<CertifiedKey>);

impl ResolvesClientCert for Always {
    fn resolve(&self, _root_hint_subjects: &[&[u8]], _schemes: &[SignatureScheme]) -> Option<Arc<CertifiedKey>> {
        Some(Arc::clone(&self.0))
    }

    fn has_certs(&self) -> bool {
        true
    }
}
