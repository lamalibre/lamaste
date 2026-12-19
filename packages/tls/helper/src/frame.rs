//! The config frame (protocol version 1): read, parsed strictly and checked against its caps.
//!
//! Every cap on a string is measured on the string as the frame encodes it (escaped JSON), so the
//! caps add up to a bound on the frame itself (see the design note's frame-limit table).

use base64::Engine;
use serde::Deserialize;
use std::io::Read;
use std::net::IpAddr;
use zeroize::Zeroizing;

/// The largest config frame, in bytes.
pub const MAX_FRAME: usize = 2 * 1024 * 1024;
pub const MAX_ADDRESSES: usize = 8;
pub const MAX_ANCHORS: usize = 1024;
pub const MAX_ANCHOR_DER: usize = 16 * 1024;
pub const MAX_ANCHORS_DER: usize = 1024 * 1024;
pub const MAX_SYSTEM_PATHS: usize = 16;
pub const MAX_PATH: usize = 4096;
pub const MAX_PEM_CHAIN: usize = 64 * 1024;
pub const MAX_PEM_CHAIN_CERTS: usize = 8;
pub const MAX_PEM_KEY: usize = 16 * 1024;
pub const MAX_P12: usize = 128 * 1024;
pub const MAX_P12_PASSWORD: usize = 1024;
pub const MAX_KEYCHAIN_LABEL: usize = 256;
pub const MAX_SERVER_NAME: usize = 253;
pub const MAX_ALPN: usize = 8;
pub const MAX_ALPN_NAME: usize = 255;
pub const MAX_TIMEOUT_MS: u32 = 300_000;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawFrame {
    v: u32,
    connect: RawConnect,
    #[serde(rename = "serverName")]
    server_name: String,
    trust: RawTrust,
    identity: RawIdentity,
    #[serde(default)]
    alpn: Vec<String>,
    #[serde(rename = "timeoutsMs")]
    timeouts: RawTimeouts,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawConnect {
    addresses: Vec<String>,
    port: u16,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawTrust {
    anchors: Option<Vec<String>>,
    system: Option<RawSystem>,
    #[serde(rename = "pinSha256")]
    pin_sha256: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawSystem {
    #[serde(default)]
    files: Vec<String>,
    #[serde(default)]
    dirs: Vec<String>,
}

#[derive(Deserialize)]
#[serde(tag = "kind", deny_unknown_fields)]
enum RawIdentity {
    #[serde(rename = "pem")]
    Pem {
        #[serde(rename = "certChain")]
        cert_chain: Zeroizing<String>,
        key: Zeroizing<String>,
    },
    #[serde(rename = "p12")]
    P12 { data: Zeroizing<String>, password: Zeroizing<String> },
    #[serde(rename = "keychain")]
    Keychain { label: String },
    // A struct variant, so that `deny_unknown_fields` applies to it as well.
    #[serde(rename = "none")]
    None {},
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawTimeouts {
    connect: u32,
    handshake: u32,
}

/// Where the trust anchors come from.
pub enum TrustSource {
    /// These certificates (DER) and nothing else.
    Anchors(Vec<Vec<u8>>),
    /// The PEM bundle files and hashed certificate directories curl would read.
    System { files: Vec<String>, dirs: Vec<String> },
}

/// The client identity to present.
pub enum Identity {
    Pem { cert_chain: Zeroizing<String>, key: Zeroizing<String> },
    P12 { data: Zeroizing<Vec<u8>>, password: Zeroizing<String> },
    Keychain { label: String },
    None,
}

impl Identity {
    pub fn presents_certificate(&self) -> bool {
        !matches!(self, Identity::None)
    }
}

/// A frame that passed every check.
pub struct Config {
    pub addresses: Vec<IpAddr>,
    pub port: u16,
    pub server_name: String,
    pub trust: TrustSource,
    pub pin_sha256: Option<[u8; 32]>,
    pub identity: Identity,
    pub alpn: Vec<Vec<u8>>,
    pub connect_timeout_ms: u32,
    pub handshake_timeout_ms: u32,
}

/// A frame that cannot be used. The helper answers `config`; nothing says which field, so the
/// status frame never echoes frame contents.
#[derive(Debug, PartialEq, Eq)]
pub struct Invalid;

/// Reads the length-prefixed frame from `input`.
pub fn read(input: &mut impl Read) -> Result<Zeroizing<Vec<u8>>, Invalid> {
    let mut prefix = [0u8; 4];
    input.read_exact(&mut prefix).map_err(|_| Invalid)?;
    let length = u32::from_be_bytes(prefix) as usize;
    if length == 0 || length > MAX_FRAME {
        return Err(Invalid);
    }
    let mut frame = Zeroizing::new(vec![0u8; length]);
    input.read_exact(&mut frame).map_err(|_| Invalid)?;
    Ok(frame)
}

/// Length of `text` as a JSON string encodes it, without the quotes (serde_json's escaping).
pub fn encoded_len(text: &str) -> usize {
    text.chars()
        .map(|c| match c {
            '"' | '\\' | '\n' | '\r' | '\t' | '\u{8}' | '\u{c}' => 2,
            c if (c as u32) < 0x20 => 6,
            c => c.len_utf8(),
        })
        .sum()
}

fn within(text: &str, max: usize) -> Result<(), Invalid> {
    if text.is_empty() || encoded_len(text) > max { Err(Invalid) } else { Ok(()) }
}

/// Parses and checks a frame.
pub fn parse(bytes: &[u8]) -> Result<Config, Invalid> {
    if bytes.len() > MAX_FRAME {
        return Err(Invalid);
    }
    let raw: RawFrame = serde_json::from_slice(bytes).map_err(|_| Invalid)?;
    if raw.v != 1 {
        return Err(Invalid);
    }

    if raw.connect.addresses.is_empty() || raw.connect.addresses.len() > MAX_ADDRESSES || raw.connect.port == 0 {
        return Err(Invalid);
    }
    let addresses = raw
        .connect
        .addresses
        .iter()
        .map(|a| if a.len() <= 45 { a.parse::<IpAddr>().map_err(|_| Invalid) } else { Err(Invalid) })
        .collect::<Result<Vec<_>, _>>()?;

    within(&raw.server_name, MAX_SERVER_NAME)?;
    rustls::pki_types::ServerName::try_from(raw.server_name.as_str()).map_err(|_| Invalid)?;

    let engine = base64::engine::general_purpose::STANDARD;
    let trust = match (raw.trust.anchors, raw.trust.system) {
        (Some(anchors), None) => {
            if anchors.is_empty() || anchors.len() > MAX_ANCHORS {
                return Err(Invalid);
            }
            let mut total = 0usize;
            let mut out = Vec::with_capacity(anchors.len());
            for anchor in &anchors {
                if anchor.len() > MAX_ANCHOR_DER.div_ceil(3) * 4 {
                    return Err(Invalid);
                }
                let der = engine.decode(anchor).map_err(|_| Invalid)?;
                if der.is_empty() || der.len() > MAX_ANCHOR_DER {
                    return Err(Invalid);
                }
                total += der.len();
                if total > MAX_ANCHORS_DER {
                    return Err(Invalid);
                }
                out.push(der);
            }
            TrustSource::Anchors(out)
        }
        (None, Some(system)) => {
            let count = system.files.len() + system.dirs.len();
            if count == 0 || count > MAX_SYSTEM_PATHS {
                return Err(Invalid);
            }
            for path in system.files.iter().chain(system.dirs.iter()) {
                within(path, MAX_PATH)?;
                if !path.starts_with('/') || path.contains('\0') {
                    return Err(Invalid);
                }
            }
            TrustSource::System { files: system.files, dirs: system.dirs }
        }
        _ => return Err(Invalid),
    };

    let pin_sha256 = match raw.trust.pin_sha256 {
        None => None,
        Some(pin) => {
            if pin.len() > 44 {
                return Err(Invalid);
            }
            let bytes = engine.decode(&pin).map_err(|_| Invalid)?;
            Some(<[u8; 32]>::try_from(bytes.as_slice()).map_err(|_| Invalid)?)
        }
    };

    let identity = match raw.identity {
        RawIdentity::Pem { cert_chain, key } => {
            within(&cert_chain, MAX_PEM_CHAIN)?;
            within(&key, MAX_PEM_KEY)?;
            Identity::Pem { cert_chain, key }
        }
        RawIdentity::P12 { data, password } => {
            if data.is_empty() || data.len() > MAX_P12.div_ceil(3) * 4 {
                return Err(Invalid);
            }
            let decoded = Zeroizing::new(engine.decode(data.as_bytes()).map_err(|_| Invalid)?);
            if decoded.len() > MAX_P12 {
                return Err(Invalid);
            }
            // The password may be empty (OpenSSL then tries "no password" and "").
            if encoded_len(&password) > MAX_P12_PASSWORD {
                return Err(Invalid);
            }
            Identity::P12 { data: decoded, password }
        }
        RawIdentity::Keychain { label } => {
            within(&label, MAX_KEYCHAIN_LABEL)?;
            Identity::Keychain { label }
        }
        RawIdentity::None {} => Identity::None,
    };

    if raw.alpn.len() > MAX_ALPN {
        return Err(Invalid);
    }
    for name in &raw.alpn {
        within(name, MAX_ALPN_NAME)?;
        if name.len() > MAX_ALPN_NAME {
            return Err(Invalid);
        }
    }
    let alpn = raw.alpn.into_iter().map(String::into_bytes).collect();

    let check_timeout = |ms: u32| if ms == 0 || ms > MAX_TIMEOUT_MS { Err(Invalid) } else { Ok(ms) };
    Ok(Config {
        addresses,
        port: raw.connect.port,
        server_name: raw.server_name,
        trust,
        pin_sha256,
        identity,
        alpn,
        connect_timeout_ms: check_timeout(raw.timeouts.connect)?,
        handshake_timeout_ms: check_timeout(raw.timeouts.handshake)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn b64(bytes: &[u8]) -> String {
        base64::engine::general_purpose::STANDARD.encode(bytes)
    }

    fn base() -> serde_json::Value {
        json!({
            "v": 1,
            "connect": { "addresses": ["203.0.113.10"], "port": 9292 },
            "serverName": "203.0.113.10",
            "trust": { "anchors": [b64(&[0x30, 0x00])], "pinSha256": b64(&[7u8; 32]) },
            "identity": { "kind": "none" },
            "alpn": ["http/1.1"],
            "timeoutsMs": { "connect": 10000, "handshake": 10000 }
        })
    }

    fn check(frame: &serde_json::Value) -> Result<Config, Invalid> {
        parse(&serde_json::to_vec(frame).unwrap())
    }

    #[test]
    fn accepts_the_documented_frame() {
        let config = check(&base()).unwrap();
        assert_eq!(config.port, 9292);
        assert_eq!(config.pin_sha256, Some([7u8; 32]));
    }

    #[test]
    fn refuses_unknown_and_duplicate_keys() {
        let mut frame = base();
        frame["extra"] = json!(1);
        assert!(check(&frame).is_err());
        let mut frame = base();
        frame["identity"] = json!({ "kind": "none", "label": "x" });
        assert!(check(&frame).is_err());
        let mut frame = base();
        frame["identity"] = json!({ "kind": "p12", "data": "AA==", "password": "", "extra": 1 });
        assert!(check(&frame).is_err());
        let text = serde_json::to_string(&base()).unwrap().replacen("\"v\":1", "\"v\":1,\"v\":1", 1);
        assert!(parse(text.as_bytes()).is_err());
    }

    #[test]
    fn refuses_host_names_and_bad_addresses() {
        for address in ["localhost", "panel.example.com", "1.2.3", "01.2.3.4", "", "::ffff:1.2.3.4.5"] {
            let mut frame = base();
            frame["connect"]["addresses"] = json!([address]);
            assert!(check(&frame).is_err(), "{address}");
        }
        let mut frame = base();
        frame["connect"]["addresses"] = json!(vec!["127.0.0.1"; 9]);
        assert!(check(&frame).is_err());
        let mut frame = base();
        frame["connect"]["addresses"] = json!(["127.0.0.1", "::1"]);
        assert!(check(&frame).is_ok());
    }

    #[test]
    fn needs_exactly_one_trust_source() {
        let mut frame = base();
        frame["trust"] = json!({ "pinSha256": b64(&[0u8; 32]) });
        assert!(check(&frame).is_err());
        let mut frame = base();
        frame["trust"]["system"] = json!({ "files": ["/etc/ssl/cert.pem"] });
        assert!(check(&frame).is_err());
        let mut frame = base();
        frame["trust"] = json!({ "system": { "files": ["relative.pem"] } });
        assert!(check(&frame).is_err());
        let mut frame = base();
        frame["trust"] = json!({ "system": { "files": [], "dirs": [] } });
        assert!(check(&frame).is_err());
        let mut frame = base();
        frame["trust"]["pinSha256"] = json!(b64(&[0u8; 31]));
        assert!(check(&frame).is_err());
    }

    /// Builds the largest frame: every field at its cap, measured as encoded.
    fn largest() -> serde_json::Value {
        let anchor = b64(&vec![0x30u8; MAX_ANCHOR_DER]);
        let anchors: Vec<String> = (0..MAX_ANCHORS_DER / MAX_ANCHOR_DER).map(|_| anchor.clone()).collect();
        let path = format!("/{}", "a".repeat(MAX_PATH - 1));
        json!({
            "v": 1,
            "connect": { "addresses": vec!["2001:db8:ffff:ffff:ffff:ffff:ffff:ffff"; MAX_ADDRESSES], "port": 65535 },
            "serverName": format!("{}.{}.{}.{}", "a".repeat(63), "b".repeat(63), "c".repeat(63), "d".repeat(61)),
            "trust": { "anchors": anchors, "pinSha256": b64(&[1u8; 32]) },
            "identity": { "kind": "p12", "data": b64(&vec![0u8; MAX_P12]), "password": "\"".repeat(MAX_P12_PASSWORD / 2) },
            "alpn": vec!["x".repeat(MAX_ALPN_NAME); MAX_ALPN],
            "timeoutsMs": { "connect": MAX_TIMEOUT_MS, "handshake": MAX_TIMEOUT_MS },
            "_path": path
        })
    }

    #[test]
    fn the_largest_frame_fits_and_one_byte_more_is_refused() {
        let mut frame = largest();
        frame.as_object_mut().unwrap().remove("_path");
        let bytes = serde_json::to_vec(&frame).unwrap();
        assert!(bytes.len() <= MAX_FRAME, "{}", bytes.len());
        assert!(parse(&bytes).is_ok());

        // One byte past each cap.
        let mut over = frame.clone();
        over["identity"]["password"] = json!(format!("{}a", "\"".repeat(MAX_P12_PASSWORD / 2)));
        assert!(check(&over).is_err(), "password");
        let mut over = frame.clone();
        over["identity"]["data"] = json!(b64(&vec![0u8; MAX_P12 + 1]));
        assert!(check(&over).is_err(), "p12");
        let mut over = frame.clone();
        over["trust"]["anchors"][0] = json!(b64(&vec![0x30u8; MAX_ANCHOR_DER + 1]));
        assert!(check(&over).is_err(), "anchor");
        let mut over = frame.clone();
        over["trust"]["anchors"].as_array_mut().unwrap().push(json!(b64(&[0x30])));
        assert!(check(&over).is_err(), "anchor total");
        let mut over = frame.clone();
        over["alpn"][0] = json!("x".repeat(MAX_ALPN_NAME + 1));
        assert!(check(&over).is_err(), "alpn");
        let mut over = frame.clone();
        over["timeoutsMs"]["connect"] = json!(MAX_TIMEOUT_MS + 1);
        assert!(check(&over).is_err(), "timeout");

        // The PEM and keychain caps count escapes: a newline is two bytes in the frame.
        let pem_at_cap = "\n".repeat(MAX_PEM_CHAIN / 2);
        let mut pem = base();
        pem["identity"] = json!({ "kind": "pem", "certChain": pem_at_cap, "key": "k" });
        assert!(check(&pem).is_ok(), "pem chain at cap");
        pem["identity"]["certChain"] = json!(format!("{pem_at_cap}a"));
        assert!(check(&pem).is_err(), "pem chain");
        let mut key = base();
        key["identity"] = json!({ "kind": "pem", "certChain": "c", "key": "\u{1}".repeat(MAX_PEM_KEY / 6 + 1) });
        assert!(check(&key).is_err(), "pem key");
        let mut label = base();
        label["identity"] = json!({ "kind": "keychain", "label": "é".repeat(MAX_KEYCHAIN_LABEL / 2) });
        assert!(check(&label).is_ok(), "label at cap");
        label["identity"]["label"] = json!(format!("{}a", "é".repeat(MAX_KEYCHAIN_LABEL / 2)));
        assert!(check(&label).is_err(), "label");

        // System paths: sixteen at their cap fit; seventeen do not; one byte longer does not.
        let path = largest()["_path"].as_str().unwrap().to_owned();
        let mut system = frame.clone();
        system["trust"] = json!({ "system": { "files": vec![path.clone(); 8], "dirs": vec![path.clone(); 8] } });
        let bytes = serde_json::to_vec(&system).unwrap();
        assert!(bytes.len() <= MAX_FRAME);
        assert!(parse(&bytes).is_ok(), "system paths at cap");
        system["trust"]["system"]["dirs"].as_array_mut().unwrap().push(json!(path.clone()));
        assert!(check(&system).is_err(), "seventeen paths");
        let mut long = frame.clone();
        long["trust"] = json!({ "system": { "files": [format!("{path}a")] } });
        assert!(check(&long).is_err(), "path");
    }

    #[test]
    fn reads_the_length_prefix() {
        let body = serde_json::to_vec(&base()).unwrap();
        let mut framed = (body.len() as u32).to_be_bytes().to_vec();
        framed.extend_from_slice(&body);
        assert_eq!(&*read(&mut framed.as_slice()).unwrap(), &body[..]);
        let mut too_long = ((MAX_FRAME + 1) as u32).to_be_bytes().to_vec();
        too_long.extend_from_slice(&body);
        assert!(read(&mut too_long.as_slice()).is_err());
        assert!(read(&mut &framed[..framed.len() - 1]).is_err());
    }

    #[test]
    fn measures_escapes() {
        assert_eq!(encoded_len("a\"\\\n\u{1}é"), 1 + 2 + 2 + 2 + 6 + 2);
        assert_eq!(serde_json::to_string("a\"\\\n\u{1}é").unwrap().len() - 2, encoded_len("a\"\\\n\u{1}é"));
    }
}
