//! Loading the trust anchors: the frame's own certificates, or the PEM bundles and hashed
//! certificate directories curl would read, which Node names (`trust.system`). The helper has no
//! default paths and reads no environment: Node passes the paths curl would use.

use crate::cert::{self, pem_blocks};
use crate::frame::TrustSource;
use crate::status::{Code, Failure};
use rustls::pki_types::{CertificateDer, TrustAnchor};
use std::io::Read;

/// Largest bundle file read.
const MAX_BUNDLE: u64 = 16 * 1024 * 1024;
/// Entries read from one directory.
const MAX_DIR_ENTRIES: usize = 10_000;

/// The anchors in both forms the verifier uses.
pub struct Anchors {
    /// Every anchor certificate, DER.
    pub certs: Vec<CertificateDer<'static>>,
    /// The anchors webpki can build chains to.
    pub roots: Vec<TrustAnchor<'static>>,
}

pub fn load(source: &TrustSource) -> Result<Anchors, Failure> {
    let ders: Vec<Vec<u8>> = match source {
        TrustSource::Anchors(ders) => {
            for der in ders {
                // Every anchor must at least be a certificate; Node made them from PEM.
                cert::parse(der).map_err(|_| Failure::new(Code::Config))?;
            }
            ders.clone()
        }
        TrustSource::System { files, dirs } => {
            let mut out = Vec::new();
            for file in files {
                // As OpenSSL's CAfile: a bundle that cannot be read fails the connection.
                let bytes = read_capped(file).map_err(|_| Failure::because(Code::Config, "trust_file"))?;
                certs_in_pem(&bytes, &mut out);
            }
            for dir in dirs {
                // As OpenSSL's CApath: a missing directory is no error.
                let Ok(entries) = std::fs::read_dir(dir) else { continue };
                for entry in entries.take(MAX_DIR_ENTRIES).flatten() {
                    let name = entry.file_name();
                    let Some(name) = name.to_str() else { continue };
                    if !is_hashed_cert_name(name) {
                        continue;
                    }
                    if let Ok(bytes) = read_capped(&entry.path().to_string_lossy()) {
                        certs_in_pem(&bytes, &mut out);
                    }
                }
            }
            out.sort();
            out.dedup();
            out
        }
    };
    let certs: Vec<CertificateDer<'static>> = ders.into_iter().map(CertificateDer::from).collect();
    let roots = certs
        .iter()
        .filter_map(|c| webpki::anchor_from_trusted_cert(c).ok().map(|a| a.to_owned()))
        .collect::<Vec<_>>();
    if certs.is_empty() {
        return Err(Failure::because(Code::Config, "trust_empty"));
    }
    Ok(Anchors { certs, roots })
}

fn read_capped(path: &str) -> std::io::Result<Vec<u8>> {
    let file = std::fs::File::open(path)?;
    if !file.metadata()?.is_file() {
        return Err(std::io::Error::other("not a file"));
    }
    let mut bytes = Vec::new();
    file.take(MAX_BUNDLE + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_BUNDLE {
        return Err(std::io::Error::other("too large"));
    }
    Ok(bytes)
}

/// OpenSSL's CApath names: the subject hash, a dot and a sequence number.
fn is_hashed_cert_name(name: &str) -> bool {
    let Some((hash, sequence)) = name.split_once('.') else { return false };
    hash.len() == 8
        && hash.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
        && !sequence.is_empty()
        && sequence.bytes().all(|b| b.is_ascii_digit())
}

/// The certificates of CERTIFICATE and TRUSTED CERTIFICATE blocks; others are skipped, and so is a
/// block that is not a certificate.
fn certs_in_pem(bytes: &[u8], out: &mut Vec<Vec<u8>>) {
    for block in pem_blocks(bytes, &["CERTIFICATE", "TRUSTED CERTIFICATE"]) {
        let Ok((_, der)) = block else { continue };
        let Ok(leading) = cert::leading_element(&der) else { continue };
        if cert::parse(leading).is_ok() {
            out.push(leading.to_vec());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognises_hashed_names() {
        assert!(is_hashed_cert_name("9d04f354.0"));
        assert!(is_hashed_cert_name("002c0b4f.12"));
        assert!(!is_hashed_cert_name("ca-certificates.crt"));
        assert!(!is_hashed_cert_name("9D04F354.0"));
        assert!(!is_hashed_cert_name("9d04f354.r0"));
        assert!(!is_hashed_cert_name("9d04f354"));
    }

    #[test]
    fn an_unreadable_bundle_is_config() {
        let source = TrustSource::System { files: vec!["/nonexistent/bundle.pem".into()], dirs: vec![] };
        assert_eq!(load(&source).err(), Some(Failure::because(Code::Config, "trust_file")));
        let source = TrustSource::System { files: vec![], dirs: vec!["/nonexistent".into()] };
        assert_eq!(load(&source).err(), Some(Failure::because(Code::Config, "trust_empty")));
    }
}
