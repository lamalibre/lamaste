//! The config frame (protocol version 1): read, parsed strictly and checked against its caps.
//!
//! Every cap on a string is measured on the string as the frame encodes it (escaped JSON), so the
//! caps add up to a bound on the frame itself (see the design note's frame-limit table).

use base64::Engine;
use serde::Deserialize;
use serde_json::value::RawValue;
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
struct RawFrame<'a> {
    v: u32,
    connect: RawConnect,
    #[serde(rename = "serverName")]
    server_name: String,
    trust: RawTrust,
    #[serde(borrow)]
    identity: &'a RawValue,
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

/// The identity object. It is not a tagged enum: serde would buffer it (secrets included) in its
/// own copies to find the tag. The secrets stay raw JSON, borrowed from the zeroizing frame
/// buffer, and are unescaped by `secret_string` straight into zeroizing buffers.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawIdentity<'a> {
    kind: String,
    #[serde(rename = "certChain", borrow)]
    cert_chain: Option<&'a RawValue>,
    #[serde(borrow)]
    key: Option<&'a RawValue>,
    #[serde(borrow)]
    data: Option<&'a RawValue>,
    #[serde(borrow)]
    password: Option<&'a RawValue>,
    label: Option<String>,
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

/// A JSON string token (already checked by serde_json as part of the frame), unescaped into a
/// buffer allocated once at the token's length: an unescaped string is never longer, so nothing is
/// reallocated and no copy is left behind.
fn secret_string(raw: &RawValue) -> Result<Zeroizing<String>, Invalid> {
    let inner = raw.get().as_bytes().strip_prefix(b"\"").and_then(|t| t.strip_suffix(b"\"")).ok_or(Invalid)?;
    let mut out = Zeroizing::new(Vec::with_capacity(inner.len()));
    let mut i = 0;
    while let Some(&byte) = inner.get(i) {
        i += 1;
        if byte < 0x20 || byte == b'"' {
            return Err(Invalid);
        }
        if byte != b'\\' {
            out.push(byte);
            continue;
        }
        let escape = *inner.get(i).ok_or(Invalid)?;
        i += 1;
        let c = match escape {
            b'"' => '"',
            b'\\' => '\\',
            b'/' => '/',
            b'b' => '\u{8}',
            b'f' => '\u{c}',
            b'n' => '\n',
            b'r' => '\r',
            b't' => '\t',
            b'u' => {
                let high = hex4(inner, &mut i)?;
                let code = match high {
                    0xD800..=0xDBFF => {
                        if inner.get(i..i + 2) != Some(b"\\u") {
                            return Err(Invalid);
                        }
                        i += 2;
                        let low = hex4(inner, &mut i)?;
                        if !(0xDC00..=0xDFFF).contains(&low) {
                            return Err(Invalid);
                        }
                        0x10000 + ((high - 0xD800) << 10) + (low - 0xDC00)
                    }
                    0xDC00..=0xDFFF => return Err(Invalid),
                    code => code,
                };
                char::from_u32(code).ok_or(Invalid)?
            }
            _ => return Err(Invalid),
        };
        out.extend_from_slice(c.encode_utf8(&mut [0u8; 4]).as_bytes());
    }
    std::str::from_utf8(&out).map_err(|_| Invalid)?;
    // Moves the checked buffer; `out` keeps an empty vector.
    let text = String::from_utf8(std::mem::take(&mut *out)).map_err(|_| Invalid)?;
    Ok(Zeroizing::new(text))
}

fn hex4(bytes: &[u8], i: &mut usize) -> Result<u32, Invalid> {
    let digits = bytes.get(*i..*i + 4).ok_or(Invalid)?;
    *i += 4;
    let text = std::str::from_utf8(digits).map_err(|_| Invalid)?;
    if !text.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(Invalid);
    }
    u32::from_str_radix(text, 16).map_err(|_| Invalid)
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

    let identity: RawIdentity<'_> = serde_json::from_str(raw.identity.get()).map_err(|_| Invalid)?;
    let RawIdentity { kind, cert_chain, key, data, password, label } = identity;
    let identity = match (kind.as_str(), cert_chain, key, data, password, label) {
        ("pem", Some(cert_chain), Some(key), None, None, None) => {
            let cert_chain = secret_string(cert_chain)?;
            let key = secret_string(key)?;
            within(&cert_chain, MAX_PEM_CHAIN)?;
            within(&key, MAX_PEM_KEY)?;
            Identity::Pem { cert_chain, key }
        }
        ("p12", None, None, Some(data), Some(password), None) => {
            let data = secret_string(data)?;
            let password = secret_string(password)?;
            if data.is_empty() || data.len() > MAX_P12.div_ceil(3) * 4 {
                return Err(Invalid);
            }
            let mut decoded = Zeroizing::new(Vec::with_capacity(data.len().div_ceil(4) * 3));
            engine.decode_vec(data.as_bytes(), &mut decoded).map_err(|_| Invalid)?;
            if decoded.len() > MAX_P12 {
                return Err(Invalid);
            }
            // The password may be empty (OpenSSL then tries "no password" and "").
            if encoded_len(&password) > MAX_P12_PASSWORD {
                return Err(Invalid);
            }
            Identity::P12 { data: decoded, password }
        }
        ("keychain", None, None, None, None, Some(label)) => {
            within(&label, MAX_KEYCHAIN_LABEL)?;
            Identity::Keychain { label }
        }
        ("none", None, None, None, None, None) => Identity::None,
        _ => return Err(Invalid),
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
        let text = serde_json::to_string(&base())
            .unwrap()
            .replacen("\"kind\":\"none\"", "\"kind\":\"none\",\"kind\":\"none\"", 1);
        assert!(parse(text.as_bytes()).is_err());
    }

    #[test]
    fn an_identity_carries_exactly_its_kind_s_fields() {
        for identity in [
            json!({ "kind": "pem", "certChain": "c" }),
            json!({ "kind": "pem", "key": "k" }),
            json!({ "kind": "pem", "certChain": "c", "key": "k", "password": "p" }),
            json!({ "kind": "p12", "data": "AA==" }),
            json!({ "kind": "p12", "data": "AA==", "password": "", "label": "x" }),
            json!({ "kind": "keychain" }),
            json!({ "kind": "keychain", "label": "x", "key": "k" }),
            json!({ "kind": "pem", "certChain": null, "key": "k" }),
            json!({ "kind": "other" }),
            json!({ "certChain": "c", "key": "k" }),
            json!("none"),
        ] {
            let mut frame = base();
            frame["identity"] = identity.clone();
            assert!(check(&frame).is_err(), "{identity}");
        }
        let mut frame = base();
        frame["identity"] = json!({ "kind": "keychain", "label": "x" });
        assert!(matches!(check(&frame).unwrap().identity, Identity::Keychain { .. }));
    }

    #[test]
    fn secrets_unescape_as_serde_json_does() {
        for text in [
            "",
            "-----BEGIN PRIVATE KEY-----\nMIIB/+==\n-----END PRIVATE KEY-----\n",
            "quote \" backslash \\ slash / tab \t controls \u{1}\u{8}\u{c}\u{1f}",
            "ğüş 漢字 😀 \u{7f} \u{2028}",
        ] {
            let raw = serde_json::to_string(text).unwrap();
            let value: Box<RawValue> = serde_json::from_str(&raw).unwrap();
            assert_eq!(&*secret_string(&value).unwrap(), text);
        }
        // Escapes serde_json does not write but JSON allows.
        for (json, text) in [
            (r#""\/\u0041\ud83d\ude00\u00e9""#, "/A😀é"),
            (r#""a\u000ab""#, "a\nb"),
        ] {
            let value: Box<RawValue> = serde_json::from_str(json).unwrap();
            assert_eq!(&*secret_string(&value).unwrap(), text);
        }
        for json in [r#""\ud83d""#, r#""\ude00""#, r#""\ud83d\u0041""#, r#""\x""#, r#""\u12""#, "1", "null"] {
            // Refused by serde_json when the frame is parsed, or here.
            if let Ok(value) = serde_json::from_str::<Box<RawValue>>(json) {
                assert!(secret_string(&value).is_err(), "{json}");
            }
        }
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
