//! The fields of an X.509 certificate the verifier reads itself. Signatures, chains and names in
//! subjectAltName are webpki's; this reads what webpki does not expose.

use crate::asn1::{self, Element, Malformed, Reader};
use zeroize::Zeroizing;

const OID_EKU: &str = "2.5.29.37";
const OID_SAN: &str = "2.5.29.17";
const OID_CN: &str = "2.5.4.3";
const OID_SERVER_AUTH: &str = "1.3.6.1.5.5.7.3.1";
const OID_KEY_USAGE: &str = "2.5.29.15";
const OID_NS_CERT_TYPE: &str = "2.16.840.1.113730.1.1";

/// keyUsage bits (first octet) an SSL server's certificate needs one of when the extension is
/// present: digitalSignature, keyEncipherment, keyAgreement (OpenSSL's `KU_TLS`).
const KU_TLS: u8 = 0x80 | 0x20 | 0x08;
/// The nsCertType bit for an SSL server.
const NS_SSL_SERVER: u8 = 0x40;

/// The extensions OpenSSL handles, and so accepts marked critical (`X509_supported_extension`,
/// the same list in 3.0 and in master): any other critical extension fails verification.
const OPENSSL_SUPPORTED_EXTENSIONS: &[&str] = &[
    OID_NS_CERT_TYPE,
    OID_KEY_USAGE,
    OID_SAN,
    "2.5.29.19",          // basicConstraints
    "2.5.29.32",          // certificatePolicies
    "2.5.29.31",          // cRLDistributionPoints
    OID_EKU,
    "1.3.6.1.5.5.7.1.7",  // sbgp-ipAddrBlock
    "1.3.6.1.5.5.7.1.8",  // sbgp-autonomousSysNum
    "1.3.6.1.5.5.7.48.1.5", // id-pkix-ocsp-nocheck
    "2.5.29.36",          // policyConstraints
    "1.3.6.1.5.5.7.1.14", // proxyCertInfo
    "2.5.29.30",          // nameConstraints
    "2.5.29.33",          // policyMappings
    "2.5.29.54",          // inhibitAnyPolicy
];

/// What the verifier needs from one certificate.
#[derive(Debug)]
pub struct CertInfo<'a> {
    /// The version field's value: 0 for X.509 v1 (the field absent, or written as 0), 2 for v3.
    pub version: u64,
    pub issuer: &'a [u8],
    pub subject: &'a [u8],
    /// Seconds since the Unix epoch.
    pub not_before: i64,
    pub not_after: i64,
    /// The whole SubjectPublicKeyInfo, as the pin hashes it.
    pub spki: &'a [u8],
    /// The extended key usages, when the extension is present.
    pub eku: Option<Vec<String>>,
    /// Whether subjectAltName carries a dNSName.
    pub has_dns_san: bool,
    /// The first octet of keyUsage, when the extension is present.
    pub key_usage: Option<u8>,
    /// The first octet of nsCertType, when the extension is present.
    pub ns_cert_type: Option<u8>,
    /// Whether an extension OpenSSL does not handle is marked critical.
    pub unhandled_critical: bool,
}

impl CertInfo<'_> {
    /// Issued by itself: issuer and subject are the same name.
    pub fn is_self_issued(&self) -> bool {
        self.issuer == self.subject
    }

    /// OpenSSL's purpose check for an SSL server's own certificate (`check_purpose_ssl_server`
    /// at the leaf), each rule only when its extension is present: extKeyUsage names serverAuth
    /// (OpenSSL also takes the old SGC usages; not accepted here), nsCertType has the SSL server
    /// bit, keyUsage has digitalSignature, keyEncipherment or keyAgreement.
    pub fn permits_server_auth(&self) -> bool {
        let eku = match &self.eku {
            None => true,
            Some(usages) => usages.iter().any(|u| u == OID_SERVER_AUTH),
        };
        eku && self.ns_cert_type.is_none_or(|bits| bits & NS_SSL_SERVER != 0)
            && self.key_usage.is_none_or(|bits| bits & KU_TLS != 0)
    }
}

pub fn parse(der: &[u8]) -> Result<CertInfo<'_>, Malformed> {
    let cert = asn1::parse_one(der)?.expect(asn1::TAG_SEQUENCE)?;
    let mut outer = cert.children();
    let tbs = outer.element()?.expect(asn1::TAG_SEQUENCE)?;
    outer.element()?.expect(asn1::TAG_SEQUENCE)?;
    outer.element()?.expect(asn1::TAG_BIT_STRING)?;
    outer.finish()?;

    let mut fields = tbs.children();
    let version = match fields.optional(asn1::context_constructed(0))? {
        Some(wrapper) => {
            let mut inner = wrapper.children();
            let value = inner.element()?.expect(asn1::TAG_INTEGER)?.uint()?;
            inner.finish()?;
            value
        }
        None => 0,
    };
    fields.element()?.expect(asn1::TAG_INTEGER)?;
    fields.element()?.expect(asn1::TAG_SEQUENCE)?;
    let issuer = fields.element()?.expect(asn1::TAG_SEQUENCE)?;
    let validity = fields.element()?.expect(asn1::TAG_SEQUENCE)?;
    let subject = fields.element()?.expect(asn1::TAG_SEQUENCE)?;
    let spki = fields.element()?.expect(asn1::TAG_SEQUENCE)?;
    fields.optional(asn1::context(1))?;
    fields.optional(asn1::context(2))?;
    let mut eku = None;
    let mut has_dns_san = false;
    let mut key_usage = None;
    let mut ns_cert_type = None;
    let mut unhandled_critical = false;
    if let Some(wrapper) = fields.optional(asn1::context_constructed(3))? {
        let mut outer = wrapper.children();
        let list = outer.element()?.expect(asn1::TAG_SEQUENCE)?;
        outer.finish()?;
        let mut extensions = list.children();
        while let Some(extension) = extensions.next_element()? {
            let mut parts = extension.expect(asn1::TAG_SEQUENCE)?.children();
            let oid = parts.element()?.oid()?;
            let critical = parts.optional(asn1::TAG_BOOLEAN)?.is_some_and(|b| b.body.iter().any(|v| *v != 0));
            let value = parts.element()?.expect(asn1::TAG_OCTET_STRING)?;
            parts.finish()?;
            if critical && !OPENSSL_SUPPORTED_EXTENSIONS.contains(&oid.as_str()) {
                unhandled_critical = true;
            }
            match oid.as_str() {
                OID_KEY_USAGE => key_usage = Some(first_octet(value.body)?),
                OID_NS_CERT_TYPE => ns_cert_type = Some(first_octet(value.body)?),
                OID_EKU => {
                    let mut usages = Vec::new();
                    let mut items = asn1::parse_one(value.body)?.expect(asn1::TAG_SEQUENCE)?.children();
                    while let Some(item) = items.next_element()? {
                        usages.push(item.oid()?);
                    }
                    eku = Some(usages);
                }
                OID_SAN => {
                    let mut names = asn1::parse_one(value.body)?.expect(asn1::TAG_SEQUENCE)?.children();
                    while let Some(name) = names.next_element()? {
                        if name.tag == asn1::context(2) {
                            has_dns_san = true;
                        }
                    }
                }
                _ => {}
            }
        }
    }
    fields.finish()?;

    let mut times = validity.children();
    let not_before = time(times.element()?)?;
    let not_after = time(times.element()?)?;
    times.finish()?;

    Ok(CertInfo {
        version,
        issuer: issuer.raw,
        subject: subject.raw,
        not_before,
        not_after,
        spki: spki.raw,
        eku,
        has_dns_san,
        key_usage,
        ns_cert_type,
        unhandled_critical,
    })
}

/// The first octet of a BIT STRING extension value (0 when it has no bits).
fn first_octet(value: &[u8]) -> Result<u8, Malformed> {
    let bits = asn1::parse_one(value)?.expect(asn1::TAG_BIT_STRING)?;
    match bits.body {
        [] => Err(Malformed),
        [_unused] => Ok(0),
        [_unused, first, ..] => Ok(*first),
    }
}

/// Every commonName in a subject, in order (Node matches a host name against each).
pub fn common_names(subject: &[u8]) -> Vec<String> {
    let mut found = Vec::new();
    let Ok(name) = asn1::parse_one(subject) else { return found };
    let mut rdns = name.children();
    while let Ok(Some(rdn)) = rdns.next_element() {
        let mut attributes = rdn.children();
        while let Ok(Some(attribute)) = attributes.next_element() {
            let mut parts = attribute.children();
            let (Ok(oid), Ok(value)) = (parts.element(), parts.element()) else { continue };
            if oid.oid().ok().as_deref() != Some(OID_CN) {
                continue;
            }
            found.extend(directory_string(value));
        }
    }
    found
}

fn directory_string(value: Element<'_>) -> Option<String> {
    match value.tag {
        asn1::TAG_UTF8_STRING | asn1::TAG_PRINTABLE_STRING | asn1::TAG_IA5_STRING => {
            String::from_utf8(value.body.to_vec()).ok()
        }
        asn1::TAG_T61_STRING => Some(value.body.iter().map(|b| char::from(*b)).collect()),
        asn1::TAG_BMP_STRING => {
            if !value.body.len().is_multiple_of(2) {
                return None;
            }
            let units: Vec<u16> = value.body.chunks(2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect();
            String::from_utf16(&units).ok()
        }
        _ => None,
    }
}

fn time(element: Element<'_>) -> Result<i64, Malformed> {
    let text = std::str::from_utf8(element.body).map_err(|_| Malformed)?;
    let (year, rest) = match element.tag {
        asn1::TAG_UTC_TIME => {
            if text.len() != 13 {
                return Err(Malformed);
            }
            let yy = digits(&text[0..2])?;
            (if yy < 50 { 2000 + yy } else { 1900 + yy }, &text[2..])
        }
        asn1::TAG_GENERALIZED_TIME => {
            if text.len() != 15 {
                return Err(Malformed);
            }
            (digits(&text[0..4])?, &text[4..])
        }
        _ => return Err(Malformed),
    };
    if !rest.ends_with('Z') {
        return Err(Malformed);
    }
    let month = digits(&rest[0..2])?;
    let day = digits(&rest[2..4])?;
    let hour = digits(&rest[4..6])?;
    let minute = digits(&rest[6..8])?;
    let second = digits(&rest[8..10])?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) || hour > 23 || minute > 59 || second > 60 {
        return Err(Malformed);
    }
    Ok(days_from_civil(year, month, day) * 86_400 + hour * 3600 + minute * 60 + second)
}

fn digits(text: &str) -> Result<i64, Malformed> {
    if !text.bytes().all(|b| b.is_ascii_digit()) {
        return Err(Malformed);
    }
    text.parse().map_err(|_| Malformed)
}

/// Days since 1970-01-01 of a proleptic Gregorian date.
fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let y = if month <= 2 { year - 1 } else { year };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (month + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Iterates over PEM blocks with one of `labels`, yielding the decoded contents. A block may be a
/// private key: its base64 and its contents live only in buffers sized once and zeroized on drop.
pub fn pem_blocks<'a>(
    text: &'a [u8],
    labels: &'a [&'a str],
) -> impl Iterator<Item = Result<(String, Zeroizing<Vec<u8>>), Malformed>> + 'a {
    let mut rest = text;
    std::iter::from_fn(move || {
        loop {
            let begin = find(rest, b"-----BEGIN ")?;
            let after = &rest[begin + 11..];
            let Some(label_end) = find(after, b"-----") else {
                rest = &[];
                return None;
            };
            let label = String::from_utf8_lossy(&after[..label_end]).into_owned();
            let body_start = &after[label_end + 5..];
            let end_marker = format!("-----END {label}-----");
            let Some(end) = find(body_start, end_marker.as_bytes()) else {
                rest = &[];
                return Some(Err(Malformed));
            };
            let body = &body_start[..end];
            rest = &body_start[end + end_marker.len()..];
            if !labels.iter().any(|l| *l == label) {
                continue;
            }
            let mut compact = Zeroizing::new(Vec::with_capacity(body.len()));
            compact.extend(body.iter().copied().filter(|b| !b.is_ascii_whitespace()));
            let mut decoded = Zeroizing::new(Vec::with_capacity(compact.len().div_ceil(4) * 3));
            use base64::Engine;
            return Some(
                base64::engine::general_purpose::STANDARD
                    .decode_vec(&*compact, &mut decoded)
                    .map(|()| (label, decoded))
                    .map_err(|_| Malformed),
            );
        }
    })
}

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

/// The leading element of `bytes` (a TRUSTED CERTIFICATE carries trust settings after it).
pub fn leading_element(bytes: &[u8]) -> Result<&[u8], Malformed> {
    let mut reader = Reader::new(bytes);
    Ok(reader.element()?.raw)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_unix_days() {
        assert_eq!(days_from_civil(1970, 1, 1), 0);
        assert_eq!(days_from_civil(2000, 3, 1), 11_017);
        assert_eq!(days_from_civil(2049, 12, 31), 29_219);
    }
}
