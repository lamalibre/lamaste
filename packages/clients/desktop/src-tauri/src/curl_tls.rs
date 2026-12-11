//! Whether the curl on this machine may be given a client certificate —
//! found out by watching it, not by its version.
//!
//! In a TLS handshake the client sends its certificate after the server's
//! certificate. A client that checks the server only once the handshake is
//! over has by then presented its certificate — its public identity: name
//! (`CN=admin`, `CN=agent:<label>`), serial, validity — to whoever answered.
//! curl 8.17.0 up to 8.23.x built with OpenSSL (or a library curl drives the
//! same way) does that; upstream fixed it in commit 22a680d
//! (curl/curl#23762), first released in curl 8.24.0. A distribution may
//! carry the fix under an older version, or not carry it under any, so the
//! version decides nothing.
//!
//! The probe starts a loopback rustls server whose certificate curl cannot
//! verify, runs the real curl at it with `--cacert` naming another
//! certificate and a throwaway client certificate, once over TLS 1.2 and
//! once over TLS 1.3, and records whether the server saw a ClientHello and a
//! client certificate. A curl that verifies in the handshake aborts before
//! its Certificate message and exits 60. A **control run** per protocol then
//! gives curl the server's own certificate as its CA: curl trusts it and
//! must be seen presenting its certificate, or the probe refuses
//! (`probe_failed`) — silence from the server's side is never read as a
//! pass. Anything else is refused (fails closed).
//!
//! Every curl call that presents a client certificate, and every probe run,
//! is built by `curl_command`: the verified binary's absolute path, `-q`
//! first so no `.curlrc` applies. `assert_curl_verifies_in_handshake`
//! returns the `VerifiedCurl` to run; `api::CurlAuth` carries it, so a
//! certificate reaches only that binary.
//!
//! This is the twin of the core library's `curl-probe.ts`; both read the
//! shared verdict cases in `packages/core/lib/test/fixtures/curl-probe-cases.json`.
//! Verdicts are keyed per curl binary (resolved path, device, inode, size,
//! mtime, `curl -V`, `CURL_SSL_BACKEND`) and, on Linux, per shared object the
//! probed curl had mapped (`/proc/<pid>/maps`, read while it ran), each by
//! device, inode, size and mtime. On macOS the system libraries live in the
//! dyld shared cache, not in files of their own, so the binary's identity
//! stands for them (an OS update replaces the binary too). Every assertion
//! re-resolves the PATH and re-checks those identities (a stat each and one
//! `curl -V`), probing again on any change. A verdict is trusted for an
//! hour, in memory and in `~/.lamalibre/lamaste/desktop-curl-verdicts.json`
//! alike (only definite ones are kept on disk: 0600, written atomically,
//! read only when owned by this user and not group- or world-writable).

use std::collections::HashMap;
use std::io::Write;
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use rustls::pki_types::{CertificateDer, PrivateKeyDer, PrivatePkcs8KeyDer, UnixTime};
use rustls::server::danger::{ClientCertVerified, ClientCertVerifier};
use rustls::server::{ClientHello, ResolvesServerCert};
use rustls::sign::CertifiedKey;
use rustls::{DigitallySignedStruct, DistinguishedName, SignatureScheme};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// Bumped whenever the probe changes what it proves: older verdicts are not reused.
pub(crate) const CURL_PROBE_VERSION: u32 = 2;
/// The upstream fix, for the refusal message.
pub(crate) const CURL_FIX_COMMIT: &str = "22a680d";
pub(crate) const CURL_FIX_ISSUE: &str = "https://github.com/curl/curl/issues/23762";
pub(crate) const CURL_FIX_FIRST_RELEASE: &str = "8.24.0";
/// How long a verdict is trusted, in memory and on disk.
const VERDICT_TTL: Duration = Duration::from_secs(60 * 60);
const VERDICTS_FILE: &str = "desktop-curl-verdicts.json";
const MAX_KEPT: usize = 16;
const PROBE_TIMEOUT: Duration = Duration::from_secs(10);
/// curl's exit code for a server certificate it could not verify.
const CURL_PEER_FAILED_VERIFICATION: i32 = 60;
/// The protocols probed: a curl must verify in the handshake over each.
const PROTOCOLS: [&str; 2] = ["TLSv1.2", "TLSv1.3"];

/// What one probe run saw (the shared cases' shape).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProbeOutcome {
    /// `verify`: curl cannot verify the server. `control`: curl trusts it.
    pub kind: String,
    pub protocol: String,
    pub handshake_seen: bool,
    pub certificate_presented: bool,
    pub curl_exit: Option<i32>,
    pub failure: Option<String>,
}

/// The verdict on a set of probe outcomes: None when curl verifies the
/// server inside the handshake, else the problem. A certificate presented
/// in a verify run wins; a control run that did not see the certificate
/// presented is `probe_failed`. Pure.
pub(crate) fn curl_probe_verdict(outcomes: &[ProbeOutcome]) -> Option<&'static str> {
    let verify: Vec<&ProbeOutcome> = outcomes.iter().filter(|o| o.kind == "verify").collect();
    if verify.iter().any(|o| o.certificate_presented) {
        return Some("certificate_presented");
    }
    for protocol in PROTOCOLS {
        let runs: Vec<&&ProbeOutcome> = verify.iter().filter(|o| o.protocol == protocol).collect();
        if runs.is_empty() {
            return Some("protocol_missing");
        }
        for run in runs {
            if run.failure.is_some() {
                return Some("probe_failed");
            }
            if !run.handshake_seen {
                return Some("no_handshake");
            }
            if run.curl_exit != Some(CURL_PEER_FAILED_VERIFICATION) {
                return Some("unexpected_exit");
            }
        }
    }
    for protocol in PROTOCOLS {
        let controls: Vec<&ProbeOutcome> = outcomes
            .iter()
            .filter(|o| o.kind == "control" && o.protocol == protocol)
            .collect();
        if controls.is_empty() {
            return Some("protocol_missing");
        }
        if controls
            .iter()
            .any(|c| c.failure.is_some() || !c.handshake_seen || !c.certificate_presented)
        {
            return Some("probe_failed");
        }
    }
    None
}

// ---------------------------------------------------------------------------
// The one command builder
// ---------------------------------------------------------------------------

/// `curl` (an absolute path) with `-q` first, so no `.curlrc` applies. Every
/// curl call that presents a client certificate, and every probe run, is
/// built here.
pub(crate) fn curl_command(curl: &Path) -> Command {
    let mut command = Command::new(curl);
    command.arg("-q");
    command
}

/// A curl seen to verify the server inside the handshake.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct VerifiedCurl {
    path: PathBuf,
}

impl VerifiedCurl {
    /// The binary probed: a call runs exactly this file.
    pub(crate) fn path(&self) -> &Path {
        &self.path
    }

    /// `curl_command` for this binary.
    pub(crate) fn command(&self) -> Command {
        curl_command(&self.path)
    }
}

// ---------------------------------------------------------------------------
// `curl -V`, for the refusal message only
// ---------------------------------------------------------------------------

const TLS_BACKENDS: [&str; 12] = [
    "OpenSSL",
    "LibreSSL",
    "BoringSSL",
    "AWS-LC",
    "quictls",
    "GnuTLS",
    "wolfSSL",
    "mbedTLS",
    "rustls",
    "Schannel",
    "SecureTransport",
    "BearSSL",
];

/// The digits at the start of `s` as a number, and what follows them.
fn leading_number(s: &str) -> Option<(u64, &str)> {
    let end = s.find(|c: char| !c.is_ascii_digit()).unwrap_or(s.len());
    if end == 0 {
        return None;
    }
    Some((s[..end].parse().unwrap_or(u64::MAX), &s[end..]))
}

/// The first `libcurl/X.Y.Z` in `line` (at a word boundary), and where it ends.
fn find_libcurl(line: &str) -> Option<([u64; 3], usize)> {
    const NEEDLE: &str = "libcurl/";
    let mut from = 0;
    while let Some(at) = line[from..].find(NEEDLE) {
        let start = from + at;
        from = start + NEEDLE.len();
        let at_boundary = line[..start]
            .chars()
            .next_back()
            .is_none_or(|c| !(c.is_ascii_alphanumeric() || c == '_'));
        if !at_boundary {
            continue;
        }
        let rest = &line[from..];
        let parsed = leading_number(rest).and_then(|(major, rest)| {
            let (minor, rest) = leading_number(rest.strip_prefix('.')?)?;
            let (patch, rest) = leading_number(rest.strip_prefix('.')?)?;
            Some(([major, minor, patch], rest))
        });
        if let Some((version, rest)) = parsed {
            return Some((version, line.len() - rest.len()));
        }
    }
    None
}

/// `curl 8.18.0, OpenSSL/3.5.5` from `curl -V`'s first line; the TLS
/// backends a multi-backend build does not select are parenthesised.
fn describe_version(text: &str) -> String {
    let first = text.split('\n').next().unwrap_or("");
    let Some((libcurl, end)) = find_libcurl(first) else {
        return "curl of an unreadable version".to_string();
    };
    let backends: Vec<&str> = first[end..]
        .split_whitespace()
        .filter(|token| {
            let bare = token.trim_start_matches('(').trim_end_matches(')');
            let name = bare.split('/').next().unwrap_or("");
            TLS_BACKENDS.iter().any(|b| b.eq_ignore_ascii_case(name))
        })
        .collect();
    let version = libcurl.map(|n| n.to_string()).join(".");
    if backends.is_empty() {
        format!("curl {}", version)
    } else {
        format!("curl {}, {}", version, backends.join(" "))
    }
}

/// The refusal message for a problem.
pub(crate) fn curl_probe_refusal(
    problem: &str,
    curl_path: &str,
    version: &str,
    detail: Option<&str>,
) -> String {
    let which = format!("{} ({})", curl_path, describe_version(version));
    let remedy = format!(
        "Put a curl that verifies the server in the handshake first on the PATH: curl {} or \
         later, or a build carrying upstream commit {} ({}). Check a curl with \
         `lamaste-agent curl-check`.",
        CURL_FIX_FIRST_RELEASE, CURL_FIX_COMMIT, CURL_FIX_ISSUE
    );
    if problem == "certificate_presented" {
        format!(
            "{} presented a client certificate to a server it could not verify, before \
             checking it, so Lamaste does not give it this machine's certificate to call the \
             panel. {}",
            which, remedy
        )
    } else {
        format!(
            "Could not establish that {} verifies the server before presenting a client \
             certificate ({}{}), so Lamaste does not give it this machine's certificate. {}",
            which,
            problem,
            detail.map(|d| format!(": {}", d)).unwrap_or_default(),
            remedy
        )
    }
}

// ---------------------------------------------------------------------------
// The probe
// ---------------------------------------------------------------------------

/// What the probe server saw on its one connection.
#[derive(Debug, Default)]
struct Seen {
    hello: AtomicBool,
    certificate: AtomicBool,
}

/// Answers every ClientHello with the probe's certificate, and notes it.
#[derive(Debug)]
struct NotingResolver {
    key: Arc<CertifiedKey>,
    seen: Arc<Seen>,
}

impl ResolvesServerCert for NotingResolver {
    fn resolve(&self, _hello: ClientHello<'_>) -> Option<Arc<CertifiedKey>> {
        self.seen.hello.store(true, Ordering::SeqCst);
        Some(self.key.clone())
    }
}

/// Asks for a client certificate, accepts none, and notes any presented.
#[derive(Debug)]
struct NotingVerifier {
    seen: Arc<Seen>,
    schemes: Vec<SignatureScheme>,
}

impl ClientCertVerifier for NotingVerifier {
    fn offer_client_auth(&self) -> bool {
        true
    }
    fn client_auth_mandatory(&self) -> bool {
        false
    }
    fn root_hint_subjects(&self) -> &[DistinguishedName] {
        &[]
    }
    fn verify_client_cert(
        &self,
        _end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _now: UnixTime,
    ) -> Result<ClientCertVerified, rustls::Error> {
        self.seen.certificate.store(true, Ordering::SeqCst);
        Err(rustls::Error::General(
            "probe: no client certificate is accepted".into(),
        ))
    }
    fn verify_tls12_signature(
        &self,
        _message: &[u8],
        _cert: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
        Err(rustls::Error::General("probe".into()))
    }
    fn verify_tls13_signature(
        &self,
        _message: &[u8],
        _cert: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
        Err(rustls::Error::General("probe".into()))
    }
    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.schemes.clone()
    }
}

/// A self-signed P-256 certificate and its PKCS#8 key, made for one probe.
struct Identity {
    cert_pem: String,
    key_pem: String,
    cert_der: CertificateDer<'static>,
    key_der: Vec<u8>,
}

fn self_signed(name: &str) -> Result<Identity, String> {
    let key = rcgen::KeyPair::generate_for(&rcgen::PKCS_ECDSA_P256_SHA256)
        .map_err(|e| format!("probe key: {}", e))?;
    let mut params = rcgen::CertificateParams::new(Vec::<String>::new())
        .map_err(|e| format!("probe certificate: {}", e))?;
    // A curl given this certificate as its CA also accepts the address.
    params.subject_alt_names = vec![rcgen::SanType::IpAddress(std::net::IpAddr::V4(
        std::net::Ipv4Addr::LOCALHOST,
    ))];
    params
        .distinguished_name
        .push(rcgen::DnType::CommonName, name);
    let cert = params
        .self_signed(&key)
        .map_err(|e| format!("probe certificate: {}", e))?;
    Ok(Identity {
        cert_pem: cert.pem(),
        key_pem: key.serialize_pem(),
        cert_der: cert.der().clone(),
        key_der: key.serialize_der(),
    })
}

/// A temporary directory removed when dropped.
struct TempDir(PathBuf);

impl TempDir {
    fn new() -> Result<Self, String> {
        let dir = std::env::temp_dir().join(format!("lamaste-curl-probe-{}", uuid::Uuid::new_v4()));
        let mut builder = std::fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        builder
            .create(&dir)
            .map_err(|e| format!("probe directory: {}", e))?;
        Ok(Self(dir))
    }

    fn write(&self, name: &str, content: &str) -> Result<PathBuf, String> {
        let path = self.0.join(name);
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options
            .open(&path)
            .map_err(|e| format!("probe file: {}", e))?;
        file.write_all(content.as_bytes())
            .map_err(|e| format!("probe file: {}", e))?;
        Ok(path)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

struct ProbeFiles {
    anchor: PathBuf,
    client_cert: PathBuf,
    client_key: PathBuf,
}

/// One probe run over `protocol`: `verify` (curl given another CA) or
/// `control` (curl given the server's own certificate).
fn probe_once(
    curl: &Path,
    kind: &'static str,
    protocol: &'static str,
    files: &ProbeFiles,
    dir: &TempDir,
) -> ProbeOutcome {
    let seen = Arc::new(Seen::default());
    let outcome = |curl_exit: Option<i32>, failure: Option<String>| ProbeOutcome {
        kind: kind.to_string(),
        protocol: protocol.to_string(),
        handshake_seen: seen.hello.load(Ordering::SeqCst),
        certificate_presented: seen.certificate.load(Ordering::SeqCst),
        curl_exit,
        failure,
    };
    let server = match self_signed("lamaste curl probe: listener") {
        Ok(s) => s,
        Err(e) => return outcome(None, Some(e)),
    };
    let ca = if kind == "control" {
        match dir.write(&format!("control-{}.pem", protocol), &server.cert_pem) {
            Ok(p) => p,
            Err(e) => return outcome(None, Some(e)),
        }
    } else {
        files.anchor.clone()
    };
    let provider = Arc::new(rustls::crypto::aws_lc_rs::default_provider());
    let signing_key = match provider.key_provider.load_private_key(PrivateKeyDer::Pkcs8(
        PrivatePkcs8KeyDer::from(server.key_der.clone()),
    )) {
        Ok(k) => k,
        Err(e) => return outcome(None, Some(format!("probe key: {}", e))),
    };
    let version: &'static rustls::SupportedProtocolVersion = if protocol == "TLSv1.2" {
        &rustls::version::TLS12
    } else {
        &rustls::version::TLS13
    };
    let verifier = Arc::new(NotingVerifier {
        seen: seen.clone(),
        schemes: provider
            .signature_verification_algorithms
            .supported_schemes(),
    });
    let config = match rustls::ServerConfig::builder_with_provider(provider.clone())
        .with_protocol_versions(&[version])
    {
        Ok(b) => b
            .with_client_cert_verifier(verifier)
            .with_cert_resolver(Arc::new(NotingResolver {
                key: Arc::new(CertifiedKey::new(
                    vec![server.cert_der.clone()],
                    signing_key,
                )),
                seen: seen.clone(),
            })),
        Err(e) => return outcome(None, Some(format!("probe server: {}", e))),
    };
    let config = Arc::new(config);
    let listener = match TcpListener::bind("127.0.0.1:0") {
        Ok(l) => l,
        Err(e) => return outcome(None, Some(format!("probe listener: {}", e))),
    };
    let address = match listener.local_addr() {
        Ok(a) => a,
        Err(e) => return outcome(None, Some(format!("probe listener: {}", e))),
    };
    let accepting = std::thread::spawn(move || {
        let Ok((mut sock, _)) = listener.accept() else {
            return;
        };
        let _ = sock.set_read_timeout(Some(PROBE_TIMEOUT));
        let _ = sock.set_write_timeout(Some(PROBE_TIMEOUT));
        let Ok(mut conn) = rustls::ServerConnection::new(config) else {
            return;
        };
        while conn.is_handshaking() {
            match conn.complete_io(&mut sock) {
                Ok((0, 0)) | Err(_) => break,
                Ok(_) => {}
            }
        }
        let _ = sock.shutdown(std::net::Shutdown::Both);
    });
    let child = curl_command(curl)
        .args(["-s", "-o", "/dev/null", "--noproxy", "*", "--max-time"])
        .arg(PROBE_TIMEOUT.as_secs().to_string())
        .arg("--cacert")
        .arg(&ca)
        .arg("--cert")
        .arg(&files.client_cert)
        .arg("--key")
        .arg(&files.client_key)
        .arg(format!("https://{}/", address))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
    let exit = match child {
        Err(e) => Err(format!("could not run curl: {}", e)),
        Ok(mut child) => {
            let deadline = Instant::now() + PROBE_TIMEOUT + Duration::from_secs(2);
            loop {
                match child.try_wait() {
                    Ok(Some(status)) => break Ok(status.code()),
                    Ok(None) if Instant::now() < deadline => {
                        std::thread::sleep(Duration::from_millis(20))
                    }
                    Ok(None) => {
                        let _ = child.kill();
                        let _ = child.wait();
                        break Ok(None);
                    }
                    Err(e) => break Err(format!("curl: {}", e)),
                }
            }
        }
    };
    // Wake the listener when curl never connected.
    let _ = TcpStream::connect_timeout(&address, Duration::from_secs(1));
    let _ = accepting.join();
    match exit {
        Ok(code) => outcome(code, None),
        Err(e) => outcome(None, Some(e)),
    }
}

/// The result of probing one curl.
#[derive(Debug, Clone)]
// Every field is shown by the tests; the app itself reads the verdict.
#[cfg_attr(not(test), allow(dead_code))]
pub(crate) struct ProbeResult {
    pub curl_path: String,
    pub version: String,
    pub outcomes: Vec<ProbeOutcome>,
    /// The shared objects the probed curl had mapped (Linux).
    pub libraries: Vec<FileIdentity>,
    pub problem: Option<&'static str>,
    pub refusal: Option<String>,
}

/// A file's identity: device, inode, size, mtime.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FileIdentity {
    pub path: String,
    pub dev: u64,
    pub ino: u64,
    pub size: u64,
    pub mtime_ns: String,
}

fn identity_of(path: &Path) -> Result<FileIdentity, String> {
    let meta = std::fs::metadata(path).map_err(|e| format!("{}: {}", path.display(), e))?;
    #[cfg(unix)]
    let (dev, ino) = {
        use std::os::unix::fs::MetadataExt;
        (meta.dev(), meta.ino())
    };
    #[cfg(not(unix))]
    let (dev, ino) = (0u64, 0u64);
    let mtime_ns = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    Ok(FileIdentity {
        path: path.display().to_string(),
        dev,
        ino,
        size: meta.len(),
        mtime_ns: mtime_ns.to_string(),
    })
}

/// The shared objects a `/proc/<pid>/maps` lists, by path. Pure.
#[cfg_attr(not(any(test, target_os = "linux")), allow(dead_code))]
pub(crate) fn shared_objects_of_maps(maps: &str) -> Vec<String> {
    let mut found = std::collections::BTreeSet::new();
    for line in maps.lines() {
        // address perms offset dev inode path
        let mut fields = line
            .splitn(6, char::is_whitespace)
            .filter(|f| !f.is_empty());
        let (Some(_), Some(_), Some(_), Some(_), Some(inode)) = (
            fields.next(),
            fields.next(),
            fields.next(),
            fields.next(),
            fields.next(),
        ) else {
            continue;
        };
        if inode == "0" {
            continue;
        }
        let Some(start) = line.find(" /") else {
            continue;
        };
        let file = line[start + 1..].trim_end();
        let file = file.strip_suffix(" (deleted)").unwrap_or(file);
        let name = file.rsplit('/').next().unwrap_or("");
        if name.ends_with(".so") || name.contains(".so.") {
            found.insert(file.to_string());
        }
    }
    found.into_iter().collect()
}

/// The shared objects `curl` maps while it runs, on Linux: curl is pointed
/// at a loopback socket that accepts and never answers, and its
/// `/proc/<pid>/maps` is read while it waits. Elsewhere none (macOS keeps
/// its system libraries in the dyld shared cache).
#[cfg(target_os = "linux")]
fn shared_objects_of(curl: &Path) -> Result<Vec<FileIdentity>, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| format!("listener: {}", e))?;
    let address = listener
        .local_addr()
        .map_err(|e| format!("listener: {}", e))?;
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("listener: {}", e))?;
    let mut child = curl_command(curl)
        .args(["-s", "-o", "/dev/null", "--noproxy", "*", "--max-time"])
        .arg(PROBE_TIMEOUT.as_secs().to_string())
        .arg(format!("https://{}/", address))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("could not run curl: {}", e))?;
    let result = (|| {
        let deadline = Instant::now() + PROBE_TIMEOUT;
        let _socket = loop {
            match listener.accept() {
                Ok((socket, _)) => break socket,
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    if let Ok(Some(_)) = child.try_wait() {
                        return Err("curl ended before connecting".to_string());
                    }
                    if Instant::now() >= deadline {
                        return Err("curl did not connect".to_string());
                    }
                    std::thread::sleep(Duration::from_millis(10));
                }
                Err(e) => return Err(format!("listener: {}", e)),
            }
        };
        let maps = std::fs::read_to_string(format!("/proc/{}/maps", child.id()))
            .map_err(|e| format!("maps: {}", e))?;
        let objects = shared_objects_of_maps(&maps);
        if objects.is_empty() {
            return Err("no shared objects mapped".to_string());
        }
        objects.iter().map(|o| identity_of(Path::new(o))).collect()
    })();
    let _ = child.kill();
    let _ = child.wait();
    result
}

#[cfg(not(target_os = "linux"))]
fn shared_objects_of(_curl: &Path) -> Result<Vec<FileIdentity>, String> {
    Ok(Vec::new())
}

/// `curl` as the PATH resolves it (or a path as given), to its real file.
fn resolve_curl(curl: &str) -> Result<PathBuf, String> {
    if curl.contains('/') {
        return std::fs::canonicalize(curl).map_err(|e| format!("{}: {}", curl, e));
    }
    let path = std::env::var_os("PATH").unwrap_or_default();
    for dir in std::env::split_paths(&path) {
        let candidate = dir.join(curl);
        #[cfg(unix)]
        let executable = {
            use std::os::unix::fs::PermissionsExt;
            std::fs::metadata(&candidate)
                .map(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
                .unwrap_or(false)
        };
        #[cfg(not(unix))]
        let executable = candidate.is_file();
        if executable {
            return std::fs::canonicalize(&candidate).map_err(|e| format!("{}: {}", curl, e));
        }
    }
    Err(format!("{} was not found on the PATH", curl))
}

fn curl_version(curl: &Path) -> Result<String, String> {
    let output = Command::new(curl)
        .arg("-V")
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .map_err(|e| format!("{} -V: {}", curl.display(), e))?;
    if !output.status.success() {
        return Err(format!(
            "{} -V exited {:?}",
            curl.display(),
            output.status.code()
        ));
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

/// A probe that could not run: every protocol failed with `detail`.
fn failed_probe(curl_path: &str, version: &str, detail: &str) -> ProbeResult {
    ProbeResult {
        curl_path: curl_path.to_string(),
        version: version.to_string(),
        outcomes: ["verify", "control"]
            .iter()
            .flat_map(|k| PROTOCOLS.iter().map(move |p| (k, p)))
            .map(|(k, p)| ProbeOutcome {
                kind: k.to_string(),
                protocol: p.to_string(),
                handshake_seen: false,
                certificate_presented: false,
                curl_exit: None,
                failure: Some(detail.to_string()),
            })
            .collect(),
        libraries: Vec::new(),
        problem: Some("probe_failed"),
        refusal: Some(curl_probe_refusal(
            "probe_failed",
            curl_path,
            version,
            Some(detail),
        )),
    }
}

fn probe_resolved(curl: &Path, version: String) -> ProbeResult {
    let curl_path = curl.display().to_string();
    let libraries = match shared_objects_of(curl) {
        Ok(l) => l,
        Err(e) => {
            return failed_probe(
                &curl_path,
                &version,
                &format!("reading its shared objects: {}", e),
            )
        }
    };
    let prepared = (|| -> Result<(TempDir, ProbeFiles), String> {
        let dir = TempDir::new()?;
        let anchor = self_signed("lamaste curl probe: the CA curl is given")?;
        let client = self_signed("lamaste curl probe: client")?;
        let files = ProbeFiles {
            anchor: dir.write("anchor.pem", &anchor.cert_pem)?,
            client_cert: dir.write("client.pem", &client.cert_pem)?,
            client_key: dir.write("client.key", &client.key_pem)?,
        };
        Ok((dir, files))
    })();
    let (dir, files) = match prepared {
        Ok(p) => p,
        Err(e) => return failed_probe(&curl_path, &version, &e),
    };
    let mut outcomes: Vec<ProbeOutcome> = Vec::new();
    for kind in ["verify", "control"] {
        for protocol in PROTOCOLS {
            outcomes.push(probe_once(curl, kind, protocol, &files, &dir));
        }
    }
    let problem = curl_probe_verdict(&outcomes);
    let detail = match problem {
        Some("unexpected_exit") => Some(
            outcomes
                .iter()
                .filter(|o| o.kind == "verify")
                .map(|o| format!("{} {:?}", o.protocol, o.curl_exit))
                .collect::<Vec<_>>()
                .join(", "),
        ),
        Some("probe_failed") => Some(
            outcomes
                .iter()
                .find_map(|o| o.failure.clone())
                .unwrap_or_else(|| {
                    "the control run (curl trusting the server) showed no client certificate"
                        .to_string()
                }),
        ),
        _ => None,
    };
    ProbeResult {
        refusal: problem.map(|p| curl_probe_refusal(p, &curl_path, &version, detail.as_deref())),
        curl_path,
        version,
        outcomes,
        libraries,
        problem,
    }
}

/// Probe `curl` (a name on the PATH, or a path) over TLS 1.2 and 1.3. Never
/// cached; blocking.
pub(crate) fn probe_curl(curl: &str) -> ProbeResult {
    let resolved = resolve_curl(curl).and_then(|p| curl_version(&p).map(|v| (p, v)));
    match resolved {
        Ok((path, version)) => probe_resolved(&path, version),
        Err(e) => failed_probe(curl, "", &e),
    }
}

// ---------------------------------------------------------------------------
// The gate: verdicts kept per binary
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct KeptVerdict {
    refusal: Option<String>,
    checked_at: u64,
    libraries: Vec<FileIdentity>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct KeptVerdicts {
    v: u32,
    entries: HashMap<String, KeptVerdict>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// The binary's identity: what a verdict is keyed by.
fn verdict_key(curl: &Path, version: &str) -> Result<String, String> {
    let id = identity_of(curl)?;
    let key = serde_json::json!({
        "probe": CURL_PROBE_VERSION,
        "path": id.path,
        "dev": id.dev,
        "ino": id.ino,
        "size": id.size,
        "mtimeNs": id.mtime_ns,
        "version": version,
        "backend": std::env::var("CURL_SSL_BACKEND").ok(),
    });
    let digest = Sha256::digest(key.to_string().as_bytes());
    Ok(digest.iter().map(|b| format!("{:02x}", b)).collect())
}

/// Whether a verdict still applies: within the TTL and its shared objects unchanged.
fn still_holds(kept: &KeptVerdict) -> bool {
    let now = now_ms();
    if kept.checked_at > now || now - kept.checked_at >= VERDICT_TTL.as_millis() as u64 {
        return false;
    }
    kept.libraries
        .iter()
        .all(|lib| identity_of(Path::new(&lib.path)).is_ok_and(|now| &now == lib))
}

/// The verdicts kept in `file` — none unless it is a regular file owned by
/// this user and not writable by group or others.
fn read_kept(file: &Path) -> KeptVerdicts {
    let Ok(meta) = std::fs::symlink_metadata(file) else {
        return KeptVerdicts::default();
    };
    if !meta.file_type().is_file() {
        return KeptVerdicts::default();
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        // SAFETY: getuid has no preconditions and cannot fail.
        let uid = unsafe { libc::getuid() };
        if meta.uid() != uid || meta.mode() & 0o022 != 0 {
            return KeptVerdicts::default();
        }
    }
    std::fs::read_to_string(file)
        .ok()
        .and_then(|s| serde_json::from_str::<KeptVerdicts>(&s).ok())
        .filter(|k| k.v == 1)
        .unwrap_or_default()
}

/// tmp (create_new, 0600) → fsync → rename; never through a link.
fn write_kept(file: &Path, kept: &KeptVerdicts) -> Result<(), String> {
    if let Ok(meta) = std::fs::symlink_metadata(file) {
        if !meta.file_type().is_file() {
            return Err(format!("{} is not a regular file", file.display()));
        }
    }
    let dir = file.parent().ok_or("no parent directory")?;
    let tmp = dir.join(format!(
        "{}.tmp-{}",
        VERDICTS_FILE,
        uuid::Uuid::new_v4().simple()
    ));
    let json = serde_json::to_string_pretty(kept).map_err(|e| e.to_string())?;
    let result = (|| -> Result<(), String> {
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut f = options.open(&tmp).map_err(|e| e.to_string())?;
        f.write_all(json.as_bytes()).map_err(|e| e.to_string())?;
        f.sync_all().map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, file).map_err(|e| e.to_string())
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    result
}

/// Verdicts of this process, by binary key.
type VerdictMemo = Mutex<HashMap<String, KeptVerdict>>;

fn memo() -> &'static VerdictMemo {
    static MEMO: OnceLock<VerdictMemo> = OnceLock::new();
    MEMO.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Probe `path` and keep the verdict: in memory always (for the TTL), on
/// disk in `file` only when definite.
fn probe_and_keep(path: &Path, version: String, key: &str, file: Option<&Path>) -> KeptVerdict {
    let result = probe_resolved(path, version);
    let verdict = KeptVerdict {
        refusal: result.refusal.clone(),
        checked_at: now_ms(),
        libraries: result.libraries.clone(),
    };
    memo()
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .insert(key.to_string(), verdict.clone());
    let definite = matches!(result.problem, None | Some("certificate_presented"));
    if let (Some(file), true) = (file, definite) {
        let mut kept = read_kept(file);
        kept.v = 1;
        kept.entries.insert(key.to_string(), verdict.clone());
        if kept.entries.len() > MAX_KEPT {
            let mut by_age: Vec<(String, u64)> = kept
                .entries
                .iter()
                .map(|(k, v)| (k.clone(), v.checked_at))
                .collect();
            by_age.sort_by_key(|entry| std::cmp::Reverse(entry.1));
            for (old, _) in by_age.into_iter().skip(MAX_KEPT) {
                kept.entries.remove(&old);
            }
        }
        let _ = write_kept(file, &kept);
    }
    verdict
}

/// Resolve `curl` and return it as a `VerifiedCurl`, or the refusal unless
/// it was seen to verify the server inside the TLS handshake. Every call
/// re-resolves the PATH and re-checks the binary (stat, `curl -V`) and its
/// shared objects against the verdict, probing again when anything changed
/// or the verdict is older than an hour. Blocking: call it where
/// subprocesses run, inside `spawn_blocking`.
fn assert_curl_with(curl: &str, state_dir: Option<&Path>) -> Result<VerifiedCurl, String> {
    let resolved = resolve_curl(curl).and_then(|p| {
        let version = curl_version(&p)?;
        let key = verdict_key(&p, &version)?;
        Ok((p, version, key))
    });
    let (path, version, key) = match resolved {
        Ok(r) => r,
        Err(e) => return Err(probe_curl(curl).refusal.unwrap_or(e)),
    };
    let file = state_dir.map(|d| d.join(VERDICTS_FILE));
    let in_memory = memo()
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .get(&key)
        .cloned()
        .filter(still_holds);
    let verdict = match in_memory {
        Some(v) => v,
        None => {
            let kept = file
                .as_deref()
                .and_then(|f| read_kept(f).entries.remove(&key))
                .filter(still_holds);
            match kept {
                Some(v) => {
                    memo()
                        .lock()
                        .unwrap_or_else(|p| p.into_inner())
                        .insert(key.clone(), v.clone());
                    v
                }
                None => probe_and_keep(&path, version, &key, file.as_deref()),
            }
        }
    };
    match verdict.refusal {
        None => Ok(VerifiedCurl { path }),
        Some(refusal) => Err(refusal),
    }
}

/// The curl on the PATH as a `VerifiedCurl` — the binary every call that
/// presents a client certificate runs (`VerifiedCurl::command`) — or the
/// refusal unless it verifies the panel inside the TLS handshake.
pub(crate) fn assert_curl_verifies_in_handshake() -> Result<VerifiedCurl, String> {
    let state = crate::branding::user_product_root();
    assert_curl_with("curl", state.as_deref().filter(|d| d.is_dir()))
}

#[cfg(test)]
mod tests {
    use super::*;

    const CASES: &str = include_str!("../../../../core/lib/test/fixtures/curl-probe-cases.json");

    #[derive(Deserialize)]
    struct Case {
        name: String,
        outcomes: Vec<ProbeOutcome>,
        problem: Option<String>,
    }

    #[test]
    fn the_shared_cases() {
        let doc: serde_json::Value = serde_json::from_str(CASES).unwrap();
        let cases: Vec<Case> = serde_json::from_value(doc["cases"].clone()).unwrap();
        assert!(cases.len() >= 10);
        for case in cases {
            assert_eq!(
                curl_probe_verdict(&case.outcomes).map(str::to_string),
                case.problem,
                "{}",
                case.name
            );
        }
    }

    #[test]
    fn the_message_names_the_version_and_library() {
        let refusal = curl_probe_refusal(
            "certificate_presented",
            "/usr/bin/curl",
            "curl 8.18.0 (x86_64-pc-linux-gnu) libcurl/8.18.0 OpenSSL/3.5.5 zlib/1.3.1",
            None,
        );
        assert!(
            refusal.starts_with("/usr/bin/curl (curl 8.18.0, OpenSSL/3.5.5) presented"),
            "{}",
            refusal
        );
        assert!(refusal.contains("curl 8.24.0 or later"));
        assert!(refusal.contains("22a680d"));
        assert_eq!(
            describe_version("nonsense"),
            "curl of an unreadable version"
        );
        assert_eq!(
            describe_version(
                "curl 8.7.1 (x) libcurl/8.7.1 (SecureTransport) LibreSSL/3.3.6 zlib/1.2.12"
            ),
            "curl 8.7.1, (SecureTransport) LibreSSL/3.3.6"
        );
    }

    /// A stand-in curl: `-V` answers an affected version; every other call
    /// records its arguments in `<file>.calls` (one line each). A call
    /// without `--cacert` (reading the shared objects, Linux) connects and
    /// waits. A probe call then, through `openssl s_client`:
    /// - `leaky`: presents the client certificate without verifying;
    /// - `strict`: verifies in the handshake (`-verify_return_error`),
    ///   exits 60 when that fails, presents its certificate otherwise;
    /// - `never`: exits 60 without connecting.
    fn stand_in(dir: &Path, mode: &str) -> PathBuf {
        let file = dir.join(format!("curl-{}-{}", mode, uuid::Uuid::new_v4().simple()));
        let calls = format!("{}.calls", file.display());
        let script = format!(
            r#"#!/bin/sh
if [ "$1" = "-V" ]; then echo 'curl 8.18.0 (x) libcurl/8.18.0 OpenSSL/3.5.5'; exit 0; fi
echo "$*" >> '{calls}'
[ '{mode}' = never ] && exit 60
ca=; cert=; key=; url=
while [ $# -gt 0 ]; do
  case "$1" in --cacert) ca=$2; shift;; --cert) cert=$2; shift;; --key) key=$2; shift;; https://*) url=$1;; esac
  shift
done
hostport=${{url#https://}}; hostport=${{hostport%/}}
if [ -z "$ca" ]; then
  openssl s_client -connect "$hostport" </dev/null >/dev/null 2>&1
  exit 28
fi
if [ '{mode}' = strict ]; then
  openssl s_client -connect "$hostport" -CAfile "$ca" -verify_return_error -cert "$cert" -key "$key" </dev/null >/dev/null 2>&1 || exit 60
  exit 0
fi
openssl s_client -connect "$hostport" -cert "$cert" -key "$key" </dev/null >/dev/null 2>&1
exit 60
"#
        );
        write_through_child(&file, &script, ">");
        file
    }

    /// Write (`>`) or append to (`>>`) a stand-in script through a short-lived
    /// `sh`, which also makes it executable: this process never holds a file
    /// descriptor open for writing on a script it later executes. Tests run
    /// in parallel threads, and another thread's `fork` copies every
    /// descriptor this process holds into its child, which keeps it until its
    /// `exec` (`O_CLOEXEC` closes it only there) — so a script this thread
    /// wrote and closed could still be open for writing in that child when
    /// this thread executes it, which fails with ETXTBSY ("Text file busy",
    /// os error 26). Closing first does not avoid that window, and retrying
    /// the spawn would only narrow it; a descriptor that exists only in the
    /// writer child, which has exited before the script runs, cannot leak.
    fn write_through_child(file: &Path, content: &str, redirect: &str) {
        use std::io::Write;
        let mut child = std::process::Command::new("/bin/sh")
            .arg("-c")
            .arg(format!("cat {} \"$1\" && chmod 755 \"$1\"", redirect))
            .arg("sh")
            .arg(file)
            .stdin(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        child
            .stdin
            .take()
            .unwrap()
            .write_all(content.as_bytes())
            .unwrap();
        assert!(child.wait().unwrap().success(), "writing {}", file.display());
    }

    fn calls_of(file: &Path) -> Vec<String> {
        std::fs::read_to_string(format!("{}.calls", file.display()))
            .map(|s| s.lines().map(str::to_string).collect())
            .unwrap_or_default()
    }

    /// curl calls in one probe: two verify runs, two control runs, and
    /// (Linux) one reading its shared objects.
    const PER_PROBE: usize = if cfg!(target_os = "linux") { 5 } else { 4 };

    #[test]
    fn a_curl_that_presents_its_certificate_is_refused_and_kept() {
        let dir = TempDir::new().unwrap();
        let leaky = stand_in(&dir.0, "leaky");
        let result = probe_curl(leaky.to_str().unwrap());
        assert_eq!(
            result.problem,
            Some("certificate_presented"),
            "{:?}",
            result.outcomes
        );
        for o in &result.outcomes {
            assert!(o.handshake_seen && o.certificate_presented, "{:?}", o);
        }
        // Kept on disk, 0600, reused by the next process (memory forgotten).
        let state = dir.0.join("state");
        std::fs::create_dir(&state).unwrap();
        let leaky_path = std::fs::canonicalize(&leaky).unwrap();
        let leaky_name = leaky_path.to_str().unwrap();
        assert!(assert_curl_with(leaky_name, Some(&state)).is_err());
        let calls = calls_of(&leaky).len();
        memo().lock().unwrap().clear();
        assert!(assert_curl_with(leaky_name, Some(&state)).is_err());
        assert_eq!(calls_of(&leaky).len(), calls, "the kept verdict, no probe");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let file = state.join(VERDICTS_FILE);
            let mode = std::fs::metadata(&file).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
            // A kept file others may write is not read: probed again.
            memo().lock().unwrap().clear();
            std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o620)).unwrap();
            assert!(assert_curl_with(leaky_name, Some(&state)).is_err());
            assert_eq!(calls_of(&leaky).len(), calls + PER_PROBE);
        }
        // The binary changed, memory kept: rechecked, probed again.
        let before = calls_of(&leaky).len();
        write_through_child(&leaky, "\n# changed\n", ">>");
        assert!(assert_curl_with(leaky_name, Some(&state)).is_err());
        assert_eq!(calls_of(&leaky).len(), before + PER_PROBE);

        // Not definite: kept in memory, never on disk.
        let never = stand_in(&dir.0, "never");
        let never_name = std::fs::canonicalize(&never).unwrap();
        let never_name = never_name.to_str().unwrap();
        assert!(assert_curl_with(never_name, Some(&state)).is_err());
        let first = calls_of(&never).len();
        assert!(assert_curl_with(never_name, Some(&state)).is_err());
        assert_eq!(calls_of(&never).len(), first);
        memo().lock().unwrap().clear();
        assert!(assert_curl_with(never_name, Some(&state)).is_err());
        assert_eq!(calls_of(&never).len(), 2 * first);
        assert_eq!(
            probe_curl(never_name).problem,
            Some(if cfg!(target_os = "linux") {
                "probe_failed"
            } else {
                "no_handshake"
            })
        );
        assert_eq!(
            probe_curl("/nonexistent/curl").problem,
            Some("probe_failed")
        );
    }

    #[test]
    fn a_curl_that_verifies_passes_its_control_runs_and_is_run_with_q_first() {
        let dir = TempDir::new().unwrap();
        let strict = stand_in(&dir.0, "strict");
        let result = probe_curl(strict.to_str().unwrap());
        assert_eq!(result.problem, None, "{:?}", result.outcomes);
        let seen: Vec<String> = result
            .outcomes
            .iter()
            .map(|o| format!("{} {} {}", o.kind, o.protocol, o.certificate_presented))
            .collect();
        assert_eq!(
            seen,
            [
                "verify TLSv1.2 false",
                "verify TLSv1.3 false",
                "control TLSv1.2 true",
                "control TLSv1.3 true"
            ]
        );
        assert_eq!(result.libraries.is_empty(), !cfg!(target_os = "linux"));
        let calls = calls_of(&strict);
        assert_eq!(calls.len(), PER_PROBE);
        for call in calls {
            assert!(call.starts_with("-q "), "{}", call);
        }
        let real = std::fs::canonicalize(&strict).unwrap();
        let verified = assert_curl_with(real.to_str().unwrap(), None).unwrap();
        assert_eq!(verified.path(), real.as_path());
        let command = verified.command();
        assert_eq!(command.get_program(), real.as_os_str());
        assert_eq!(command.get_args().collect::<Vec<_>>(), ["-q"]);
    }

    #[test]
    fn shared_objects_of_maps_lists_each_once() {
        let maps = "55d0c000-55d0d000 r--p 00000000 08:01 1234 /usr/bin/curl\n\
            7f00a000-7f00b000 r-xp 00000000 08:01 2222 /usr/lib/x86_64-linux-gnu/libcurl.so.4.8.0\n\
            7f00b000-7f00c000 r--p 00001000 08:01 2222 /usr/lib/x86_64-linux-gnu/libcurl.so.4.8.0\n\
            7f00c000-7f00d000 r-xp 00000000 08:01 3333 /usr/lib/x86_64-linux-gnu/libssl.so.3\n\
            7f00d000-7f00e000 r-xp 00000000 08:01 4444 /usr/lib/x86_64-linux-gnu/libcrypto.so.3 (deleted)\n\
            7f00e000-7f00f000 rw-p 00000000 00:00 0 \n\
            7ffd0000-7ffd1000 rw-p 00000000 00:00 0                          [stack]\n\
            7f00f000-7f010000 r--p 00000000 08:01 5555 /usr/lib/locale/C.utf8/LC_CTYPE\n";
        assert_eq!(
            shared_objects_of_maps(maps),
            [
                "/usr/lib/x86_64-linux-gnu/libcrypto.so.3",
                "/usr/lib/x86_64-linux-gnu/libcurl.so.4.8.0",
                "/usr/lib/x86_64-linux-gnu/libssl.so.3"
            ]
        );
    }

    /// This machine's curl: the verdict CI expects of this runner
    /// (`LAMASTE_EXPECT_CURL_PROBE`: `pass` or `refuse`).
    #[test]
    fn this_machines_curl() {
        let result = probe_curl("curl");
        eprintln!(
            "curl probe: {} {} -> {:?}",
            result.curl_path,
            result.version.split('\n').next().unwrap_or(""),
            result.problem
        );
        match std::env::var("LAMASTE_EXPECT_CURL_PROBE").ok().as_deref() {
            Some("pass") => assert_eq!(result.problem, None, "{:?}", result.refusal),
            Some("refuse") => assert_eq!(result.problem, Some("certificate_presented")),
            None => {}
            Some(other) => panic!("LAMASTE_EXPECT_CURL_PROBE is pass or refuse, not {}", other),
        }
    }
}
