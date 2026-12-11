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
//! its Certificate message and exits 60. Anything else is refused (fails
//! closed). Such a curl is never handed a client certificate
//! (`assert_curl_verifies_in_handshake`, called by `api::CurlAuth`, which
//! every request presenting one goes through, and by the cloud commands).
//!
//! This is the twin of the core library's `curl-probe.ts`; both read the
//! shared verdict cases in `packages/core/lib/test/fixtures/curl-probe-cases.json`.
//! Verdicts are kept per curl binary (resolved path, device, inode, size,
//! mtime, `curl -V`, `CURL_SSL_BACKEND`) in memory, and — only definite ones,
//! for a day — in `~/.lamalibre/lamaste/desktop-curl-verdicts.json` (0600,
//! written atomically).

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
pub(crate) const CURL_PROBE_VERSION: u32 = 1;
/// The upstream fix, for the refusal message.
pub(crate) const CURL_FIX_COMMIT: &str = "22a680d";
pub(crate) const CURL_FIX_ISSUE: &str = "https://github.com/curl/curl/issues/23762";
pub(crate) const CURL_FIX_FIRST_RELEASE: &str = "8.24.0";
/// How long a verdict kept on disk is trusted.
const VERDICT_TTL: Duration = Duration::from_secs(24 * 60 * 60);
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
    pub protocol: String,
    pub handshake_seen: bool,
    pub certificate_presented: bool,
    pub curl_exit: Option<i32>,
    pub failure: Option<String>,
}

/// The verdict on a set of probe outcomes: None when curl verifies the
/// server inside the handshake, else the problem. Pure.
pub(crate) fn curl_probe_verdict(outcomes: &[ProbeOutcome]) -> Option<&'static str> {
    if outcomes.iter().any(|o| o.certificate_presented) {
        return Some("certificate_presented");
    }
    for protocol in PROTOCOLS {
        let runs: Vec<&ProbeOutcome> = outcomes.iter().filter(|o| o.protocol == protocol).collect();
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
    None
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

/// One probe run over `protocol`.
fn probe_once(curl: &Path, protocol: &'static str, files: &ProbeFiles) -> ProbeOutcome {
    let seen = Arc::new(Seen::default());
    let outcome = |curl_exit: Option<i32>, failure: Option<String>| ProbeOutcome {
        protocol: protocol.to_string(),
        handshake_seen: seen.hello.load(Ordering::SeqCst),
        certificate_presented: seen.certificate.load(Ordering::SeqCst),
        curl_exit,
        failure,
    };
    let server = match self_signed("lamaste curl probe: a server curl cannot verify") {
        Ok(s) => s,
        Err(e) => return outcome(None, Some(e)),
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
    let child = Command::new(curl)
        .args([
            "-q",
            "-s",
            "-o",
            "/dev/null",
            "--noproxy",
            "*",
            "--max-time",
        ])
        .arg(PROBE_TIMEOUT.as_secs().to_string())
        .arg("--cacert")
        .arg(&files.anchor)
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
    pub problem: Option<&'static str>,
    pub refusal: Option<String>,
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
        outcomes: PROTOCOLS
            .iter()
            .map(|p| ProbeOutcome {
                protocol: p.to_string(),
                handshake_seen: false,
                certificate_presented: false,
                curl_exit: None,
                failure: Some(detail.to_string()),
            })
            .collect(),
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
    let (_dir, files) = match prepared {
        Ok(p) => p,
        Err(e) => return failed_probe(&curl_path, &version, &e),
    };
    let outcomes: Vec<ProbeOutcome> = PROTOCOLS
        .iter()
        .map(|protocol| probe_once(curl, protocol, &files))
        .collect();
    let problem = curl_probe_verdict(&outcomes);
    let detail = match problem {
        Some("unexpected_exit") => Some(
            outcomes
                .iter()
                .map(|o| format!("{} {:?}", o.protocol, o.curl_exit))
                .collect::<Vec<_>>()
                .join(", "),
        ),
        Some("probe_failed") => outcomes.iter().find_map(|o| o.failure.clone()),
        _ => None,
    };
    ProbeResult {
        refusal: problem.map(|p| curl_probe_refusal(p, &curl_path, &version, detail.as_deref())),
        curl_path,
        version,
        outcomes,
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

fn verdict_key(curl: &Path, version: &str) -> Result<String, String> {
    let meta = std::fs::metadata(curl).map_err(|e| format!("{}: {}", curl.display(), e))?;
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
    let key = serde_json::json!({
        "probe": CURL_PROBE_VERSION,
        "path": curl.display().to_string(),
        "dev": dev,
        "ino": ino,
        "size": meta.len(),
        "mtimeNs": mtime_ns.to_string(),
        "version": version,
        "backend": std::env::var("CURL_SSL_BACKEND").ok(),
    });
    let digest = Sha256::digest(key.to_string().as_bytes());
    Ok(digest.iter().map(|b| format!("{:02x}", b)).collect())
}

fn read_kept(file: &Path) -> KeptVerdicts {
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

/// The verdict on `curl`, from `state_dir` when kept there, else probed.
fn verdict_for(curl: &str, state_dir: Option<&Path>) -> Option<String> {
    let resolved = resolve_curl(curl).and_then(|p| curl_version(&p).map(|v| (p, v)));
    let Ok((path, version)) = resolved else {
        return probe_curl(curl).refusal;
    };
    let file = state_dir.map(|d| d.join(VERDICTS_FILE));
    let key = verdict_key(&path, &version).ok();
    if let (Some(file), Some(key)) = (&file, &key) {
        if let Some(kept) = read_kept(file).entries.get(key) {
            let now = now_ms();
            if kept.checked_at <= now && now - kept.checked_at < VERDICT_TTL.as_millis() as u64 {
                return kept.refusal.clone();
            }
        }
    }
    let result = probe_resolved(&path, version);
    let definite = matches!(result.problem, None | Some("certificate_presented"));
    if let (Some(file), Some(key), true) = (&file, &key, definite) {
        let mut kept = read_kept(file);
        kept.v = 1;
        kept.entries.insert(
            key.clone(),
            KeptVerdict {
                refusal: result.refusal.clone(),
                checked_at: now_ms(),
            },
        );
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
    result.refusal
}

/// Verdicts of this process, per (curl, state directory).
type VerdictMemo = Mutex<HashMap<(String, Option<PathBuf>), Option<String>>>;

fn memo() -> &'static VerdictMemo {
    static MEMO: OnceLock<VerdictMemo> = OnceLock::new();
    MEMO.get_or_init(|| Mutex::new(HashMap::new()))
}

/// An error unless `curl` was seen to verify the server inside the TLS
/// handshake. Probes once per process and binary (blocking: call it where
/// subprocesses run, inside `spawn_blocking`), reusing a definite verdict
/// kept in `state_dir` for a day.
fn assert_curl_with(curl: &str, state_dir: Option<&Path>) -> Result<(), String> {
    let key = (curl.to_string(), state_dir.map(Path::to_path_buf));
    let mut memo = memo().lock().unwrap_or_else(|p| p.into_inner());
    let verdict = match memo.get(&key) {
        Some(v) => v.clone(),
        None => {
            let v = verdict_for(curl, state_dir);
            memo.insert(key, v.clone());
            v
        }
    };
    match verdict {
        None => Ok(()),
        Some(refusal) => Err(refusal),
    }
}

/// An error unless the curl on the PATH verifies the panel inside the TLS
/// handshake. Call it before every curl invocation that presents a client
/// certificate.
pub(crate) fn assert_curl_verifies_in_handshake() -> Result<(), String> {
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

    /// A stand-in curl: `-V` answers an affected version; a probe call is
    /// counted in `<file>.calls`, then `openssl s_client` connects without
    /// verifying and presents the client certificate (`leaky`), or the
    /// stand-in exits 60 without connecting (`never`).
    fn stand_in(dir: &Path, mode: &str) -> PathBuf {
        let file = dir.join(format!("curl-{}-{}", mode, uuid::Uuid::new_v4().simple()));
        let calls = format!("{}.calls", file.display());
        let script = format!(
            r#"#!/bin/sh
if [ "$1" = "-V" ]; then echo 'curl 8.18.0 (x) libcurl/8.18.0 OpenSSL/3.5.5'; exit 0; fi
printf x >> '{calls}'
[ '{mode}' = never ] && exit 60
cert=; key=; url=
while [ $# -gt 0 ]; do
  case "$1" in --cert) cert=$2; shift;; --key) key=$2; shift;; https://*) url=$1;; esac
  shift
done
hostport=${{url#https://}}; hostport=${{hostport%/}}
openssl s_client -connect "$hostport" -cert "$cert" -key "$key" </dev/null >/dev/null 2>&1
exit 60
"#
        );
        std::fs::write(&file, script).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        file
    }

    fn calls_of(file: &Path) -> usize {
        std::fs::read_to_string(format!("{}.calls", file.display()))
            .map(|s| s.len())
            .unwrap_or(0)
    }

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
        // Kept on disk, 0600, reused by the next process (memory not consulted).
        let state = dir.0.join("state");
        std::fs::create_dir(&state).unwrap();
        assert!(verdict_for(leaky.to_str().unwrap(), Some(&state)).is_some());
        let calls = calls_of(&leaky);
        assert!(verdict_for(leaky.to_str().unwrap(), Some(&state)).is_some());
        assert_eq!(calls_of(&leaky), calls, "the kept verdict, no probe");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(state.join(VERDICTS_FILE))
                .unwrap()
                .permissions()
                .mode();
            assert_eq!(mode & 0o777, 0o600);
        }
        // Not definite: never kept.
        let never = stand_in(&dir.0, "never");
        assert!(verdict_for(never.to_str().unwrap(), Some(&state)).is_some());
        assert!(verdict_for(never.to_str().unwrap(), Some(&state)).is_some());
        assert_eq!(calls_of(&never), 4);
        assert_eq!(
            probe_curl(never.to_str().unwrap()).problem,
            Some("no_handshake")
        );
        assert_eq!(
            probe_curl("/nonexistent/curl").problem,
            Some("probe_failed")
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
