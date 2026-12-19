//! macOS keychain identities: the certificate is read from the keychain and every signature is
//! made there (`SecKeyCreateSignature`), so a non-extractable key never leaves it.

use crate::asn1;
use crate::cert;
use crate::status::{Code, Failure};
use rustls::pki_types::CertificateDer;
use rustls::sign::{CertifiedKey, Signer, SigningKey};
use rustls::{SignatureAlgorithm, SignatureScheme};
use security_framework::item::{ItemClass, ItemSearchOptions, Reference, SearchResult};
use security_framework::key::{Algorithm, SecKey};
use std::sync::Arc;

const OID_RSA: &str = "1.2.840.113549.1.1.1";
const OID_EC: &str = "1.2.840.10045.2.1";
const OID_P256: &str = "1.2.840.10045.3.1.7";
const OID_P384: &str = "1.3.132.0.34";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    Rsa,
    P256,
    P384,
}

pub fn load(label: &str) -> Result<Arc<CertifiedKey>, Failure> {
    let not_found = Failure::because(Code::Identity, "keychain_not_found");
    let results = ItemSearchOptions::new()
        .class(ItemClass::identity())
        .label(label)
        .load_refs(true)
        .limit(1i64)
        .search()
        .map_err(|_| not_found)?;
    let identity = results
        .into_iter()
        .find_map(|r| match r {
            SearchResult::Ref(Reference::Identity(identity)) => Some(identity),
            _ => None,
        })
        .ok_or(not_found)?;
    let certificate = identity.certificate().map_err(|_| not_found)?.to_der();
    let key = identity.private_key().map_err(|_| not_found)?;
    let kind = key_kind(&certificate).ok_or(Failure::because(Code::Identity, "bad_key"))?;
    let signing: Arc<dyn SigningKey> = Arc::new(KeychainKey { key, kind });
    Ok(Arc::new(CertifiedKey::new(vec![CertificateDer::from(certificate)], signing)))
}

fn key_kind(certificate: &[u8]) -> Option<Kind> {
    let info = cert::parse(certificate).ok()?;
    let spki = asn1::parse_one(info.spki).ok()?;
    let mut parts = spki.children();
    let algorithm = parts.element().ok()?;
    let mut fields = algorithm.children();
    match fields.element().ok()?.oid().ok()?.as_str() {
        OID_RSA => Some(Kind::Rsa),
        OID_EC => match fields.element().ok()?.oid().ok()?.as_str() {
            OID_P256 => Some(Kind::P256),
            OID_P384 => Some(Kind::P384),
            _ => None,
        },
        _ => None,
    }
}

struct KeychainKey {
    key: SecKey,
    kind: Kind,
}

impl std::fmt::Debug for KeychainKey {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("KeychainKey").field("kind", &self.kind).finish()
    }
}

impl SigningKey for KeychainKey {
    fn choose_scheme(&self, offered: &[SignatureScheme]) -> Option<Box<dyn Signer>> {
        // TLS 1.3 signs RSA with PSS only; ECDSA's scheme follows the curve.
        let preferred: &[(SignatureScheme, Algorithm)] = match self.kind {
            Kind::Rsa => &[
                (SignatureScheme::RSA_PSS_SHA256, Algorithm::RSASignatureMessagePSSSHA256),
                (SignatureScheme::RSA_PSS_SHA384, Algorithm::RSASignatureMessagePSSSHA384),
                (SignatureScheme::RSA_PSS_SHA512, Algorithm::RSASignatureMessagePSSSHA512),
            ],
            Kind::P256 => &[(SignatureScheme::ECDSA_NISTP256_SHA256, Algorithm::ECDSASignatureMessageX962SHA256)],
            Kind::P384 => &[(SignatureScheme::ECDSA_NISTP384_SHA384, Algorithm::ECDSASignatureMessageX962SHA384)],
        };
        preferred
            .iter()
            .find(|(scheme, _)| offered.contains(scheme))
            .map(|(scheme, algorithm)| Box::new(KeychainSigner { key: self.key.clone(), scheme: *scheme, algorithm: *algorithm }) as Box<dyn Signer>)
    }

    fn algorithm(&self) -> SignatureAlgorithm {
        match self.kind {
            Kind::Rsa => SignatureAlgorithm::RSA,
            Kind::P256 | Kind::P384 => SignatureAlgorithm::ECDSA,
        }
    }
}

struct KeychainSigner {
    key: SecKey,
    scheme: SignatureScheme,
    algorithm: Algorithm,
}

impl std::fmt::Debug for KeychainSigner {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("KeychainSigner").field("scheme", &self.scheme).finish()
    }
}

impl Signer for KeychainSigner {
    fn sign(&self, message: &[u8]) -> Result<Vec<u8>, rustls::Error> {
        self.key
            .create_signature(self.algorithm, message)
            .map_err(|_| rustls::Error::General("keychain signature failed".into()))
    }

    fn scheme(&self) -> SignatureScheme {
        self.scheme
    }
}
