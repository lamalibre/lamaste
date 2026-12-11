//! How the desktop app verifies the panels it talks to.
//!
//! A panel is reached at a host name — its domain, `https://panel.<domain>`,
//! with a publicly trusted (Let's Encrypt) certificate, which curl verifies
//! against the system's CAs — or at its IP address, `https://<ip>:9292`:
//! nginx's IP vhost, whose certificate create-lamaste made self-signed for
//! the server (SAN `IP:<ip>`). No CA vouches for that one, so the app pins
//! its public key: the base64 SHA-256 of its SubjectPublicKeyInfo, curl's
//! `sha256//…` form, the same pin agents keep (`panelServerPubkeySha256`).
//! It comes from the server itself where the app set the server up (cloud
//! provisioning reads the certificate over the SSH session it installs
//! with; a local install gets it from the installer), and otherwise from the
//! first connection (trust on first use, `fetch_pin`). It is stored with the
//! server, shown on its card, and only an explicit re-pin replaces it.
//!
//! A request that presents a client certificate must verify the panel
//! *inside* the TLS handshake: the client certificate (its name, serial and
//! validity) goes out during the handshake, so a client that checks the
//! server afterwards has already shown it to whatever answered. With `-k`
//! curl checks nothing in the handshake, and it checks `--pinnedpubkey` only
//! after it, on every version, so neither may stand alone. curl is instead given the panel's
//! own certificate as its CA (`--cacert`): curl then refuses any other
//! server in the handshake, and the certificate's `IP:<ip>` name passes
//! curl's name check. That certificate is read through the pin
//! (`certificate_file_in`): a handshake that presents no client certificate
//! and sends no request (rustls, which checks the server's handshake
//! signature, so the server proved it holds the key), accepted only when its
//! key has the pin, and kept as a PEM file named after the pin under
//! `~/.lamalibre/lamaste/panel-certificates/` (0700, files 0600, written
//! atomically). A server pinned before the certificate was kept gets it on
//! its next use, before anything is presented; a re-pin names another file.
//! `--pinnedpubkey` is passed as well. Whether the curl in use verifies a CA
//! in the handshake at all is `curl_tls`'s check, made before any client
//! certificate is handed to curl.
//!
//! Nothing falls back to `-k` for a request that carries a credential: an IP
//! panel without a pin is refused (`tls_args`). Only the reachability probe
//! of a panel not registered yet, which presents no certificate and sends
//! nothing secret, goes without (`probe_args`).

use std::io::Write;
use std::net::{IpAddr, SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use base64::Engine as _;
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::crypto::CryptoProvider;
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{DigitallySignedStruct, SignatureScheme};
use sha2::{Digest, Sha256};

/// How long fetching a panel's key may take (connect, then the handshake).
const FETCH_TIMEOUT: Duration = Duration::from_secs(10);

/// What a panel URL's host is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum PanelHost {
    /// A host name: the certificate is verified against the system's CAs.
    Name,
    /// An IP address: the panel's self-signed certificate, verified by pin.
    Ip(IpAddr),
}

/// The host of an `https://` panel URL, and its port.
pub(crate) fn panel_host(url: &str) -> Result<(PanelHost, u16), String> {
    let parsed = reqwest::Url::parse(url).map_err(|_| format!("Invalid panel URL: {}", url))?;
    if parsed.scheme() != "https" {
        return Err("Panel URL must use HTTPS scheme".to_string());
    }
    let port = parsed.port_or_known_default().unwrap_or(443);
    // The parser normalises an address (`0x7f.1` is `127.0.0.1`) and keeps
    // an IPv6 one in brackets.
    let host = parsed
        .host_str()
        .filter(|h| !h.is_empty())
        .ok_or("Panel URL has no hostname")?;
    let bare = host.trim_start_matches('[').trim_end_matches(']');
    Ok(match bare.parse::<IpAddr>() {
        Ok(ip) => (PanelHost::Ip(ip), port),
        Err(_) => (PanelHost::Name, port),
    })
}

/// Whether a panel at `url` is verified by a pinned key (an IP address)
/// rather than by its CA.
pub(crate) fn needs_pin(url: &str) -> Result<bool, String> {
    Ok(matches!(panel_host(url)?.0, PanelHost::Ip(_)))
}

/// A pin is the base64 (standard alphabet, padded) SHA-256 of a public key.
pub(crate) fn validate_pin(pin: &str) -> Result<(), String> {
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(pin)
        .map_err(|_| "A panel key pin must be base64".to_string())?;
    if decoded.len() != 32 || pin.len() != 44 {
        return Err("A panel key pin must be a base64 SHA-256 digest".to_string());
    }
    Ok(())
}

/// How a pin is shown to the user — curl's form, as `lamaste-agent` and
/// `lamaste-server panel-pin` print it.
pub(crate) fn display_pin(pin: &str) -> String {
    format!("sha256//{}", pin)
}

/// curl's arguments verifying the panel at `url`: none for a host name (the
/// system's CAs and the name check), the panel's own certificate as the CA
/// for an IP address (read through the pin and kept, see
/// `pinned_certificate_file`), with the pin as well. An IP panel without a
/// pin is refused — never `-k`. May connect to the panel (no client
/// certificate, no request): call it where blocking I/O runs.
pub(crate) fn tls_args(url: &str, pin: Option<&str>) -> Result<Vec<String>, String> {
    tls_args_with(url, pin, pinned_certificate_file)
}

/// `tls_args`, with the certificate file of an IP panel from `certificate`
/// (`url`, `pin`).
pub(crate) fn tls_args_with(
    url: &str,
    pin: Option<&str>,
    certificate: impl FnOnce(&str, &str) -> Result<PathBuf, String>,
) -> Result<Vec<String>, String> {
    match panel_host(url)?.0 {
        PanelHost::Name => Ok(Vec::new()),
        PanelHost::Ip(_) => {
            let pin = pin.ok_or_else(|| {
                format!(
                    "No TLS key is pinned for the panel at {}, so it cannot be verified",
                    url
                )
            })?;
            validate_pin(pin)?;
            let file = certificate(url, pin)?;
            Ok(vec![
                // The panel's own certificate is the only CA: curl refuses
                // any other server inside the handshake, before its client
                // certificate goes out.
                "--cacert".to_string(),
                file.to_string_lossy().into_owned(),
                "--pinnedpubkey".to_string(),
                display_pin(pin),
            ])
        }
    }
}

/// curl's arguments for the reachability probe of a panel the app has not
/// registered yet (no pin exists): `GET /api/health` with no client
/// certificate, cookie or body, whose answer is only shown as "reachable".
/// An IP panel's certificate is not verified for it. Anything that carries
/// a credential uses `tls_args`.
pub(crate) fn probe_args(url: &str) -> Result<Vec<String>, String> {
    match panel_host(url)?.0 {
        PanelHost::Name => Ok(Vec::new()),
        PanelHost::Ip(_) => Ok(vec!["-k".to_string()]),
    }
}

/// The error for a panel request curl could not complete: a different key
/// than the pinned one, or an untrusted certificate, said in the app's
/// terms; anything else as curl reported it.
pub(crate) fn curl_error(what: &str, url: &str, output: &std::process::Output) -> String {
    let stderr = String::from_utf8_lossy(&output.stderr);
    let stderr = stderr.trim();
    match output.status.code() {
        // CURLE_SSL_PINNEDPUBKEYNOTMATCH
        Some(90) => format!(
            "{}: the panel at {} presented a different TLS key than the one pinned for this \
             server, so nothing was sent. If the server was reinstalled or its certificate \
             replaced, re-pin its key under Servers; otherwise something is intercepting the \
             connection.",
            what, url
        ),
        // CURLE_PEER_FAILED_VERIFICATION at an IP panel: the server did not
        // present the pinned panel's certificate (curl's CA for it).
        Some(60) if matches!(panel_host(url).map(|h| h.0), Ok(PanelHost::Ip(_))) => format!(
            "{}: the panel at {} presented a different TLS certificate than the one pinned for \
             this server, so nothing was sent. If the server was reinstalled or its certificate \
             replaced, re-pin its key under Servers; otherwise something is intercepting the \
             connection.",
            what, url
        ),
        // CURLE_PEER_FAILED_VERIFICATION
        Some(60) if matches!(panel_host(url).map(|h| h.0), Ok(PanelHost::Name)) => format!(
            "{}: the certificate of {} is not trusted by this machine ({}). A panel's domain \
             uses a publicly trusted certificate; for its IP address use https://<ip>:9292.",
            what, url, stderr
        ),
        _ => format!("{}: {}", what, stderr),
    }
}

/// Records the certificate a server presents, and accepts it only once the
/// server proves it holds the certificate's key (its handshake signature,
/// checked with the provider's algorithms) — trust on first use.
#[derive(Debug)]
struct CaptureLeaf {
    provider: Arc<CryptoProvider>,
    leaf: Mutex<Option<Vec<u8>>>,
}

impl ServerCertVerifier for CaptureLeaf {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        *self.leaf.lock().unwrap_or_else(|e| e.into_inner()) = Some(end_entity.to_vec());
        Ok(ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls12_signature(
            message,
            cert,
            dss,
            &self.provider.signature_verification_algorithms,
        )
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls13_signature(
            message,
            cert,
            dss,
            &self.provider.signature_verification_algorithms,
        )
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.provider
            .signature_verification_algorithms
            .supported_schemes()
    }
}

/// The pin of a DER certificate: base64 SHA-256 of its SubjectPublicKeyInfo.
pub(crate) fn pin_of_certificate(der: &[u8]) -> Result<String, String> {
    let cert = CertificateDer::from(der);
    let parsed = rustls::server::ParsedCertificate::try_from(&cert)
        .map_err(|e| format!("The panel's certificate could not be read: {}", e))?;
    let spki = parsed.subject_public_key_info();
    Ok(base64::engine::general_purpose::STANDARD.encode(Sha256::digest(spki.as_ref())))
}

/// The pin of the first certificate in a PEM file.
pub(crate) fn pin_of_pem(pem: &[u8]) -> Result<String, String> {
    let der = rustls_pemfile::certs(&mut &pem[..])
        .next()
        .ok_or("No certificate in the panel's certificate file")?
        .map_err(|e| format!("The panel's certificate file could not be read: {}", e))?;
    pin_of_certificate(der.as_ref())
}

/// Connect to the IP panel at `url` and return the pin of the certificate it
/// presents and the certificate (DER), without sending it anything but the
/// TLS handshake (no client certificate, no request). Only a completed
/// handshake counts: the server proved it holds the certificate's key.
pub(crate) fn fetch_certificate(url: &str) -> Result<(String, Vec<u8>), String> {
    let (host, port) = panel_host(url)?;
    let PanelHost::Ip(ip) = host else {
        return Err(format!(
            "{} is verified by its certificate authority; there is no key to pin",
            url
        ));
    };
    let unreachable = |e: &dyn std::fmt::Display| {
        format!("Could not reach the panel at {} to read its TLS key: {}", url, e)
    };

    let provider = Arc::new(rustls::crypto::aws_lc_rs::default_provider());
    let verifier = Arc::new(CaptureLeaf {
        provider: provider.clone(),
        leaf: Mutex::new(None),
    });
    let config = rustls::ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|e| unreachable(&e))?
        .dangerous()
        .with_custom_certificate_verifier(verifier.clone())
        .with_no_client_auth();
    let mut conn = rustls::ClientConnection::new(Arc::new(config), ServerName::from(ip))
        .map_err(|e| unreachable(&e))?;

    let mut sock = TcpStream::connect_timeout(&SocketAddr::new(ip, port), FETCH_TIMEOUT)
        .map_err(|e| unreachable(&e))?;
    sock.set_read_timeout(Some(FETCH_TIMEOUT))
        .map_err(|e| unreachable(&e))?;
    sock.set_write_timeout(Some(FETCH_TIMEOUT))
        .map_err(|e| unreachable(&e))?;
    while conn.is_handshaking() {
        conn.complete_io(&mut sock).map_err(|e| unreachable(&e))?;
    }
    // Only a completed handshake counts: the server proved it holds the key.
    conn.send_close_notify();
    let _ = conn.write_tls(&mut sock);
    let _ = sock.flush();

    let leaf = verifier
        .leaf
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
        .ok_or_else(|| format!("The panel at {} presented no certificate", url))?;
    Ok((pin_of_certificate(&leaf)?, leaf))
}

/// The pin of the certificate the IP panel at `url` presents now — the
/// trust-on-first-use step: whatever answers now is what later connections
/// must match. The certificate is kept for curl (`--cacert`); if keeping it
/// fails, its first use reads it again.
pub(crate) fn fetch_pin(url: &str) -> Result<String, String> {
    let (pin, der) = fetch_certificate(url)?;
    let _ = store_certificate(&certificate_dir(), &pin, &der);
    Ok(pin)
}

/// Whether the IP panel at `url` now presents another key than `pin` (a
/// fresh handshake, no client certificate). False when it cannot be reached.
pub(crate) fn presents_other_key(url: &str, pin: &str) -> bool {
    fetch_certificate(url).is_ok_and(|(presented, _)| presented != pin)
}

// ---------------------------------------------------------------------------
// The pinned panels' certificates, kept for curl's --cacert
// ---------------------------------------------------------------------------

/// Where the certificates of pinned panels are kept, one file per pin.
pub(crate) fn certificate_dir() -> PathBuf {
    #[cfg(test)]
    if let Some(dir) = tests::CERTIFICATE_DIR.with(|d| d.borrow().clone()) {
        return dir;
    }
    crate::config::agent_dir().join("panel-certificates")
}

/// The file of the certificate with `pin` in `dir`: the pin's bytes in hex.
fn certificate_path(dir: &Path, pin: &str) -> Result<PathBuf, String> {
    validate_pin(pin)?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(pin)
        .map_err(|_| "A panel key pin must be base64".to_string())?;
    let hex: String = bytes.iter().map(|b| format!("{:02x}", b)).collect();
    Ok(dir.join(format!("{}.pem", hex)))
}

/// A DER certificate as PEM.
fn pem_of_certificate(der: &[u8]) -> String {
    let encoded = base64::engine::general_purpose::STANDARD.encode(der);
    let mut pem = String::from("-----BEGIN CERTIFICATE-----\n");
    for line in encoded.as_bytes().chunks(64) {
        // Base64 is ASCII.
        pem.push_str(std::str::from_utf8(line).unwrap_or_default());
        pem.push('\n');
    }
    pem.push_str("-----END CERTIFICATE-----\n");
    pem
}

/// Whether the file at `path` holds exactly one certificate, whose key has
/// `pin` — what curl will take as the panel's only CA.
fn holds_certificate_with_pin(path: &Path, pin: &str) -> bool {
    let Ok(pem) = std::fs::read(path) else {
        return false;
    };
    let certs: Result<Vec<_>, _> = rustls_pemfile::certs(&mut &pem[..]).collect();
    match certs.as_deref() {
        Ok([only]) => pin_of_certificate(only.as_ref()).is_ok_and(|p| p == pin),
        _ => false,
    }
}

/// Keep `der`, whose key has `pin`, in `dir` (created 0700): written to a
/// new 0600 file, flushed, then renamed over the pin's file, so a reader
/// never sees part of one. Returns the pin's file.
pub(crate) fn store_certificate(dir: &Path, pin: &str, der: &[u8]) -> Result<PathBuf, String> {
    if pin_of_certificate(der)? != pin {
        return Err("The panel's certificate does not have the pinned key".to_string());
    }
    let path = certificate_path(dir, pin)?;
    std::fs::create_dir_all(dir)
        .map_err(|e| format!("Failed to create {}: {}", dir.display(), e))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700))
            .map_err(|e| format!("Failed to set permissions on {}: {}", dir.display(), e))?;
    }
    let temp = dir.join(format!(".{}.tmp", uuid::Uuid::new_v4().simple()));
    let written = (|| -> std::io::Result<()> {
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&temp)?;
        file.write_all(pem_of_certificate(der).as_bytes())?;
        file.sync_all()?;
        std::fs::rename(&temp, &path)
    })();
    if let Err(e) = written {
        let _ = std::fs::remove_file(&temp);
        return Err(format!("Failed to keep the panel's certificate: {}", e));
    }
    Ok(path)
}

/// The file in `dir` holding the certificate of the IP panel at `url` whose
/// key has `pin`. When there is none yet (a server pinned before the
/// certificate was kept, or re-pinned) or it does not hold that key, it is
/// read through the pin by `fetch` — a handshake presenting no client
/// certificate — and kept; a panel presenting another key is refused, and
/// nothing is sent to it.
pub(crate) fn certificate_file_in(
    dir: &Path,
    url: &str,
    pin: &str,
    fetch: impl FnOnce(&str) -> Result<(String, Vec<u8>), String>,
) -> Result<PathBuf, String> {
    let path = certificate_path(dir, pin)?;
    if holds_certificate_with_pin(&path, pin) {
        return Ok(path);
    }
    let (presented, der) = fetch(url)?;
    if presented != pin {
        return Err(format!(
            "The panel at {} presented a different TLS key than the one pinned for this server, \
             so nothing was sent. If the server was reinstalled or its certificate replaced, \
             re-pin its key under Servers; otherwise something is intercepting the connection.",
            url
        ));
    }
    store_certificate(dir, pin, &der)
}

/// `certificate_file_in` the app's own directory.
pub(crate) fn pinned_certificate_file(url: &str, pin: &str) -> Result<PathBuf, String> {
    certificate_file_in(&certificate_dir(), url, pin, fetch_certificate)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::io::Read;
    use std::process::Command;

    const PIN: &str = "47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=";

    thread_local! {
        /// `certificate_dir` for this test thread, instead of the user's.
        pub(crate) static CERTIFICATE_DIR: std::cell::RefCell<Option<PathBuf>> =
            const { std::cell::RefCell::new(None) };
    }

    /// Keep panel certificates in `dir` on this test thread.
    pub(crate) fn use_certificate_dir(dir: &std::path::Path) {
        CERTIFICATE_DIR.with(|d| *d.borrow_mut() = Some(dir.to_path_buf()));
    }

    #[test]
    fn hosts_are_names_or_ip_addresses() {
        assert_eq!(
            panel_host("https://panel.example.com").unwrap(),
            (PanelHost::Name, 443)
        );
        assert_eq!(
            panel_host("https://203.0.113.7:9292").unwrap(),
            (PanelHost::Ip("203.0.113.7".parse().unwrap()), 9292)
        );
        assert_eq!(
            panel_host("https://[2001:db8::1]:9292/").unwrap(),
            (PanelHost::Ip("2001:db8::1".parse().unwrap()), 9292)
        );
        assert!(panel_host("http://203.0.113.7:9292").is_err());
        assert!(panel_host("not a url").is_err());
        assert!(needs_pin("https://203.0.113.7:9292").unwrap());
        assert!(!needs_pin("https://panel.example.com").unwrap());
    }

    #[test]
    fn a_name_is_verified_by_its_ca_and_an_ip_by_its_pin() {
        assert!(tls_args("https://panel.example.com", None).unwrap().is_empty());
        // A pin stored for a domain panel is not used: its certificate
        // renews with a new key, and the CA check covers it.
        assert!(tls_args("https://panel.example.com", Some(PIN)).unwrap().is_empty());
        let args = tls_args_with("https://203.0.113.7:9292", Some(PIN), |url, pin| {
            assert_eq!((url, pin), ("https://203.0.113.7:9292", PIN));
            Ok(PathBuf::from("/certs/panel.pem"))
        })
        .unwrap();
        assert_eq!(
            args,
            vec![
                "--cacert".to_string(),
                "/certs/panel.pem".to_string(),
                "--pinnedpubkey".to_string(),
                format!("sha256//{}", PIN)
            ]
        );
        // Never -k: curl applies it, and checks a pin, only after the
        // handshake, when the client certificate has gone out.
        assert!(!args.iter().any(|a| a == "-k" || a == "--insecure"));
        // A panel whose certificate cannot be read through its pin is
        // refused, not reached some other way.
        let err = tls_args_with("https://203.0.113.7:9292", Some(PIN), |_, _| {
            Err("unreachable".to_string())
        })
        .unwrap_err();
        assert_eq!(err, "unreachable");
    }

    #[test]
    fn an_ip_panel_without_a_pin_is_refused_never_insecure() {
        let err = tls_args("https://203.0.113.7:9292", None).unwrap_err();
        assert!(err.contains("No TLS key is pinned"), "{}", err);
        for bad in ["", "abc", "sha256//47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=", "AAAA"] {
            assert!(tls_args("https://203.0.113.7:9292", Some(bad)).is_err(), "{}", bad);
        }
        assert!(validate_pin(PIN).is_ok());
        // Only the unregistered-panel probe goes without, for an IP.
        assert_eq!(probe_args("https://203.0.113.7:9292").unwrap(), vec!["-k"]);
        assert!(probe_args("https://panel.example.com").unwrap().is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn a_key_mismatch_is_explained() {
        use std::os::unix::process::ExitStatusExt;
        let output = |code: i32, stderr: &str| std::process::Output {
            status: std::process::ExitStatus::from_raw(code << 8),
            stdout: Vec::new(),
            stderr: stderr.as_bytes().to_vec(),
        };
        let mismatch = curl_error(
            "Request failed",
            "https://203.0.113.7:9292",
            &output(90, "curl: (90) SSL: public key does not match pinned public key"),
        );
        assert!(mismatch.starts_with("Request failed: the panel at https://203.0.113.7:9292 presented a different TLS key"), "{}", mismatch);
        assert!(mismatch.contains("re-pin"), "{}", mismatch);
        let untrusted = curl_error(
            "Request failed",
            "https://panel.example.com",
            &output(60, "curl: (60) SSL certificate problem: self signed certificate"),
        );
        assert!(untrusted.contains("is not trusted by this machine"), "{}", untrusted);
        // At an IP panel curl's only CA is the pinned panel's certificate.
        let other = curl_error(
            "Request failed",
            "https://203.0.113.7:9292",
            &output(60, "curl: (60) SSL certificate problem: self signed certificate"),
        );
        assert!(other.contains("presented a different TLS certificate"), "{}", other);
        assert!(other.contains("re-pin"), "{}", other);
        assert_eq!(
            curl_error("Request failed", "https://203.0.113.7:9292", &output(7, "curl: (7) Failed to connect\n")),
            "Request failed: curl: (7) Failed to connect"
        );
    }

    // -----------------------------------------------------------------
    // Against a real TLS server
    // -----------------------------------------------------------------

    /// A self-signed certificate and key (PEM files), made with `openssl`.
    pub(crate) fn self_signed(dir: &std::path::Path, name: &str) -> (std::path::PathBuf, std::path::PathBuf) {
        let key = dir.join(format!("{}.key", name));
        let cert = dir.join(format!("{}.pem", name));
        let status = Command::new("openssl")
            .args(["req", "-x509", "-nodes", "-days", "2", "-newkey", "rsa:2048", "-keyout"])
            .arg(&key)
            .arg("-out")
            .arg(&cert)
            .args(["-subj", "/CN=127.0.0.1/O=Lamaste", "-addext", "subjectAltName=IP:127.0.0.1"])
            .output()
            .expect("openssl runs");
        assert!(status.status.success(), "{}", String::from_utf8_lossy(&status.stderr));
        (cert, key)
    }

    /// The pin of a PEM certificate as openssl computes it — independent of
    /// the code under test.
    pub(crate) fn openssl_pin(cert: &std::path::Path) -> String {
        let out = Command::new("sh")
            .arg("-c")
            .arg(
                "openssl x509 -pubkey -noout -in \"$1\" | openssl pkey -pubin -outform der \
                 | openssl dgst -sha256 -binary | openssl base64 -A",
            )
            .arg("sh")
            .arg(cert)
            .output()
            .expect("openssl runs");
        assert!(out.status.success());
        String::from_utf8(out.stdout).unwrap().trim().to_string()
    }

    /// A TLS server on loopback answering each request with `{"ok":true}`;
    /// the handle yields the number of HTTP requests that reached it.
    fn tls_server(
        cert: &std::path::Path,
        key: &std::path::Path,
        connections: usize,
    ) -> (String, std::thread::JoinHandle<usize>) {
        let certs: Vec<CertificateDer<'static>> = rustls_pemfile::certs(&mut std::io::BufReader::new(
            std::fs::File::open(cert).unwrap(),
        ))
        .collect::<Result<_, _>>()
        .unwrap();
        let key = rustls_pemfile::private_key(&mut std::io::BufReader::new(
            std::fs::File::open(key).unwrap(),
        ))
        .unwrap()
        .unwrap();
        let config = Arc::new(
            rustls::ServerConfig::builder_with_provider(Arc::new(
                rustls::crypto::aws_lc_rs::default_provider(),
            ))
            .with_safe_default_protocol_versions()
            .unwrap()
            .with_no_client_auth()
            .with_single_cert(certs, key)
            .unwrap(),
        );
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("https://{}", listener.local_addr().unwrap());
        let handle = std::thread::spawn(move || {
            let mut requests = 0;
            for _ in 0..connections {
                let (mut sock, _) = listener.accept().unwrap();
                sock.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
                let mut conn = rustls::ServerConnection::new(config.clone()).unwrap();
                let mut tls = rustls::Stream::new(&mut conn, &mut sock);
                let mut buf = [0u8; 4096];
                match tls.read(&mut buf) {
                    Ok(n) if n > 0 => {
                        requests += 1;
                        let _ = tls.write_all(
                            b"HTTP/1.1 200 OK\r\nContent-Length: 11\r\nConnection: close\r\n\r\n{\"ok\":true}",
                        );
                        let _ = tls.flush();
                    }
                    _ => {}
                }
            }
            requests
        });
        (url, handle)
    }

    /// A TLS server on loopback (certificate `cert`, key `key`) that reads one
    /// whole request — head and `Content-Length` body — and answers it with
    /// `response`; returns its base URL, and the handle yields the request's
    /// head and body.
    pub(crate) fn tls_one_request_server(
        cert: &std::path::Path,
        key: &std::path::Path,
        response: &'static str,
    ) -> (String, std::thread::JoinHandle<(String, String)>) {
        let certs: Vec<CertificateDer<'static>> = rustls_pemfile::certs(&mut std::io::BufReader::new(
            std::fs::File::open(cert).unwrap(),
        ))
        .collect::<Result<_, _>>()
        .unwrap();
        let key = rustls_pemfile::private_key(&mut std::io::BufReader::new(
            std::fs::File::open(key).unwrap(),
        ))
        .unwrap()
        .unwrap();
        let config = Arc::new(
            rustls::ServerConfig::builder_with_provider(Arc::new(
                rustls::crypto::aws_lc_rs::default_provider(),
            ))
            .with_safe_default_protocol_versions()
            .unwrap()
            .with_no_client_auth()
            .with_single_cert(certs, key)
            .unwrap(),
        );
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("https://{}", listener.local_addr().unwrap());
        let handle = std::thread::spawn(move || {
            let (mut sock, _) = listener.accept().unwrap();
            sock.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
            let mut conn = rustls::ServerConnection::new(config).unwrap();
            let mut tls = rustls::Stream::new(&mut conn, &mut sock);
            let mut received = Vec::new();
            let mut buf = [0u8; 4096];
            // The head first, then as much body as it announces.
            let head_end = loop {
                let n = tls.read(&mut buf).unwrap();
                assert!(n > 0, "the request ended before its head did");
                received.extend_from_slice(&buf[..n]);
                if let Some(at) = received.windows(4).position(|w| w == b"\r\n\r\n") {
                    break at + 4;
                }
            };
            let head = String::from_utf8_lossy(&received[..head_end]).to_string();
            let length = head
                .lines()
                .find_map(|line| {
                    let (name, value) = line.split_once(':')?;
                    if name.eq_ignore_ascii_case("content-length") {
                        value.trim().parse::<usize>().ok()
                    } else {
                        None
                    }
                })
                .unwrap_or(0);
            while received.len() < head_end + length {
                let n = tls.read(&mut buf).unwrap();
                assert!(n > 0, "the request ended before its body did");
                received.extend_from_slice(&buf[..n]);
            }
            let body = String::from_utf8_lossy(&received[head_end..head_end + length]).to_string();
            tls.write_all(response.as_bytes()).unwrap();
            tls.flush().unwrap();
            (head, body)
        });
        (url, handle)
    }

    pub(crate) fn temp_dir() -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "lamaste-desktop-tls-{}",
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir(&dir).unwrap();
        dir
    }

    #[test]
    fn a_pem_certificate_has_the_pin_openssl_computes() {
        let dir = temp_dir();
        let (cert, _) = self_signed(&dir, "panel");
        assert_eq!(
            pin_of_pem(&std::fs::read(&cert).unwrap()).unwrap(),
            openssl_pin(&cert)
        );
        assert!(pin_of_pem(b"not a certificate").is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn first_use_reads_the_key_the_panel_proves_it_holds() {
        let dir = temp_dir();
        let (cert, key) = self_signed(&dir, "panel");
        let (url, server) = tls_server(&cert, &key, 1);
        let (pin, der) = fetch_certificate(&url).unwrap();
        assert_eq!(pin, openssl_pin(&cert), "the pin is curl's sha256// form");
        assert_eq!(pin_of_pem(pem_of_certificate(&der).as_bytes()).unwrap(), pin);
        assert_eq!(server.join().unwrap(), 0, "fetching the key sends no request");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    fn der_of(cert: &std::path::Path) -> Vec<u8> {
        rustls_pemfile::certs(&mut &std::fs::read(cert).unwrap()[..])
            .next()
            .unwrap()
            .unwrap()
            .to_vec()
    }

    #[test]
    fn the_certificate_is_read_through_the_pin_once_and_kept() {
        let dir = temp_dir();
        let store = dir.join("panel-certificates");
        let (cert, key) = self_signed(&dir, "panel");
        let pin = openssl_pin(&cert);
        let (url, server) = tls_server(&cert, &key, 1);

        // A server pinned before its certificate was kept: read on first use.
        let file = certificate_file_in(&store, &url, &pin, fetch_certificate).unwrap();
        assert!(holds_certificate_with_pin(&file, &pin));
        assert_eq!(pin_of_pem(&std::fs::read(&file).unwrap()).unwrap(), openssl_pin(&cert));
        assert_eq!(server.join().unwrap(), 0, "reading it sends no request");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = |p: &std::path::Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode(&file), 0o600);
            assert_eq!(mode(&store), 0o700);
        }
        // Kept: the next use does not connect.
        let again = certificate_file_in(&store, &url, &pin, |_| panic!("not read again")).unwrap();
        assert_eq!(again, file);
        // A file that no longer holds the pinned key alone is read again.
        let (other_cert, _) = self_signed(&dir, "other");
        std::fs::write(&file, std::fs::read(&other_cert).unwrap()).unwrap();
        let der = der_of(&cert);
        let mut reads = 0;
        certificate_file_in(&store, &url, &pin, |_| {
            reads += 1;
            Ok((pin.clone(), der.clone()))
        })
        .unwrap();
        assert_eq!(reads, 1);
        assert!(holds_certificate_with_pin(&file, &pin));
        let mut two = std::fs::read(&cert).unwrap();
        two.extend(std::fs::read(&other_cert).unwrap());
        std::fs::write(&file, two).unwrap();
        assert!(!holds_certificate_with_pin(&file, &pin), "one certificate, the pinned one");
        // Nothing but temp-free files are left.
        assert!(std::fs::read_dir(&store)
            .unwrap()
            .all(|e| !e.unwrap().file_name().to_string_lossy().ends_with(".tmp")));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_panel_presenting_another_key_is_refused_and_nothing_kept() {
        let dir = temp_dir();
        let store = dir.join("panel-certificates");
        let (cert, key) = self_signed(&dir, "panel");
        let (other_cert, _) = self_signed(&dir, "other");
        let (url, server) = tls_server(&cert, &key, 1);
        let other_pin = openssl_pin(&other_cert);

        let err = certificate_file_in(&store, &url, &other_pin, fetch_certificate).unwrap_err();
        assert!(err.contains("presented a different TLS key"), "{}", err);
        assert!(!certificate_path(&store, &other_pin).unwrap().exists());
        assert_eq!(server.join().unwrap(), 0);
        // Only a certificate with the pinned key is kept.
        assert!(store_certificate(&store, &other_pin, &der_of(&cert)).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn curl_reaches_the_pinned_panel_and_sends_nothing_to_another_key() {
        let dir = temp_dir();
        let (cert, key) = self_signed(&dir, "panel");
        let (other_cert, _) = self_signed(&dir, "other");
        let pin = openssl_pin(&cert);
        let store = dir.join("panel-certificates");
        // One handshake reads the certificate, then two curl connections.
        let (url, server) = tls_server(&cert, &key, 3);

        let mut args = vec!["-s".to_string(), "--max-time".to_string(), "10".to_string()];
        args.extend(
            tls_args_with(&url, Some(&pin), |url, pin| {
                certificate_file_in(&store, url, pin, fetch_certificate)
            })
            .unwrap(),
        );
        assert!(args.contains(&"--cacert".to_string()));
        args.push(format!("{}/api/health", url));
        let ok = Command::new("curl").args(&args).output().unwrap();
        assert!(ok.status.success(), "{}", String::from_utf8_lossy(&ok.stderr));
        assert_eq!(String::from_utf8_lossy(&ok.stdout), "{\"ok\":true}");

        // Pinned to another key (whose certificate is kept): curl refuses
        // the panel's certificate in the handshake.
        let other_pin = openssl_pin(&other_cert);
        let other_file = store_certificate(&store, &other_pin, &der_of(&other_cert)).unwrap();
        let mut args = vec!["-s".to_string(), "--max-time".to_string(), "10".to_string()];
        args.extend(tls_args_with(&url, Some(&other_pin), |_, _| Ok(other_file)).unwrap());
        args.push(format!("{}/api/health", url));
        let refused = Command::new("curl").args(&args).output().unwrap();
        assert_eq!(refused.status.code(), Some(60));
        let message = curl_error("Request failed", &url, &refused);
        assert!(message.contains("presented a different TLS certificate"), "{}", message);

        assert_eq!(server.join().unwrap(), 1, "only the pinned connection made a request");
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
