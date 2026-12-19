//! A minimal PKCS#12 reader: the key and certificates of a password-protected file, with the
//! algorithms OpenSSL's default provider accepts (the union of what every supported Node accepts:
//! see the design note). RC2, RC4, single DES and public-key integrity are refused.

use crate::asn1::{self, Element, Malformed, Reader};
use crate::crypto::{CipherAlg, DigestAlg, Mode};
use subtle_eq::ct_eq;
use zeroize::Zeroizing;

const OID_DATA: &str = "1.2.840.113549.1.7.1";
const OID_ENCRYPTED_DATA: &str = "1.2.840.113549.1.7.6";
const OID_KEY_BAG: &str = "1.2.840.113549.1.12.10.1.1";
const OID_SHROUDED_KEY_BAG: &str = "1.2.840.113549.1.12.10.1.2";
const OID_CERT_BAG: &str = "1.2.840.113549.1.12.10.1.3";
const OID_SAFE_CONTENTS_BAG: &str = "1.2.840.113549.1.12.10.1.6";
const OID_X509_CERTIFICATE: &str = "1.2.840.113549.1.9.22.1";
const OID_PBE_SHA1_3DES: &str = "1.2.840.113549.1.12.1.3";
const OID_PBE_SHA1_2DES: &str = "1.2.840.113549.1.12.1.4";
const OID_PBES2: &str = "1.2.840.113549.1.5.13";
const OID_PBKDF2: &str = "1.2.840.113549.1.5.12";
const OID_PBMAC1: &str = "1.2.840.113549.1.5.14";

/// Nesting of safeContentsBag that is followed.
const MAX_BAG_DEPTH: usize = 4;
/// Bags read in all (OpenSSL has no limit; this bounds work on a hostile file).
const MAX_BAGS: usize = 256;

/// Why a PKCS#12 file was not read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum P12Error {
    /// Not a PKCS#12 file, or a structure is malformed.
    Malformed,
    /// An algorithm or mode outside the accepted set.
    Unsupported,
    /// The integrity check failed: a wrong password.
    BadPassword,
    /// Decryption failed: a wrong password (when there is no MAC) or damaged data.
    Decrypt,
    /// No private key in the file.
    NoKey,
    /// An iteration count above `MAX_ITERATIONS`.
    TooManyIterations,
}

/// The largest iteration count accepted, for a key derivation or a MAC: above it, one file could
/// hold the helper for hours. OpenSSL and Node have no such cap (an accepted narrowing; OpenSSL
/// writes 2048, and PBMAC1 files 10,000 or so).
pub const MAX_ITERATIONS: u64 = 10_000_000;

impl From<Malformed> for P12Error {
    fn from(_: Malformed) -> Self {
        P12Error::Malformed
    }
}

/// The contents of a PKCS#12 file.
pub struct Pkcs12 {
    /// The first private key, as PKCS#8 DER.
    pub key: Zeroizing<Vec<u8>>,
    /// Every certificate, in file order.
    pub certs: Vec<Vec<u8>>,
}

/// How the password is presented to each algorithm, following OpenSSL's `PKCS12_parse`: an empty
/// password is tried first as no password at all and then as the empty string.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Password<'a> {
    Absent,
    Given(&'a str),
}

impl Password<'_> {
    /// As the PKCS#12 key derivation takes it: a BMPString with a terminating null.
    fn bmp(&self) -> Zeroizing<Vec<u8>> {
        match self {
            Password::Absent => Zeroizing::new(Vec::new()),
            Password::Given(text) => {
                let mut out = Zeroizing::new(Vec::with_capacity(text.len() * 2 + 2));
                for unit in text.encode_utf16() {
                    out.extend_from_slice(&unit.to_be_bytes());
                }
                out.extend_from_slice(&[0, 0]);
                out
            }
        }
    }

    /// As PBKDF2 takes it: the UTF-8 bytes.
    fn bytes(&self) -> &[u8] {
        match self {
            Password::Absent => &[],
            Password::Given(text) => text.as_bytes(),
        }
    }
}

pub fn parse(data: &[u8], password: &str) -> Result<Pkcs12, P12Error> {
    let pfx = asn1::parse_one(data)?.expect(asn1::TAG_SEQUENCE)?;
    let mut fields = pfx.children();
    if fields.element()?.uint()? != 3 {
        return Err(P12Error::Malformed);
    }
    let auth_safe = fields.element()?.expect(asn1::TAG_SEQUENCE)?;
    let mac_data = fields.optional(asn1::TAG_SEQUENCE)?;
    fields.finish()?;

    let mut content_info = auth_safe.children();
    if content_info.element()?.oid()? != OID_DATA {
        // Public-key integrity mode (signedData) is not supported, as in OpenSSL.
        return Err(P12Error::Unsupported);
    }
    let wrapped = content_info.element()?.expect(asn1::context_constructed(0))?;
    content_info.finish()?;
    let mut inner = wrapped.children();
    let auth_safe_bytes = inner.element()?.octets()?;
    inner.finish()?;

    let candidates: Vec<Password<'_>> = if !password.is_empty() {
        vec![Password::Given(password)]
    } else if mac_data.is_some() {
        vec![Password::Absent, Password::Given("")]
    } else {
        vec![Password::Absent]
    };

    let password = match mac_data {
        None => candidates[0],
        Some(mac) => {
            let mut found = None;
            for candidate in candidates {
                if verify_mac(mac, &auth_safe_bytes, candidate)? {
                    found = Some(candidate);
                    break;
                }
            }
            found.ok_or(P12Error::BadPassword)?
        }
    };

    let mut state = Collected { key: None, certs: Vec::new(), bags: 0 };
    let auth_safe_seq = asn1::parse_one(&auth_safe_bytes)?.expect(asn1::TAG_SEQUENCE)?;
    let mut infos = auth_safe_seq.children();
    while let Some(info) = infos.next_element()? {
        let mut parts = info.expect(asn1::TAG_SEQUENCE)?.children();
        let kind = parts.element()?.oid()?;
        let content = parts.optional(asn1::context_constructed(0))?;
        parts.finish()?;
        match kind.as_str() {
            OID_DATA => {
                let content = content.ok_or(P12Error::Malformed)?;
                let mut inner = content.children();
                let bytes = inner.element()?.octets()?;
                inner.finish()?;
                read_safe_contents(&bytes, password, &mut state, 0)?;
            }
            OID_ENCRYPTED_DATA => {
                let content = content.ok_or(P12Error::Malformed)?;
                let mut inner = content.children();
                let encrypted = inner.element()?.expect(asn1::TAG_SEQUENCE)?;
                inner.finish()?;
                let plain = decrypt_encrypted_data(encrypted, password)?;
                read_safe_contents(&plain, password, &mut state, 0)?;
            }
            // Other content types are skipped, as OpenSSL skips them.
            _ => {}
        }
    }

    let key = state.key.ok_or(P12Error::NoKey)?;
    Ok(Pkcs12 { key, certs: state.certs })
}

struct Collected {
    key: Option<Zeroizing<Vec<u8>>>,
    certs: Vec<Vec<u8>>,
    bags: usize,
}

fn read_safe_contents(bytes: &[u8], password: Password<'_>, state: &mut Collected, depth: usize) -> Result<(), P12Error> {
    if depth > MAX_BAG_DEPTH {
        return Err(P12Error::Malformed);
    }
    let contents = asn1::parse_one(bytes)?.expect(asn1::TAG_SEQUENCE)?;
    let mut bags = contents.children();
    while let Some(bag) = bags.next_element()? {
        state.bags += 1;
        if state.bags > MAX_BAGS {
            return Err(P12Error::Malformed);
        }
        let mut parts = bag.expect(asn1::TAG_SEQUENCE)?.children();
        let kind = parts.element()?.oid()?;
        let value_wrapper = parts.element()?.expect(asn1::context_constructed(0))?;
        parts.optional(asn1::TAG_SET)?;
        parts.finish()?;
        let mut wrapper = value_wrapper.children();
        let value = wrapper.element()?;
        wrapper.finish()?;
        match kind.as_str() {
            OID_KEY_BAG => {
                if state.key.is_none() {
                    state.key = Some(Zeroizing::new(value.expect(asn1::TAG_SEQUENCE)?.raw.to_vec()));
                }
            }
            OID_SHROUDED_KEY_BAG => {
                if state.key.is_none() {
                    let mut info = value.expect(asn1::TAG_SEQUENCE)?.children();
                    let algorithm = info.element()?.expect(asn1::TAG_SEQUENCE)?;
                    let encrypted = info.element()?.octets()?;
                    info.finish()?;
                    let plain = decrypt(algorithm, &encrypted, password)?;
                    // The decrypted bytes must be one whole PrivateKeyInfo.
                    let key = asn1::parse_one(&plain).map_err(|_| P12Error::Decrypt)?;
                    if key.tag != asn1::TAG_SEQUENCE {
                        return Err(P12Error::Decrypt);
                    }
                    state.key = Some(Zeroizing::new(plain.to_vec()));
                }
            }
            OID_CERT_BAG => {
                let mut cert_bag = value.expect(asn1::TAG_SEQUENCE)?.children();
                let cert_type = cert_bag.element()?.oid()?;
                let cert_value = cert_bag.element()?.expect(asn1::context_constructed(0))?;
                cert_bag.finish()?;
                if cert_type == OID_X509_CERTIFICATE {
                    let mut inner = cert_value.children();
                    let der = inner.element()?.octets()?;
                    inner.finish()?;
                    state.certs.push(der.into_owned());
                }
            }
            OID_SAFE_CONTENTS_BAG => {
                read_safe_contents(value.raw, password, state, depth + 1)?;
            }
            // CRL, secret and other bags carry nothing a client identity needs.
            _ => {}
        }
    }
    Ok(())
}

fn decrypt_encrypted_data(encrypted: Element<'_>, password: Password<'_>) -> Result<Zeroizing<Vec<u8>>, P12Error> {
    let mut fields = encrypted.children();
    fields.element()?.expect(asn1::TAG_INTEGER)?;
    let content_info = fields.element()?.expect(asn1::TAG_SEQUENCE)?;
    fields.optional(asn1::context_constructed(1))?;
    fields.finish()?;
    let mut parts = content_info.children();
    if parts.element()?.oid()? != OID_DATA {
        return Err(P12Error::Malformed);
    }
    let algorithm = parts.element()?.expect(asn1::TAG_SEQUENCE)?;
    let content = parts.element()?;
    parts.finish()?;
    let ciphertext = content.string_bytes(asn1::context(0), asn1::TAG_OCTET_STRING)?;
    decrypt(algorithm, &ciphertext, password)
}

/// Decrypts under a password-based encryption AlgorithmIdentifier.
fn decrypt(algorithm: Element<'_>, ciphertext: &[u8], password: Password<'_>) -> Result<Zeroizing<Vec<u8>>, P12Error> {
    let mut parts = algorithm.children();
    let oid = parts.element()?.oid()?;
    let params = parts.next_element()?;
    parts.finish()?;
    match oid.as_str() {
        OID_PBE_SHA1_3DES | OID_PBE_SHA1_2DES => {
            let mut fields = params.ok_or(P12Error::Malformed)?.expect(asn1::TAG_SEQUENCE)?.children();
            let salt = fields.element()?.octets()?;
            let iterations = iterations(fields.element()?)?;
            fields.finish()?;
            let (cipher, key_len) = if oid == OID_PBE_SHA1_3DES { (CipherAlg::DesEde3, 24) } else { (CipherAlg::DesEde2, 16) };
            let bmp = password.bmp();
            let key = DigestAlg::Sha1.pkcs12_kdf(&bmp, &salt, 1, iterations, key_len);
            let iv = DigestAlg::Sha1.pkcs12_kdf(&bmp, &salt, 2, iterations, 8);
            cipher.decrypt(Mode::Cbc, &key, &iv, ciphertext).map_err(|_| P12Error::Decrypt)
        }
        OID_PBES2 => {
            let mut fields = params.ok_or(P12Error::Malformed)?.expect(asn1::TAG_SEQUENCE)?.children();
            let kdf = fields.element()?.expect(asn1::TAG_SEQUENCE)?;
            let scheme = fields.element()?.expect(asn1::TAG_SEQUENCE)?;
            fields.finish()?;

            let mut scheme_parts = scheme.children();
            let scheme_oid = scheme_parts.element()?.oid()?;
            let scheme_params = scheme_parts.next_element()?;
            scheme_parts.finish()?;
            let (cipher, mode) = CipherAlg::from_pbes2_oid(&scheme_oid).ok_or(P12Error::Unsupported)?;
            let iv: Vec<u8> = match (mode, scheme_params) {
                (Mode::Ecb, None) => Vec::new(),
                // OpenSSL writes an empty OCTET STRING as the IV of an ECB scheme.
                (Mode::Ecb, Some(p)) if p.tag == asn1::TAG_NULL || (p.tag == asn1::TAG_OCTET_STRING && p.body.is_empty()) => Vec::new(),
                (Mode::Ecb, Some(_)) => return Err(P12Error::Malformed),
                (_, Some(p)) => p.octets()?.into_owned(),
                (_, None) => return Err(P12Error::Malformed),
            };

            let params = Pbkdf2::read(kdf)?;
            let key_len = params.key_len.unwrap_or(cipher.key_len());
            if key_len != cipher.key_len() {
                return Err(P12Error::Malformed);
            }
            let mut key = Zeroizing::new(vec![0u8; key_len]);
            params.prf.pbkdf2(password.bytes(), &params.salt, params.iterations, &mut key);
            cipher.decrypt(mode, &key, &iv, ciphertext).map_err(|_| P12Error::Decrypt)
        }
        _ => Err(P12Error::Unsupported),
    }
}

/// PBKDF2 parameters (RFC 8018, A.2), read from an AlgorithmIdentifier.
struct Pbkdf2 {
    salt: Vec<u8>,
    iterations: u32,
    key_len: Option<usize>,
    prf: DigestAlg,
}

impl Pbkdf2 {
    fn read(algorithm: Element<'_>) -> Result<Self, P12Error> {
        let mut parts = algorithm.children();
        if parts.element()?.oid()? != OID_PBKDF2 {
            return Err(P12Error::Unsupported);
        }
        let mut fields = parts.element()?.expect(asn1::TAG_SEQUENCE)?.children();
        parts.finish()?;
        // The salt is `specified` (an OCTET STRING); `otherSource` is not supported.
        let salt = fields.element()?;
        if salt.tag != asn1::TAG_OCTET_STRING && salt.tag != asn1::TAG_OCTET_STRING | asn1::CONSTRUCTED {
            return Err(P12Error::Unsupported);
        }
        let salt = salt.octets()?.into_owned();
        let iterations = iterations(fields.element()?)?;
        let key_len = match fields.optional(asn1::TAG_INTEGER)? {
            Some(value) => {
                let len = value.uint()?;
                if len == 0 || len > 64 {
                    return Err(P12Error::Malformed);
                }
                Some(len as usize)
            }
            None => None,
        };
        let prf = match fields.optional(asn1::TAG_SEQUENCE)? {
            Some(prf) => {
                let mut prf_parts = prf.children();
                let oid = prf_parts.element()?.oid()?;
                let params = prf_parts.next_element()?;
                prf_parts.finish()?;
                if params.is_some_and(|p| p.tag != asn1::TAG_NULL) {
                    return Err(P12Error::Malformed);
                }
                DigestAlg::from_hmac_oid(&oid).ok_or(P12Error::Unsupported)?
            }
            None => DigestAlg::Sha1,
        };
        fields.finish()?;
        Ok(Self { salt, iterations, key_len, prf })
    }
}

fn iterations(element: Element<'_>) -> Result<u32, P12Error> {
    let value = element.uint()?;
    if value == 0 {
        return Err(P12Error::Malformed);
    }
    if value > MAX_ITERATIONS {
        return Err(P12Error::TooManyIterations);
    }
    Ok(value as u32)
}

/// Checks the MAC over the authenticated safe: the classic PKCS#12 MAC (RFC 7292) or PBMAC1
/// (RFC 9579). `Ok(false)` is a wrong password; `Err` is a malformed or unsupported MAC.
fn verify_mac(mac_data: Element<'_>, auth_safe: &[u8], password: Password<'_>) -> Result<bool, P12Error> {
    let mut fields = mac_data.children();
    let digest_info = fields.element()?.expect(asn1::TAG_SEQUENCE)?;
    let salt = fields.element()?.octets()?;
    let iterations = match fields.optional(asn1::TAG_INTEGER)? {
        Some(value) => iterations(value)?,
        None => 1,
    };
    fields.finish()?;

    let mut info = digest_info.children();
    let algorithm = info.element()?.expect(asn1::TAG_SEQUENCE)?;
    let expected = info.element()?.octets()?;
    info.finish()?;
    let mut algorithm_parts = algorithm.children();
    let oid = algorithm_parts.element()?.oid()?;
    let params = algorithm_parts.next_element()?;
    algorithm_parts.finish()?;

    if oid == OID_PBMAC1 {
        // PBMAC1: the key comes from PBKDF2 over the UTF-8 password; the MacData salt and
        // iteration count are not used.
        let mut pbmac1 = params.ok_or(P12Error::Malformed)?.expect(asn1::TAG_SEQUENCE)?.children();
        let kdf = Pbkdf2::read(pbmac1.element()?.expect(asn1::TAG_SEQUENCE)?)?;
        let scheme = pbmac1.element()?.expect(asn1::TAG_SEQUENCE)?;
        pbmac1.finish()?;
        let mut scheme_parts = scheme.children();
        let scheme_oid = scheme_parts.element()?.oid()?;
        scheme_parts.next_element()?;
        scheme_parts.finish()?;
        let hmac = DigestAlg::from_hmac_oid(&scheme_oid).ok_or(P12Error::Unsupported)?;
        let key_len = kdf.key_len.ok_or(P12Error::Malformed)?;
        let mut key = Zeroizing::new(vec![0u8; key_len]);
        kdf.prf.pbkdf2(password.bytes(), &kdf.salt, kdf.iterations, &mut key);
        return Ok(ct_eq(&hmac.hmac(&key, auth_safe), &expected));
    }

    if params.is_some_and(|p| p.tag != asn1::TAG_NULL) {
        return Err(P12Error::Malformed);
    }
    let digest = DigestAlg::from_digest_oid(&oid).ok_or(P12Error::Unsupported)?;
    let key = digest.pkcs12_kdf(&password.bmp(), &salt, 3, iterations, digest.output_len());
    Ok(ct_eq(&digest.hmac(&key, auth_safe), &expected))
}

mod subtle_eq {
    /// Compares two byte strings without an early exit on the first difference.
    pub fn ct_eq(a: &[u8], b: &[u8]) -> bool {
        if a.len() != b.len() {
            return false;
        }
        a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
    }
}

/// Reads an element sequence without going through `parse` (for the fuzz target).
#[doc(hidden)]
pub fn fuzz(data: &[u8]) {
    let _ = parse(data, "pw");
    let _ = parse(data, "");
    let _ = Reader::new(data).next_element();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn integer(value: u64) -> Vec<u8> {
        let mut body: Vec<u8> = value.to_be_bytes().into_iter().skip_while(|b| *b == 0).collect();
        if body.first().is_none_or(|b| b & 0x80 != 0) {
            body.insert(0, 0);
        }
        let mut der = vec![asn1::TAG_INTEGER, body.len() as u8];
        der.extend(body);
        der
    }

    #[test]
    fn iteration_counts_are_capped() {
        let count = |value| iterations(asn1::parse_one(&integer(value)).unwrap());
        assert_eq!(count(1), Ok(1));
        assert_eq!(count(2048), Ok(2048));
        assert_eq!(count(MAX_ITERATIONS), Ok(10_000_000));
        assert_eq!(count(MAX_ITERATIONS + 1), Err(P12Error::TooManyIterations));
        assert_eq!(count(u64::from(u32::MAX) + 1), Err(P12Error::TooManyIterations));
        assert_eq!(count(0), Err(P12Error::Malformed));
    }
}
