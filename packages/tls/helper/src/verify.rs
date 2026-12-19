//! The server certificate verifier. It runs inside the handshake, before the client certificate
//! is sent, and admits the server's certificate in one of two ways:
//!
//! 1. it is one of the **self-signed** anchors, byte for byte (as OpenSSL treats a self-signed
//!    certificate in its trust store, which is what `--cacert` and Node's `ca` accept, and what the
//!    installer's `CA:TRUE` IP certificate needs);
//! 2. otherwise webpki builds a chain to an anchor.
//!
//! Checks, and the code each failure gives, in this order (OpenSSL's, then Node's name check):
//! parse → `tls`; pin → `pin`; trust and purpose → `untrusted`; validity → `expired`;
//! name → `name`; the handshake signature → `tls`.

use crate::cert::{self, CertInfo};
use crate::status::{Code, Failure};
use crate::trust::Anchors;
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::crypto::WebPkiSupportedAlgorithms;
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{CertificateError, DigitallySignedStruct, SignatureScheme};
use sha2::{Digest, Sha256};
use std::sync::Mutex;
use std::time::Duration;

pub struct Verifier {
    anchors: Anchors,
    /// The anchors that are self-signed, for the byte-for-byte path.
    self_signed: Vec<Vec<u8>>,
    pin: Option<[u8; 32]>,
    algorithms: WebPkiSupportedAlgorithms,
    failure: Mutex<Option<Failure>>,
}

impl std::fmt::Debug for Verifier {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Verifier").field("anchors", &self.anchors.certs.len()).finish()
    }
}

impl Verifier {
    pub fn new(anchors: Anchors, pin: Option<[u8; 32]>, algorithms: WebPkiSupportedAlgorithms) -> Self {
        let self_signed = anchors
            .certs
            .iter()
            .filter(|c| cert::parse(c).is_ok_and(|info| info.is_self_issued()))
            .map(|c| c.to_vec())
            .collect();
        Self { anchors, self_signed, pin, algorithms, failure: Mutex::new(None) }
    }

    /// The failure the verifier recorded, if the handshake failed in it.
    pub fn failure(&self) -> Option<Failure> {
        *self.failure.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn record(&self, failure: Failure) -> rustls::Error {
        let mut slot = self.failure.lock().unwrap_or_else(|e| e.into_inner());
        slot.get_or_insert(failure);
        rustls::Error::InvalidCertificate(CertificateError::ApplicationVerificationFailure)
    }

    /// Every check on the server's certificate, in the documented order.
    pub fn check(
        &self,
        end_entity: &CertificateDer<'_>,
        intermediates: &[CertificateDer<'_>],
        server_name: &ServerName<'_>,
        now: UnixTime,
    ) -> Result<(), Failure> {
        let bad_certificate = Failure::because(Code::Tls, "bad_certificate");
        let info = cert::parse(end_entity).map_err(|_| bad_certificate)?;
        if let Some(pin) = self.pin
            && Sha256::digest(info.spki).as_slice() != pin
        {
            return Err(Failure::new(Code::Pin));
        }
        // webpki refuses, when parsing, a critical extension it does not handle (its set is
        // within OpenSSL's).
        let parsed = webpki::EndEntityCert::try_from(end_entity).map_err(|error| match error {
            webpki::Error::UnsupportedCriticalExtension => Failure::because(Code::Untrusted, "critical_extension"),
            // X.509 v1: OpenSSL accepts it, webpki (v3 only) does not. An accepted narrowing,
            // named so that it can be told from a certificate that does not parse.
            webpki::Error::UnsupportedCertVersion if info.version == 0 => Failure::because(Code::Tls, "x509_v1"),
            _ => bad_certificate,
        })?;

        let now_secs = now.as_secs() as i64;
        if self.self_signed.iter().any(|a| a.as_slice() == end_entity.as_ref()) {
            leaf_rules(&info)?;
            if now_secs < info.not_before {
                return Err(Failure::because(Code::Expired, "not_yet_valid"));
            }
            if now_secs > info.not_after {
                return Err(Failure::because(Code::Expired, "expired"));
            }
            return check_name(&parsed, &info, server_name);
        }

        let verify_at = |time: UnixTime| {
            parsed.verify_for_usage(
                self.algorithms.all,
                &self.anchors.roots,
                intermediates,
                time,
                webpki::KeyUsage::server_auth(),
                None,
                None,
            )
        };
        match verify_at(now) {
            Ok(_) => {}
            Err(error) if time_reason(&error).is_some() => {
                // Trust comes before validity: is the chain trusted at a time when the certificate
                // itself is valid?
                let midpoint = info.not_before + (info.not_after - info.not_before) / 2;
                let probe = UnixTime::since_unix_epoch(Duration::from_secs(midpoint.max(0) as u64));
                if let Err(other) = verify_at(probe)
                    && time_reason(&other).is_none()
                {
                    return Err(classify(&other, &info, intermediates));
                }
                leaf_rules(&info)?;
                return Err(Failure::because(Code::Expired, time_reason(&error).unwrap_or("expired")));
            }
            Err(error) => return Err(classify(&error, &info, intermediates)),
        }
        leaf_rules(&info)?;
        check_name(&parsed, &info, server_name)
    }
}

/// What OpenSSL checks on the server's own certificate once the chain is trusted, on either path:
/// no critical extension it does not handle, and the SSL server purpose (extKeyUsage, nsCertType,
/// keyUsage). webpki checks extKeyUsage on a chain, not the other two.
fn leaf_rules(info: &CertInfo<'_>) -> Result<(), Failure> {
    if info.unhandled_critical {
        return Err(Failure::because(Code::Untrusted, "critical_extension"));
    }
    if !info.permits_server_auth() {
        return Err(Failure::because(Code::Untrusted, "purpose"));
    }
    Ok(())
}

fn time_reason(error: &webpki::Error) -> Option<&'static str> {
    match error {
        webpki::Error::CertExpired { .. } => Some("expired"),
        webpki::Error::CertNotValidYet { .. } => Some("not_yet_valid"),
        _ => None,
    }
}

/// The code and reason for a chain that webpki refused, as OpenSSL would name it.
fn classify(error: &webpki::Error, info: &CertInfo<'_>, intermediates: &[CertificateDer<'_>]) -> Failure {
    use webpki::Error as E;
    let untrusted = |reason| Failure::because(Code::Untrusted, reason);
    let unknown_issuer = || {
        if info.is_self_issued() {
            untrusted("self_signed")
        } else if intermediates.iter().any(|c| cert::parse(c).is_ok_and(|i| i.is_self_issued())) {
            untrusted("self_signed_in_chain")
        } else {
            untrusted("unknown_issuer")
        }
    };
    match error {
        E::UnknownIssuer => unknown_issuer(),
        E::CaUsedAsEndEntity if info.is_self_issued() => untrusted("self_signed"),
        E::CaUsedAsEndEntity => untrusted("ca_as_end_entity"),
        E::RequiredEkuNotFoundContext(_) | E::EmptyEkuExtension => untrusted("purpose"),
        E::InvalidSignatureForPublicKey
        | E::SignatureAlgorithmMismatch
        | E::UnsupportedSignatureAlgorithmContext(_)
        | E::UnsupportedSignatureAlgorithmForPublicKeyContext(_) => untrusted("bad_signature"),
        E::NameConstraintViolation | E::MalformedNameConstraint | E::InvalidNetworkMaskConstraint => untrusted("name_constraints"),
        E::PathLenConstraintViolated | E::MaximumPathDepthExceeded | E::EndEntityUsedAsCa => untrusted("path_length"),
        E::UnsupportedCriticalExtension => untrusted("critical_extension"),
        E::BadDer | E::BadDerTime | E::TrailingData(_) | E::MalformedExtensions | E::ExtensionValueInvalid
        | E::UnsupportedCertVersion | E::InvalidCertValidity | E::InvalidSerialNumber => {
            Failure::because(Code::Tls, "bad_certificate")
        }
        // Deprecated variants webpki no longer returns, and anything else that fails the chain.
        _ => untrusted("chain"),
    }
}

/// The name check: webpki's subjectAltName match, then (as OpenSSL and Node do) the commonName
/// when the certificate carries no dNSName and the name is a host name.
fn check_name(parsed: &webpki::EndEntityCert<'_>, info: &CertInfo<'_>, server_name: &ServerName<'_>) -> Result<(), Failure> {
    if parsed.verify_is_valid_for_subject_name(server_name).is_ok() {
        return Ok(());
    }
    // Every commonName, as Node's checkServerIdentity tries each.
    if let ServerName::DnsName(name) = server_name
        && !info.has_dns_san
        && cert::common_names(info.subject).iter().any(|cn| host_matches(name.as_ref(), cn))
    {
        return Ok(());
    }
    Err(Failure::new(Code::Name))
}

/// Node's `checkServerIdentity` rule for one pattern: case-insensitive, a wildcard only in the
/// leftmost of at least three labels, never in an IDN label.
fn host_matches(host: &str, pattern: &str) -> bool {
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    let pattern = pattern.trim_end_matches('.').to_ascii_lowercase();
    let host_labels: Vec<&str> = host.split('.').collect();
    let pattern_labels: Vec<&str> = pattern.split('.').collect();
    if host_labels.len() != pattern_labels.len() || pattern_labels.iter().any(|l| l.is_empty()) {
        return false;
    }
    if host_labels[1..] != pattern_labels[1..] {
        return false;
    }
    let first = pattern_labels[0];
    let host_first = host_labels[0];
    if !first.contains('*') {
        return first == host_first;
    }
    if pattern_labels.len() < 3 || first.starts_with("xn--") || first.matches('*').count() > 1 {
        return false;
    }
    let (prefix, suffix) = first.split_once('*').unwrap_or((first, ""));
    host_first.len() >= prefix.len() + suffix.len() && host_first.starts_with(prefix) && host_first.ends_with(suffix)
}

impl ServerCertVerifier for Verifier {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        intermediates: &[CertificateDer<'_>],
        server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        now: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        match self.check(end_entity, intermediates, server_name, now) {
            Ok(()) => Ok(ServerCertVerified::assertion()),
            Err(failure) => Err(self.record(failure)),
        }
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls12_signature(message, cert, dss, &self.algorithms)
            .map_err(|_| self.record(Failure::because(Code::Tls, "handshake_signature")))
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls13_signature(message, cert, dss, &self.algorithms)
            .map_err(|_| self.record(Failure::because(Code::Tls, "handshake_signature")))
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.algorithms.supported_schemes()
    }
}

#[cfg(test)]
mod tests {
    use super::host_matches;

    #[test]
    fn matches_host_names_as_node_does() {
        assert!(host_matches("panel.example.com", "PANEL.example.com"));
        assert!(host_matches("a.example.com", "*.example.com"));
        assert!(host_matches("bxz.example.com", "b*z.example.com"));
        assert!(!host_matches("a.b.example.com", "*.example.com"));
        assert!(!host_matches("example.com", "*.com"));
        assert!(!host_matches("xn--a.example.com", "xn--*.example.com"));
        assert!(!host_matches("other.example.com", "panel.example.com"));
    }
}
