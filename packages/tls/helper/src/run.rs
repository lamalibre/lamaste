//! The program: `--version`, `connect` and `sandbox`.

use crate::conn;
use crate::frame::{self, Identity};
use crate::harden::{self, Sandbox};
use crate::identity::{self, Always};
use crate::status::{self, Code, Failure};
use crate::trust;
use crate::verify::Verifier;
use rustls::client::Resumption;
use rustls::crypto::{CryptoProvider, ring};
use rustls::pki_types::ServerName;
use rustls::{ClientConfig, ClientConnection};
use std::io::Write;
use std::os::fd::FromRawFd;
use std::sync::Arc;
use std::time::Duration;

/// The protocol this binary speaks over stdio.
pub const PROTOCOL: u32 = 1;

/// The version this binary answers with: the release's, set by release CI, else the crate's.
pub fn version() -> &'static str {
    option_env!("LAMASTE_TLS_VERSION").unwrap_or(env!("CARGO_PKG_VERSION"))
}

/// Exit code of a failure reported in the status frame.
pub const EXIT_FAILED: i32 = 1;
/// Exit code of a usage error.
pub const EXIT_USAGE: i32 = 64;

pub fn main(args: &[String]) -> i32 {
    match args {
        [flag] if flag == "--version" => {
            println!("lamaste-tls {PROTOCOL} {}", version());
            0
        }
        [verb] if verb == "connect" => {
            harden::early();
            connect()
        }
        [verb] if verb == "sandbox" => {
            harden::early();
            println!("sandbox {}", harden::sandbox(0).as_str());
            0
        }
        _ => {
            eprintln!("usage");
            EXIT_USAGE
        }
    }
}

fn connect() -> i32 {
    let mut stdout = std::io::stdout();
    match prepare_and_handshake() {
        Ok((conn, stream, verifier)) => {
            let ok = status::ok_json(conn::protocol_name(&conn), conn.alpn_protocol());
            if status::write(&mut stdout, &ok).is_err() {
                return conn::EXIT_ERROR;
            }
            conn::pump(conn, stream, verifier)
        }
        Err(failure) => {
            let _ = status::write(&mut stdout, &failure.to_json());
            let _ = stdout.flush();
            EXIT_FAILED
        }
    }
}

/// rustls with ring. The design chose ring because it builds static for musl with a C compiler
/// alone. rustls marks ring's provider deprecated because it lacks the post-quantum key exchange
/// (X25519MLKEM768), which only its aws-lc-rs provider offers; the panels' nginx does not offer it
/// either (OpenSSL 3.0 on Ubuntu 24.04), so nothing negotiable is lost today.
#[allow(deprecated)]
pub fn crypto_provider() -> CryptoProvider {
    ring::default_provider()
}

fn provider(identity: &Identity) -> CryptoProvider {
    let mut provider = crypto_provider();
    if identity.presents_certificate() {
        // With a client certificate, TLS 1.3 only: TLS 1.2 sends the certificate in the clear.
        provider.cipher_suites.retain(|suite| suite.version() == &rustls::version::TLS13);
    }
    provider
}

fn prepare_and_handshake() -> Result<(ClientConnection, std::net::TcpStream, Arc<Verifier>), Failure> {
    let config_error = Failure::new(Code::Config);
    // Straight from fd 0: std's stdin would keep part of the frame (secrets included) in its static
    // buffer for the life of the process, and take bytes sent after it that the pump must read.
    // SAFETY: fd 0 is open for the whole process; ManuallyDrop never closes it.
    let mut stdin = std::mem::ManuallyDrop::new(unsafe { std::fs::File::from_raw_fd(0) });
    let bytes = frame::read(&mut *stdin).map_err(|_| config_error)?;
    let config = frame::parse(&bytes).map_err(|_| config_error)?;
    drop(bytes);

    let provider = Arc::new(provider(&config.identity));
    let anchors = trust::load(&config.trust)?;
    let verifier = Arc::new(Verifier::new(anchors, config.pin_sha256, provider.signature_verification_algorithms));
    let certified = identity::load(&config.identity)?;

    let versions: &[&'static rustls::SupportedProtocolVersion] = if certified.is_some() {
        &[&rustls::version::TLS13]
    } else {
        &[&rustls::version::TLS13, &rustls::version::TLS12]
    };
    let builder = ClientConfig::builder_with_provider(Arc::clone(&provider))
        .with_protocol_versions(versions)
        .map_err(|_| config_error)?
        .dangerous()
        .with_custom_certificate_verifier(Arc::clone(&verifier) as Arc<_>);
    let mut tls = match certified {
        Some(key) => builder.with_client_cert_resolver(Arc::new(Always(key))),
        None => builder.with_no_client_auth(),
    };
    tls.alpn_protocols = config.alpn.clone();
    tls.resumption = Resumption::disabled();
    tls.enable_early_data = false;

    let server_name = ServerName::try_from(config.server_name.clone()).map_err(|_| config_error)?;
    let mut conn = ClientConnection::new(Arc::new(tls), server_name).map_err(|_| config_error)?;

    // Everything is loaded: from here the helper needs no file and one TCP port.
    let sandbox = harden::sandbox(config.port);
    if cfg!(target_os = "linux") && sandbox == Sandbox::None {
        let _ = writeln!(std::io::stderr(), "landlock_unavailable");
    }

    let mut stream = conn::connect(&config.addresses, config.port, Duration::from_millis(config.connect_timeout_ms.into()))?;
    conn::handshake(&mut conn, &mut stream, Duration::from_millis(config.handshake_timeout_ms.into()), &verifier)?;
    Ok((conn, stream, verifier))
}
