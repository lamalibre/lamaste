//! The P12 parser against the fixture matrix: it accepts a fixture exactly when some supported
//! Node accepts it (`manifest.json`'s `accept`, recorded by `node-verdicts.cjs`).

use lamaste_tls::p12::{self, P12Error};
use std::path::Path;

fn fixtures() -> Vec<serde_json::Value> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/p12");
    let manifest: serde_json::Value = serde_json::from_slice(&std::fs::read(dir.join("manifest.json")).unwrap()).unwrap();
    manifest["fixtures"].as_array().unwrap().clone()
}

fn read(file: &str) -> Vec<u8> {
    std::fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/p12").join(file)).unwrap()
}

#[test]
fn accepts_exactly_what_some_supported_node_accepts() {
    let mut wrong = Vec::new();
    for fixture in fixtures() {
        let file = fixture["file"].as_str().unwrap();
        let password = fixture["password"].as_str().unwrap();
        let expected = fixture["accept"].as_bool().expect("run node-verdicts.cjs record first");
        let result = p12::parse(&read(file), password);
        let accepted = matches!(&result, Ok(parsed) if !parsed.certs.is_empty());
        if accepted != expected {
            wrong.push(format!("{file} ({}): expected {expected}, got {:?}", fixture["args"], result.err()));
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn a_wrong_password_is_refused() {
    for fixture in fixtures() {
        if !fixture["accept"].as_bool().unwrap() {
            continue;
        }
        let file = fixture["file"].as_str().unwrap();
        let args = fixture["args"].as_str().unwrap();
        let flags: Vec<&str> = args.split_whitespace().collect();
        let result = p12::parse(&read(file), "not the password");
        // Without a MAC and without encryption nothing depends on the password, as in OpenSSL.
        if args.contains("-keypbe NONE -certpbe NONE") && flags.contains(&"-nomac") {
            assert!(result.is_ok(), "{file}");
            continue;
        }
        let err = result.err().unwrap_or_else(|| panic!("{file} ({args}) accepted a wrong password"));
        let expected = if flags.contains(&"-nomac") { P12Error::Decrypt } else { P12Error::BadPassword };
        assert_eq!(err, expected, "{file} ({args})");
    }
}

#[test]
fn truncations_never_panic() {
    let data = read("001.p12");
    for len in 0..data.len() {
        assert!(p12::parse(&data[..len], "pw").is_err());
    }
}
