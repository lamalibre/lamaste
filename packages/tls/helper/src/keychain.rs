//! macOS keychain identities: the certificate is read from the keychain and every signature is
//! made there (`SecKeyCreateSignature`), so a non-extractable key never leaves it.

use crate::asn1;
use crate::cert;
use crate::status::{Code, Failure};
use rustls::pki_types::CertificateDer;
use rustls::sign::{CertifiedKey, Signer, SigningKey};
use rustls::{SignatureAlgorithm, SignatureScheme};
use core_foundation::base::{CFType, TCFType};
use core_foundation::data::CFData;
use core_foundation::dictionary::CFDictionary;
use core_foundation::string::{CFString, CFStringRef};
use security_framework::identity::SecIdentity;
use security_framework::item::{ItemClass, ItemSearchOptions, Limit, SearchResult};
use security_framework_sys::item::{kSecAttrApplicationLabel, kSecAttrLabel, kSecAttrPublicKeyHash, kSecValueRef};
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
    let identity = find_identity(label).ok_or(not_found)?;
    let certificate = identity.certificate().map_err(|_| not_found)?.to_der();
    let key = identity.private_key().map_err(|_| not_found)?;
    let kind = key_kind(&certificate).ok_or(Failure::because(Code::Identity, "bad_key"))?;
    let signing: Arc<dyn SigningKey> = Arc::new(KeychainKey { key, kind });
    Ok(Arc::new(CertifiedKey::new(vec![CertificateDer::from(certificate)], signing)))
}

/// The identity whose private key is labelled exactly `label`: the name the P12 carried when it was
/// imported (`security import`, `-name`), which is what Lamaste's own callers give. An identity's
/// own attributes are its certificate's, whose label is its subject, and the keychain applies no
/// label filter to an identity query at all; so the key is found by its label, and the identity
/// by its certificate's public-key hash (`pkhh`), which equals the key's `klbl`.
fn find_identity(label: &str) -> Option<SecIdentity> {
    let keys = search(ItemClass::key(), Some(label))?;
    let hashes: Vec<CFData> = keys
        .iter()
        .filter(|attributes| string(attributes, unsafe { kSecAttrLabel }).is_some_and(|l| l == label))
        .filter_map(|attributes| data(attributes, unsafe { kSecAttrApplicationLabel }))
        .collect();
    if hashes.is_empty() {
        return None;
    }
    search(ItemClass::identity(), None)?.iter().find_map(|attributes| {
        let hash = data(attributes, unsafe { kSecAttrPublicKeyHash })?;
        if !hashes.iter().any(|h| h.bytes() == hash.bytes()) {
            return None;
        }
        value(attributes, unsafe { kSecValueRef })?.downcast::<SecIdentity>()
    })
}

/// Every item of `class` (with `label`, when given), each as its attributes and reference.
fn search(class: ItemClass, label: Option<&str>) -> Option<Vec<CFDictionary>> {
    let mut options = ItemSearchOptions::new();
    options.class(class).load_refs(true).load_attributes(true).limit(Limit::All);
    if let Some(label) = label {
        options.label(label);
    }
    let results = options.search().ok()?;
    Some(
        results
            .into_iter()
            .filter_map(|result| match result {
                SearchResult::Dict(attributes) => Some(attributes),
                _ => None,
            })
            .collect(),
    )
}

fn value(attributes: &CFDictionary, key: CFStringRef) -> Option<CFType> {
    let found = attributes.find(key.cast())?;
    // SAFETY: a value of `attributes`, which retains it while it is wrapped (get rule).
    Some(unsafe { CFType::wrap_under_get_rule(*found) })
}

fn string(attributes: &CFDictionary, key: CFStringRef) -> Option<String> {
    value(attributes, key)?.downcast::<CFString>().map(|s| s.to_string())
}

fn data(attributes: &CFDictionary, key: CFStringRef) -> Option<CFData> {
    value(attributes, key)?.downcast::<CFData>()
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
