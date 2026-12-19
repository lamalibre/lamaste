//! The verifier's table of checks, row by row, and the order between them.

use lamaste_tls::frame::TrustSource;
use lamaste_tls::status::{Code, Failure};
use lamaste_tls::trust;
use lamaste_tls::verify::Verifier;
use rcgen::{
    PublicKeyData, BasicConstraints, CertificateParams, CustomExtension, DistinguishedName, DnType, ExtendedKeyUsagePurpose, IsCa,
    Issuer, KeyPair, KeyUsagePurpose, SanType, SigningKey, date_time_ymd,
};
use rustls::client::danger::ServerCertVerifier;
use rustls::internal::msgs::codec::Codec;
use rustls::{DigitallySignedStruct, SignatureScheme};
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use sha2::{Digest, Sha256};

struct Made {
    der: CertificateDer<'static>,
    key: KeyPair,
    params: CertificateParams,
}

fn params(cn: &str, sans: &[&str]) -> CertificateParams {
    let mut params = CertificateParams::default();
    let mut name = DistinguishedName::new();
    name.push(DnType::CommonName, cn);
    params.distinguished_name = name;
    params.subject_alt_names = sans
        .iter()
        .map(|s| match s.parse() {
            Ok(ip) => SanType::IpAddress(ip),
            Err(_) => SanType::DnsName((*s).try_into().unwrap()),
        })
        .collect();
    params.not_before = date_time_ymd(2020, 1, 1);
    params.not_after = date_time_ymd(2090, 1, 1);
    params
}

fn ca(cn: &str) -> Made {
    let key = KeyPair::generate().unwrap();
    let mut params = params(cn, &[]);
    params.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
    let der = params.self_signed(&key).unwrap().der().clone();
    Made { der, key, params }
}

fn leaf(issuer: &Made, params: CertificateParams) -> Made {
    let key = KeyPair::generate().unwrap();
    let signer = Issuer::from_params(&issuer.params, &issuer.key);
    let der = params.signed_by(&key, &signer).unwrap().der().clone();
    Made { der, key, params }
}

/// As `create-lamaste` makes the IP panel's certificate: self-signed and `CA:TRUE`.
fn installer_ip(ip: &str, key: Option<KeyPair>) -> Made {
    let key = key.unwrap_or_else(|| KeyPair::generate().unwrap());
    let mut params = params(ip, &[ip]);
    params.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
    let der = params.self_signed(&key).unwrap().der().clone();
    Made { der, key, params }
}

fn verifier(anchors: &[&CertificateDer<'_>], pin: Option<[u8; 32]>) -> Verifier {
    let source = TrustSource::Anchors(anchors.iter().map(|a| a.to_vec()).collect());
    let provider = lamaste_tls::run::crypto_provider();
    Verifier::new(trust::load(&source).unwrap(), pin, provider.signature_verification_algorithms)
}

fn pin_of(made: &Made) -> [u8; 32] {
    Sha256::digest(made.key.subject_public_key_info()).into()
}

fn now() -> UnixTime {
    UnixTime::now()
}

fn name(text: &str) -> ServerName<'static> {
    ServerName::try_from(text.to_owned()).unwrap()
}

fn check(v: &Verifier, ee: &Made, chain: &[&Made], server: &str) -> Result<(), Failure> {
    let intermediates: Vec<CertificateDer<'static>> = chain.iter().map(|c| c.der.clone()).collect();
    v.check(&ee.der, &intermediates, &name(server), now())
}

fn untrusted(reason: &'static str) -> Result<(), Failure> {
    Err(Failure::because(Code::Untrusted, reason))
}

#[test]
fn a_domain_certificate_chaining_to_an_anchor_passes() {
    let root = ca("root");
    let server = leaf(&root, params("panel.example.test", &["panel.example.test"]));
    assert_eq!(check(&verifier(&[&root.der], None), &server, &[], "panel.example.test"), Ok(()));
}

#[test]
fn the_installers_ip_certificate_as_the_only_anchor_passes() {
    let ip = installer_ip("203.0.113.10", None);
    let v = verifier(&[&ip.der], Some(pin_of(&ip)));
    assert_eq!(check(&v, &ip, &[], "203.0.113.10"), Ok(()));
}

#[test]
fn row_1_an_unparsable_certificate_is_tls() {
    let v = verifier(&[&ca("root").der], None);
    let garbage = CertificateDer::from(vec![0x30, 0x03, 0x02, 0x01, 0x01]);
    let result = v.check(&garbage, &[], &name("panel.example.test"), now());
    assert_eq!(result, Err(Failure::because(Code::Tls, "bad_certificate")));
}

#[test]
fn row_2_another_key_is_pin() {
    let ip = installer_ip("203.0.113.10", None);
    let other = installer_ip("203.0.113.10", None);
    let v = verifier(&[&ip.der], Some(pin_of(&ip)));
    assert_eq!(check(&v, &other, &[], "203.0.113.10"), Err(Failure::new(Code::Pin)));
}

#[test]
fn row_2_the_pin_comes_before_trust_and_name() {
    let root = ca("root");
    let server = leaf(&ca("other"), params("elsewhere.test", &["elsewhere.test"]));
    let v = verifier(&[&root.der], Some([0u8; 32]));
    assert_eq!(check(&v, &server, &[], "panel.example.test"), Err(Failure::new(Code::Pin)));
}

#[test]
fn row_3_a_renewed_certificate_with_the_pinned_key_is_untrusted_not_pin() {
    let original = installer_ip("203.0.113.10", None);
    let pin = pin_of(&original);
    let same_key = KeyPair::from_pem(&original.key.serialize_pem()).unwrap();
    let mut renewed_params = params("203.0.113.10", &["203.0.113.10"]);
    renewed_params.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
    renewed_params.not_after = date_time_ymd(2091, 1, 1);
    let renewed_der = renewed_params.self_signed(&same_key).unwrap().der().clone();
    let renewed = Made { der: renewed_der, key: same_key, params: renewed_params };
    let v = verifier(&[&original.der], Some(pin));
    assert_eq!(check(&v, &renewed, &[], "203.0.113.10"), untrusted("self_signed"));
}

#[test]
fn row_3_untrusted_reasons() {
    let root = ca("root");
    let stranger = ca("stranger");
    let v = verifier(&[&root.der], None);
    // Issued by a CA the helper does not know.
    let server = leaf(&stranger, params("panel.example.test", &["panel.example.test"]));
    assert_eq!(check(&v, &server, &[], "panel.example.test"), untrusted("unknown_issuer"));
    // ...and that CA sent along in the chain.
    assert_eq!(check(&v, &server, &[&stranger], "panel.example.test"), untrusted("self_signed_in_chain"));
    // A self-signed certificate that is not an anchor, CA or not.
    let lone = installer_ip("203.0.113.10", None);
    assert_eq!(check(&v, &lone, &[], "203.0.113.10"), untrusted("self_signed"));
    let key = KeyPair::generate().unwrap();
    let plain = params("panel.example.test", &["panel.example.test"]);
    let der = plain.self_signed(&key).unwrap().der().clone();
    let plain = Made { der, key, params: plain };
    assert_eq!(check(&v, &plain, &[], "panel.example.test"), untrusted("self_signed"));
}

#[test]
fn row_3_only_a_self_signed_anchor_is_matched_byte_for_byte() {
    // A certificate issued by a CA the helper does not hold, given as an anchor itself: OpenSSL
    // builds no partial chain to it, and neither does the helper.
    let root = ca("root");
    let server = leaf(&root, params("panel.example.test", &["panel.example.test"]));
    let v = verifier(&[&server.der], None);
    assert_eq!(check(&v, &server, &[], "panel.example.test"), untrusted("unknown_issuer"));
}

#[test]
fn row_3_a_certificate_whose_eku_excludes_server_auth_is_untrusted() {
    let mut p = params("203.0.113.10", &["203.0.113.10"]);
    p.extended_key_usages = vec![ExtendedKeyUsagePurpose::ClientAuth];
    let key = KeyPair::generate().unwrap();
    let der = p.self_signed(&key).unwrap().der().clone();
    let client_only = Made { der, key, params: p };
    let v = verifier(&[&client_only.der], None);
    assert_eq!(check(&v, &client_only, &[], "203.0.113.10"), untrusted("purpose"));

    let root = ca("root");
    let mut p = params("panel.example.test", &["panel.example.test"]);
    p.extended_key_usages = vec![ExtendedKeyUsagePurpose::ClientAuth];
    let server = leaf(&root, p);
    assert_eq!(check(&verifier(&[&root.der], None), &server, &[], "panel.example.test"), untrusted("purpose"));
}

#[test]
fn row_4_an_expired_or_not_yet_valid_certificate() {
    let root = ca("root");
    let v = verifier(&[&root.der], None);
    let mut p = params("panel.example.test", &["panel.example.test"]);
    p.not_after = date_time_ymd(2021, 1, 1);
    let expired = leaf(&root, p);
    assert_eq!(check(&v, &expired, &[], "panel.example.test"), Err(Failure::because(Code::Expired, "expired")));
    let mut p = params("panel.example.test", &["panel.example.test"]);
    p.not_before = date_time_ymd(2089, 1, 1);
    let future = leaf(&root, p);
    assert_eq!(check(&v, &future, &[], "panel.example.test"), Err(Failure::because(Code::Expired, "not_yet_valid")));

    let mut p = params("203.0.113.10", &["203.0.113.10"]);
    p.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
    p.not_after = date_time_ymd(2021, 1, 1);
    let key = KeyPair::generate().unwrap();
    let der = p.self_signed(&key).unwrap().der().clone();
    let old_ip = Made { der, key, params: p };
    let v = verifier(&[&old_ip.der], None);
    assert_eq!(check(&v, &old_ip, &[], "203.0.113.10"), Err(Failure::because(Code::Expired, "expired")));
}

#[test]
fn trust_comes_before_validity_and_validity_before_the_name() {
    let root = ca("root");
    let mut p = params("panel.example.test", &["panel.example.test"]);
    p.not_after = date_time_ymd(2021, 1, 1);
    let expired_stranger = leaf(&ca("stranger"), p.clone());
    assert_eq!(check(&verifier(&[&root.der], None), &expired_stranger, &[], "panel.example.test"), untrusted("unknown_issuer"));
    let expired = leaf(&root, p);
    let v = verifier(&[&root.der], None);
    assert_eq!(check(&v, &expired, &[], "other.example.test"), Err(Failure::because(Code::Expired, "expired")));
}

#[test]
fn row_5_a_name_that_does_not_match() {
    let root = ca("root");
    let server = leaf(&root, params("panel.example.test", &["panel.example.test", "203.0.113.10"]));
    let v = verifier(&[&root.der], None);
    assert_eq!(check(&v, &server, &[], "other.example.test"), Err(Failure::new(Code::Name)));
    assert_eq!(check(&v, &server, &[], "203.0.113.11"), Err(Failure::new(Code::Name)));
    assert_eq!(check(&v, &server, &[], "203.0.113.10"), Ok(()));
    let ip = installer_ip("203.0.113.10", None);
    let v = verifier(&[&ip.der], None);
    assert_eq!(check(&v, &ip, &[], "198.51.100.1"), Err(Failure::new(Code::Name)));
}

#[test]
fn row_5_the_common_name_counts_only_without_a_dns_name() {
    let root = ca("root");
    let v = verifier(&[&root.der], None);
    let cn_only = leaf(&root, params("panel.example.test", &[]));
    assert_eq!(check(&v, &cn_only, &[], "panel.example.test"), Ok(()));
    let with_san = leaf(&root, params("panel.example.test", &["other.example.test"]));
    assert_eq!(check(&v, &with_san, &[], "panel.example.test"), Err(Failure::new(Code::Name)));
    let ip_cn = leaf(&root, params("203.0.113.10", &[]));
    assert_eq!(check(&v, &ip_cn, &[], "203.0.113.10"), Err(Failure::new(Code::Name)));
}

fn self_signed(p: CertificateParams) -> Made {
    let key = KeyPair::generate().unwrap();
    let der = p.self_signed(&key).unwrap().der().clone();
    Made { der, key, params: p }
}

fn extension(oid: &[u64], content: Vec<u8>, critical: bool) -> CustomExtension {
    let mut extension = CustomExtension::from_oid_content(oid, content);
    extension.set_criticality(critical);
    extension
}

#[test]
fn row_3_key_usage_must_allow_a_tls_server_on_either_path() {
    // OpenSSL's SSL-server rule at the leaf: when keyUsage is present it has digitalSignature,
    // keyEncipherment or keyAgreement.
    for (usages, expected) in [
        (vec![KeyUsagePurpose::KeyCertSign], untrusted("purpose")),
        (vec![KeyUsagePurpose::KeyCertSign, KeyUsagePurpose::CrlSign], untrusted("purpose")),
        (vec![KeyUsagePurpose::DigitalSignature], Ok(())),
        (vec![KeyUsagePurpose::KeyEncipherment], Ok(())),
        (vec![KeyUsagePurpose::KeyAgreement, KeyUsagePurpose::KeyCertSign], Ok(())),
    ] {
        let mut p = params("203.0.113.10", &["203.0.113.10"]);
        p.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
        p.key_usages = usages.clone();
        let anchor = self_signed(p);
        assert_eq!(check(&verifier(&[&anchor.der], None), &anchor, &[], "203.0.113.10"), expected, "{usages:?}");

        let root = ca("root");
        let mut p = params("panel.example.test", &["panel.example.test"]);
        p.key_usages = usages.clone();
        let server = leaf(&root, p);
        assert_eq!(check(&verifier(&[&root.der], None), &server, &[], "panel.example.test"), expected, "{usages:?}");
    }
}

#[test]
fn row_3_ns_cert_type_must_name_an_ssl_server() {
    const NS_CERT_TYPE: &[u64] = &[2, 16, 840, 1, 113_730, 1, 1];
    // BIT STRING: SSL client only (0x80), then SSL server (0x40).
    for (bits, expected) in [(vec![0x03, 0x02, 0x07, 0x80], untrusted("purpose")), (vec![0x03, 0x02, 0x06, 0x40], Ok(()))] {
        let mut p = params("203.0.113.10", &["203.0.113.10"]);
        p.custom_extensions = vec![extension(NS_CERT_TYPE, bits, false)];
        let anchor = self_signed(p);
        assert_eq!(check(&verifier(&[&anchor.der], None), &anchor, &[], "203.0.113.10"), expected);
    }
}

#[test]
fn row_3_a_critical_extension_openssl_does_not_handle_is_untrusted() {
    let unknown = || extension(&[1, 3, 6, 1, 4, 1, 99_999, 1], vec![0x05, 0x00], true);
    let mut p = params("203.0.113.10", &["203.0.113.10"]);
    p.custom_extensions = vec![unknown()];
    let anchor = self_signed(p);
    assert_eq!(check(&verifier(&[&anchor.der], None), &anchor, &[], "203.0.113.10"), untrusted("critical_extension"));

    let root = ca("root");
    let mut p = params("panel.example.test", &["panel.example.test"]);
    p.custom_extensions = vec![unknown()];
    let server = leaf(&root, p);
    assert_eq!(check(&verifier(&[&root.der], None), &server, &[], "panel.example.test"), untrusted("critical_extension"));

    // The same extension not marked critical is ignored.
    let mut p = params("203.0.113.10", &["203.0.113.10"]);
    p.custom_extensions = vec![extension(&[1, 3, 6, 1, 4, 1, 99_999, 1], vec![0x05, 0x00], false)];
    let anchor = self_signed(p);
    assert_eq!(check(&verifier(&[&anchor.der], None), &anchor, &[], "203.0.113.10"), Ok(()));
}

#[test]
fn row_5_any_common_name_counts() {
    // Node's checkServerIdentity tries every CN, not only the last.
    let root = ca("root");
    let v = verifier(&[&root.der], None);
    let mut p = params("first.example.test", &[]);
    p.distinguished_name.push(DnType::CustomDnType(vec![2, 5, 4, 3]), "panel.example.test");
    let two_cns = leaf(&root, p);
    assert_eq!(check(&v, &two_cns, &[], "first.example.test"), Ok(()));
    assert_eq!(check(&v, &two_cns, &[], "panel.example.test"), Ok(()));
    assert_eq!(check(&v, &two_cns, &[], "other.example.test"), Err(Failure::new(Code::Name)));
}

fn signed(scheme: SignatureScheme, signature: Vec<u8>) -> DigitallySignedStruct {
    let mut bytes = u16::from(scheme).to_be_bytes().to_vec();
    bytes.extend((signature.len() as u16).to_be_bytes());
    bytes.extend(signature);
    DigitallySignedStruct::read_bytes(&bytes).unwrap()
}

#[test]
fn row_6_a_handshake_signature_that_fails_is_tls() {
    let root = ca("root");
    let server = leaf(&root, params("panel.example.test", &["panel.example.test"]));
    let message = b"the transcript the server signs";
    let signature = server.key.sign(message).unwrap();
    // rcgen's default key: ECDSA P-384.
    let scheme = SignatureScheme::ECDSA_NISTP384_SHA384;

    let v = verifier(&[&root.der], None);
    assert!(v.verify_tls13_signature(message, &server.der, &signed(scheme, signature.clone())).is_ok());
    assert!(v.verify_tls12_signature(message, &server.der, &signed(scheme, signature.clone())).is_ok());
    assert_eq!(v.failure(), None);

    // Another message, another key, a damaged signature.
    let other = ca("other");
    for (message, certificate, signature) in [
        (&b"another transcript"[..], &server.der, signature.clone()),
        (&message[..], &other.der, signature.clone()),
        (&message[..], &server.der, signature.iter().map(|b| b ^ 1).collect()),
    ] {
        for tls13 in [true, false] {
            let v = verifier(&[&root.der], None);
            let dss = signed(scheme, signature.clone());
            let result = if tls13 {
                v.verify_tls13_signature(message, certificate, &dss).map(|_| ())
            } else {
                v.verify_tls12_signature(message, certificate, &dss).map(|_| ())
            };
            assert!(result.is_err());
            assert_eq!(v.failure(), Some(Failure::because(Code::Tls, "handshake_signature")));
        }
    }
}

/// A CA, an intermediate and a leaf, each key of `alg`: a chain verifies for every signature
/// algorithm a panel's chain carries. The P-256, P-384 and RSA code in ring differs by CPU (on
/// x86_64 it takes ADX/BMI2 paths where the CPU has them), and CI runs this on each runner in the
/// release profile too.
fn chain_of(keys: [KeyPair; 3]) {
    let [root_key, mid_key, leaf_key] = keys;
    let mut root_params = params("root", &[]);
    root_params.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
    let root = Made { der: root_params.self_signed(&root_key).unwrap().der().clone(), key: root_key, params: root_params };
    let mut mid_params = params("intermediate", &[]);
    mid_params.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
    let mid = Made {
        der: mid_params.signed_by(&mid_key, &Issuer::from_params(&root.params, &root.key)).unwrap().der().clone(),
        key: mid_key,
        params: mid_params,
    };
    let leaf_params = params("panel.example.test", &["panel.example.test"]);
    let server = Made {
        der: leaf_params.signed_by(&leaf_key, &Issuer::from_params(&mid.params, &mid.key)).unwrap().der().clone(),
        key: leaf_key,
        params: leaf_params,
    };
    let v = verifier(&[&root.der], None);
    assert_eq!(check(&v, &server, &[&mid], "panel.example.test"), Ok(()));
    // Under another root of the same name the intermediate's signature is checked and fails, so
    // the pass above is the signatures'. A broken verification gives `bad_signature`, never
    // `unknown_issuer`: webpki reports the signature once an issuer's name matches.
    assert_eq!(check(&verifier(&[&ca("root").der], None), &server, &[&mid], "panel.example.test"), untrusted("bad_signature"));
}

fn generated(alg: &'static rcgen::SignatureAlgorithm) -> [KeyPair; 3] {
    std::array::from_fn(|_| KeyPair::generate_for(alg).unwrap())
}

/// RSA keys from `openssl genpkey` (`LAMASTE_TLS_TEST_OPENSSL`, else the one on PATH): ring signs
/// RSA but cannot generate it, and no key is committed.
fn rsa(alg: &'static rcgen::SignatureAlgorithm) -> [KeyPair; 3] {
    let openssl = std::env::var("LAMASTE_TLS_TEST_OPENSSL").unwrap_or_else(|_| "openssl".into());
    std::array::from_fn(|_| {
        let out = std::process::Command::new(&openssl)
            .args(["genpkey", "-algorithm", "RSA", "-pkeyopt", "rsa_keygen_bits:2048"])
            .output()
            .expect("openssl genpkey");
        assert!(out.status.success(), "openssl genpkey failed");
        KeyPair::from_pem_and_sign_algo(std::str::from_utf8(&out.stdout).unwrap(), alg).unwrap()
    })
}

#[test]
fn a_chain_verifies_for_each_signature_algorithm() {
    chain_of(generated(&rcgen::PKCS_ECDSA_P256_SHA256));
    chain_of(generated(&rcgen::PKCS_ECDSA_P384_SHA384));
    chain_of(generated(&rcgen::PKCS_ED25519));
    for alg in [&rcgen::PKCS_RSA_SHA256, &rcgen::PKCS_RSA_SHA384, &rcgen::PKCS_RSA_SHA512] {
        chain_of(rsa(alg));
    }
}

/// What `openssl` makes (`LAMASTE_TLS_TEST_OPENSSL`, else the one on PATH), in a fresh directory.
fn openssl(dir: &std::path::Path, args: &[&str]) {
    let openssl = std::env::var("LAMASTE_TLS_TEST_OPENSSL").unwrap_or_else(|_| "openssl".into());
    let out = std::process::Command::new(openssl).args(args).current_dir(dir).output().expect("openssl");
    assert!(out.status.success(), "openssl {args:?}: {}", String::from_utf8_lossy(&out.stderr));
}

/// An EC P-256 key, its curve written by name or as explicit parameters (as LibreSSL writes it
/// from `-newkey ec`; RFC 5480 forbids the form in certificates).
fn ec_key(dir: &std::path::Path, name: &str, explicit: bool) {
    let encoding = if explicit { "ec_param_enc:explicit" } else { "ec_param_enc:named_curve" };
    openssl(dir, &["genpkey", "-algorithm", "EC", "-pkeyopt", "ec_paramgen_curve:P-256", "-pkeyopt", encoding, "-out", &format!("{name}.key")]);
}

fn der(dir: &std::path::Path, name: &str) -> CertificateDer<'static> {
    openssl(dir, &["x509", "-in", &format!("{name}.pem"), "-outform", "DER", "-out", &format!("{name}.der")]);
    CertificateDer::from(std::fs::read(dir.join(format!("{name}.der"))).unwrap())
}

/// A root and a server certificate issued by it, each key named or explicit as asked.
fn explicit_chain(root_explicit: bool, leaf_explicit: bool) -> (CertificateDer<'static>, CertificateDer<'static>) {
    let dir = std::env::temp_dir().join(format!("lamaste-tls-explicit-{}-{root_explicit}-{leaf_explicit}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    ec_key(&dir, "root", root_explicit);
    openssl(&dir, &["req", "-x509", "-key", "root.key", "-subj", "/CN=root", "-days", "3650", "-sha256",
        "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign", "-out", "root.pem"]);
    ec_key(&dir, "leaf", leaf_explicit);
    openssl(&dir, &["req", "-new", "-key", "leaf.key", "-subj", "/CN=panel.example.test", "-out", "leaf.csr"]);
    std::fs::write(dir.join("leaf.ext"), "basicConstraints=critical,CA:FALSE\nsubjectAltName=DNS:panel.example.test\n").unwrap();
    openssl(&dir, &["x509", "-req", "-in", "leaf.csr", "-CA", "root.pem", "-CAkey", "root.key", "-set_serial", "2",
        "-days", "3650", "-sha256", "-extfile", "leaf.ext", "-out", "leaf.pem"]);
    let chain = (der(&dir, "root"), der(&dir, "leaf"));
    std::fs::remove_dir_all(&dir).unwrap();
    chain
}

/// An anchor with explicit curve parameters cannot verify the signature it made (webpki reads
/// named curves only), so a chain to it is `untrusted` / `bad_signature`. A server certificate
/// with explicit parameters under a named root passes the chain: its key is first read for the
/// handshake signature, which fails (row 6, before the client certificate is sent;
/// `test/explicit-curve.test.js` runs that end to end). Node's client refuses all three.
#[test]
fn row_3_an_anchor_with_explicit_curve_parameters_is_untrusted() {
    let check_chain = |root: &CertificateDer<'_>, leaf: &CertificateDer<'_>| {
        verifier(&[root], None).check(leaf, &[], &name("panel.example.test"), now())
    };
    let (root, leaf) = explicit_chain(false, false);
    assert_eq!(check_chain(&root, &leaf), Ok(()), "the control, named curves");
    for leaf_explicit in [true, false] {
        let (root, leaf) = explicit_chain(true, leaf_explicit);
        assert_eq!(check_chain(&root, &leaf), untrusted("bad_signature"), "server explicit {leaf_explicit}");
    }
}

/// DER: `tag`, its length, `content`.
fn tlv(tag: u8, content: &[u8]) -> Vec<u8> {
    let mut out = vec![tag];
    match content.len() {
        n @ 0..=0x7f => out.push(n as u8),
        n @ 0x80..=0xff => out.extend([0x81, n as u8]),
        n => out.extend([0x82, (n >> 8) as u8, n as u8]),
    }
    out.extend_from_slice(content);
    out
}

/// A name with one commonName, as a UTF8String.
fn cn_name(cn: &str) -> Vec<u8> {
    let attribute = [tlv(0x06, &[0x55, 0x04, 0x03]), tlv(0x0c, cn.as_bytes())].concat();
    tlv(0x30, &tlv(0x31, &tlv(0x30, &attribute)))
}

/// A certificate written by hand, since no tool writes X.509 v1 everywhere (OpenSSL 3.0 has no
/// `-x509v1`, and 3.x adds its configuration's extensions to a self-signed one, which makes it
/// v3). `extensions` (the content of the Extensions SEQUENCE) makes it v3, `None` v1: no version
/// field, no extensions. ECDSA P-256 with SHA-256 (both keys P-256), valid from 2020 to 2049.
fn hand_written(subject: &str, key: &KeyPair, issuer: &str, issuer_key: &KeyPair, serial: u8, extensions: Option<&[u8]>) -> CertificateDer<'static> {
    let algorithm = tlv(0x30, &tlv(0x06, &[0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02]));
    let validity = tlv(0x30, &[tlv(0x17, b"200101000000Z"), tlv(0x17, b"491231235959Z")].concat());
    let mut tbs = Vec::new();
    if extensions.is_some() {
        tbs.extend(tlv(0xa0, &tlv(0x02, &[0x02])));
    }
    tbs.extend(tlv(0x02, &[serial]));
    tbs.extend(&algorithm);
    tbs.extend(cn_name(issuer));
    tbs.extend(validity);
    tbs.extend(cn_name(subject));
    // id-ecPublicKey, prime256v1, the uncompressed point.
    let curve = [tlv(0x06, &[0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01]), tlv(0x06, &[0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07])].concat();
    tbs.extend(tlv(0x30, &[tlv(0x30, &curve), tlv(0x03, &[&[0u8][..], key.der_bytes()].concat())].concat()));
    if let Some(extensions) = extensions {
        tbs.extend(tlv(0xa3, &tlv(0x30, extensions)));
    }
    let tbs = tlv(0x30, &tbs);
    let signature = issuer_key.sign(&tbs).unwrap();
    let signature = tlv(0x03, &[&[0u8][..], &signature].concat());
    CertificateDer::from(tlv(0x30, &[tbs, algorithm, signature].concat()))
}

/// Node accepts an X.509 v1 server certificate; webpki reads v3 only. Refusing it is an accepted
/// narrowing, `tls` / `x509_v1` on both paths. A v1 root that issues a v3 server certificate is
/// no narrowing: it passes.
#[test]
fn row_1_an_x509_v1_server_certificate_is_refused_as_such() {
    let p256 = || KeyPair::generate_for(&rcgen::PKCS_ECDSA_P256_SHA256).unwrap();
    let (root_key, leaf_key) = (p256(), p256());
    let host = "panel.example.test";
    let self1 = hand_written(host, &leaf_key, host, &leaf_key, 1, None);
    let root1 = hand_written("root", &root_key, "root", &root_key, 1, None);
    let leaf1 = hand_written(host, &leaf_key, "root", &root_key, 2, None);
    // basicConstraints (critical, empty: not a CA) and subjectAltName dNSName.
    let san = tlv(0x30, &tlv(0x82, host.as_bytes()));
    let v3_extensions = [
        tlv(0x30, &[tlv(0x06, &[0x55, 0x1d, 0x13]), tlv(0x01, &[0xff]), tlv(0x04, &tlv(0x30, &[]))].concat()),
        tlv(0x30, &[tlv(0x06, &[0x55, 0x1d, 0x11]), tlv(0x04, &san)].concat()),
    ]
    .concat();
    let leaf3 = hand_written(host, &leaf_key, "root", &root_key, 3, Some(&v3_extensions));
    let x509_v1 = Err(Failure::because(Code::Tls, "x509_v1"));
    let server = name(host);
    // The anchor itself, byte for byte (the exact-match path).
    assert_eq!(verifier(&[&self1], None).check(&self1, &[], &server, now()), x509_v1);
    // A v1 leaf under a v1 root (the chain path).
    assert_eq!(verifier(&[&root1], None).check(&leaf1, &[], &server, now()), x509_v1);
    // A v3 leaf under the same v1 root.
    assert_eq!(verifier(&[&root1], None).check(&leaf3, &[], &server, now()), Ok(()));
}

/// A root carrying basicConstraints twice, as OpenSSL 1.1.1's `req -x509 … -addext
/// basicConstraints=…` writes one (its configuration already adds the extension): RFC 5280 allows
/// one instance of an extension. The helper refuses a chain to it, as Node 20 and Node 22 do
/// (`UNABLE_TO_VERIFY_LEAF_SIGNATURE`, seen on the macOS Intel runner's OpenSSL 1.1.1w).
#[test]
fn row_3_a_root_with_a_duplicated_extension_is_untrusted() {
    let key = KeyPair::generate().unwrap();
    let mut root_params = params("root", &[]);
    root_params.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
    // basicConstraints, critical, cA TRUE: a second instance beside rcgen's own.
    root_params.custom_extensions.push(extension(&[2, 5, 29, 19], vec![0x30, 0x03, 0x01, 0x01, 0xff], true));
    let root = Made { der: root_params.self_signed(&key).unwrap().der().clone(), key, params: root_params };
    let server = leaf(&root, params("panel.example.test", &["panel.example.test"]));
    let refused = check(&verifier(&[&root.der], None), &server, &[], "panel.example.test");
    assert_eq!(refused, untrusted("unknown_issuer"));
}
