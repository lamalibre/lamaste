//! Whether the curl on this machine may be given a client certificate.
//!
//! In a TLS handshake the client sends its certificate after the server's
//! certificate. A client that checks the server only once the handshake is
//! over has by then presented its certificate — its public identity: name
//! (`CN=admin`, `CN=agent:<label>`), serial, validity — to whoever answered.
//! curl verifies the server inside the handshake when it checks it against
//! a CA (`--cacert`, or the system's CAs), except curl 8.17.0 up to (not
//! including) 8.24.0 built with OpenSSL or a library curl drives through the
//! same code (LibreSSL, BoringSSL, AWS-LC, quictls): those complete the
//! handshake and check the result afterwards. Such a curl is never handed a
//! client certificate (`assert_curl_verifies_in_handshake`, called by
//! `api::CurlAuth`, which every request presenting one goes through).
//!
//! This is the twin of the core library's `curlClientCertificateRefusal`
//! (`packages/core/lib/src/panel-tls.ts`); both read the shared cases in
//! `packages/core/lib/test/fixtures/curl-tls-cases.json`. A distribution that
//! backports curl's fix without changing the version is still refused: the
//! version is all this check can read.

use std::sync::OnceLock;

/// The first curl release whose OpenSSL backend verifies after the handshake.
pub(crate) const CURL_DEFERRED_VERIFY_FIRST: [u64; 3] = [8, 17, 0];
/// The first curl release that verifies in the handshake again.
pub(crate) const CURL_DEFERRED_VERIFY_FIXED: [u64; 3] = [8, 24, 0];

/// The TLS libraries curl drives through its OpenSSL backend, as `curl -V`
/// names them.
const CURL_OPENSSL_FAMILY: [&str; 5] = ["OpenSSL", "LibreSSL", "BoringSSL", "AWS-LC", "quictls"];

/// One TLS backend `curl -V` lists; in a multi-backend build parenthesised
/// ones are not the default (`CURL_SSL_BACKEND` still selects them).
#[derive(Debug, PartialEq, Eq)]
struct Backend {
    name: String,
    selected: bool,
}

/// What `curl -V` says about the library and its TLS backends.
#[derive(Debug, PartialEq, Eq)]
struct CurlVersionInfo {
    libcurl: Option<[u64; 3]>,
    backends: Vec<Backend>,
}

/// The digits at the start of `s` as a number, and what follows them.
fn leading_number(s: &str) -> Option<(u64, &str)> {
    let end = s.find(|c: char| !c.is_ascii_digit()).unwrap_or(s.len());
    if end == 0 {
        return None;
    }
    // A number too large for u64 is still a version; it saturates.
    Some((s[..end].parse().unwrap_or(u64::MAX), &s[end..]))
}

/// The first `libcurl/X.Y.Z` in `line` (at a word boundary), and the byte
/// offset where it ends.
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

/// Read `curl -V`'s first line. Pure.
fn parse_curl_version(text: &str) -> CurlVersionInfo {
    let first = text.split('\n').next().unwrap_or("");
    let Some((libcurl, end)) = find_libcurl(first) else {
        return CurlVersionInfo {
            libcurl: None,
            backends: Vec::new(),
        };
    };
    let backends = first[end..]
        .split_whitespace()
        .filter_map(|token| {
            let selected = !(token.len() >= 2 && token.starts_with('(') && token.ends_with(')'));
            let bare = if selected { token } else { &token[1..token.len() - 1] };
            let name = bare.split('/').next().unwrap_or("");
            (!name.is_empty()).then(|| Backend {
                name: name.to_string(),
                selected,
            })
        })
        .collect();
    CurlVersionInfo {
        libcurl: Some(libcurl),
        backends,
    }
}

/// Why a curl, by its `curl -V` output, must not be given a client
/// certificate — it would present it before verifying the server — or None
/// when it verifies the server in the handshake. Fails closed: an output it
/// cannot read is refused. Every OpenSSL-family backend listed counts, the
/// default or not. Pure.
pub(crate) fn curl_client_certificate_refusal(version_output: &str) -> Option<String> {
    let info = parse_curl_version(version_output);
    let Some(libcurl) = info.libcurl else {
        return Some(
            "Could not read which curl this is (`curl -V`), so it cannot be trusted to verify \
             the panel before presenting the client certificate."
                .to_string(),
        );
    };
    let family = info.backends.iter().find(|b| {
        CURL_OPENSSL_FAMILY
            .iter()
            .any(|name| b.name.eq_ignore_ascii_case(name))
    })?;
    if libcurl < CURL_DEFERRED_VERIFY_FIRST || libcurl >= CURL_DEFERRED_VERIFY_FIXED {
        return None;
    }
    let fixed = CURL_DEFERRED_VERIFY_FIXED.map(|n| n.to_string()).join(".");
    Some(format!(
        "curl {} with {} verifies the panel only after the TLS handshake, so it would present \
         this machine's client certificate to whatever answers before checking it is the panel. \
         Lamaste does not use it to call the panel. Install curl {} or later (or a curl built \
         with another TLS library) and retry.",
        libcurl.map(|n| n.to_string()).join("."),
        family.name,
        fixed
    ))
}

/// The verdict on the curl on the PATH, read once per process.
static VERDICT: OnceLock<Option<String>> = OnceLock::new();

/// An error unless `curl` (the one on the PATH) verifies the server in the
/// handshake. Runs `curl -V` once per process (blocking: call it where
/// subprocesses run, inside `spawn_blocking`). Call it before every curl
/// invocation that presents a client certificate.
pub(crate) fn assert_curl_verifies_in_handshake() -> Result<(), String> {
    let verdict = VERDICT.get_or_init(|| {
        match std::process::Command::new("curl")
            .arg("-V")
            .stdin(std::process::Stdio::null())
            .output()
        {
            Ok(output) if output.status.success() => {
                curl_client_certificate_refusal(&String::from_utf8_lossy(&output.stdout))
            }
            Ok(output) => Some(format!(
                "Could not run `curl -V` ({}), so curl cannot be trusted to verify the panel.",
                String::from_utf8_lossy(&output.stderr).trim()
            )),
            Err(e) => Some(format!(
                "Could not run `curl -V` ({}), so curl cannot be trusted to verify the panel.",
                e
            )),
        }
    });
    match verdict {
        None => Ok(()),
        Some(refusal) => Err(refusal.clone()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const CASES: &str = include_str!("../../../../core/lib/test/fixtures/curl-tls-cases.json");

    #[test]
    fn the_shared_cases() {
        let cases: serde_json::Value = serde_json::from_str(CASES).unwrap();
        let cases = cases["cases"].as_array().unwrap();
        assert!(cases.len() >= 10);
        for case in cases {
            let name = case["name"].as_str().unwrap();
            let first = case["first"].as_str().unwrap();
            let refused = case["refused"].as_bool().unwrap();
            let output = format!("{}\nRelease-Date: 2026-01-01\n", first);
            let refusal = curl_client_certificate_refusal(&output);
            assert_eq!(refusal.is_some(), refused, "{}", name);
            if refused && parse_curl_version(first).libcurl.is_some() {
                let refusal = refusal.unwrap();
                assert!(refusal.contains("only after the TLS handshake"), "{}", name);
                assert!(refusal.contains("Install curl 8.24.0 or later"), "{}", name);
            }
        }
    }

    #[test]
    fn the_version_and_non_default_backends_are_read() {
        let info = parse_curl_version(
            "curl 8.7.1 (x86_64-apple-darwin25.0) libcurl/8.7.1 (SecureTransport) LibreSSL/3.3.6 zlib/1.2.12",
        );
        assert_eq!(info.libcurl, Some([8, 7, 1]));
        assert_eq!(
            info.backends[..2],
            [
                Backend { name: "SecureTransport".into(), selected: false },
                Backend { name: "LibreSSL".into(), selected: true },
            ]
        );
        // Only the first line counts.
        assert_eq!(parse_curl_version("x\nlibcurl/8.18.0 OpenSSL/3").libcurl, None);
        // A word that merely ends in "libcurl/" is not curl's.
        assert_eq!(parse_curl_version("notlibcurl/8.18.0 OpenSSL/3").libcurl, None);
    }

    #[test]
    fn the_message_names_the_version_and_library() {
        let refusal = curl_client_certificate_refusal(
            "curl 8.18.0 (x86_64-pc-linux-gnu) libcurl/8.18.0 GnuTLS/3.8.9 (OpenSSL/3.5.5)",
        )
        .unwrap();
        assert!(refusal.starts_with("curl 8.18.0 with OpenSSL verifies"), "{}", refusal);
    }
}
