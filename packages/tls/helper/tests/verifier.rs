//! The verifier's table of checks, row by row, and the order between them.

use lamaste_tls::frame::TrustSource;
use lamaste_tls::status::{Code, Failure};
use lamaste_tls::trust;
use lamaste_tls::verify::Verifier;
use rcgen::{
    PublicKeyData, BasicConstraints, CertificateParams, DistinguishedName, DnType, ExtendedKeyUsagePurpose, IsCa, Issuer, KeyPair,
    SanType, date_time_ymd,
};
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
