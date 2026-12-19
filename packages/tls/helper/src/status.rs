//! The status frame: a 4-byte big-endian length and one JSON object of at most 4 KiB.

use serde_json::{Map, Value, json};
use std::io::Write;

pub const MAX_STATUS: usize = 4096;

/// A failure's code (the design note's table) with the detail Node needs to reproduce its own
/// error codes: `errno` for `connect`, `reason` for the others. Both are fixed identifiers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Failure {
    pub code: Code,
    pub reason: Option<&'static str>,
    pub errno: Option<&'static str>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Code {
    Untrusted,
    Pin,
    Name,
    Expired,
    Connect,
    Timeout,
    Identity,
    Config,
    Tls,
}

impl Code {
    pub fn as_str(self) -> &'static str {
        match self {
            Code::Untrusted => "untrusted",
            Code::Pin => "pin",
            Code::Name => "name",
            Code::Expired => "expired",
            Code::Connect => "connect",
            Code::Timeout => "timeout",
            Code::Identity => "identity",
            Code::Config => "config",
            Code::Tls => "tls",
        }
    }
}

impl Failure {
    pub const fn new(code: Code) -> Self {
        Self { code, reason: None, errno: None }
    }

    pub const fn because(code: Code, reason: &'static str) -> Self {
        Self { code, reason: Some(reason), errno: None }
    }

    pub const fn connect(errno: &'static str) -> Self {
        Self { code: Code::Connect, reason: None, errno: Some(errno) }
    }

    pub fn to_json(&self) -> Value {
        let mut object = Map::new();
        object.insert("v".into(), json!(1));
        object.insert("ok".into(), json!(false));
        object.insert("code".into(), json!(self.code.as_str()));
        if let Some(reason) = self.reason {
            object.insert("reason".into(), json!(reason));
        }
        if let Some(errno) = self.errno {
            object.insert("errno".into(), json!(errno));
        }
        Value::Object(object)
    }
}

/// The success frame: the protocol version and the negotiated ALPN protocol, if any.
pub fn ok_json(protocol: &str, alpn: Option<&[u8]>) -> Value {
    let alpn = alpn.map(|a| Value::String(String::from_utf8_lossy(a).into_owned())).unwrap_or(Value::Null);
    json!({ "v": 1, "ok": true, "protocol": protocol, "alpn": alpn })
}

pub fn write(out: &mut impl Write, value: &Value) -> std::io::Result<()> {
    let body = serde_json::to_vec(value)?;
    assert!(body.len() <= MAX_STATUS, "a status frame never exceeds 4 KiB");
    let mut framed = (body.len() as u32).to_be_bytes().to_vec();
    framed.extend_from_slice(&body);
    out.write_all(&framed)?;
    out.flush()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_failures() {
        let value = Failure::because(Code::Untrusted, "self_signed").to_json();
        assert_eq!(value, json!({ "v": 1, "ok": false, "code": "untrusted", "reason": "self_signed" }));
        let value = Failure::connect("ECONNREFUSED").to_json();
        assert_eq!(value, json!({ "v": 1, "ok": false, "code": "connect", "errno": "ECONNREFUSED" }));
        let mut out = Vec::new();
        write(&mut out, &ok_json("TLSv1.3", Some(b"http/1.1"))).unwrap();
        assert_eq!(u32::from_be_bytes(out[..4].try_into().unwrap()) as usize, out.len() - 4);
    }

    #[test]
    fn the_largest_answer_fits() {
        // ALPN names are capped at 255 bytes; each may become six bytes of escapes.
        let alpn = vec![1u8; 255];
        let value = ok_json("TLSv1.3", Some(&alpn));
        assert!(serde_json::to_vec(&value).unwrap().len() <= MAX_STATUS);
    }
}
