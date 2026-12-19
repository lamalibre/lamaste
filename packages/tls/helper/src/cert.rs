//! The fields of an X.509 certificate the verifier reads itself. Signatures, chains and names in
//! subjectAltName are webpki's; this reads what webpki does not expose.

use crate::asn1::{self, Element, Malformed, Reader};

const OID_EKU: &str = "2.5.29.37";
const OID_SAN: &str = "2.5.29.17";
const OID_CN: &str = "2.5.4.3";
const OID_SERVER_AUTH: &str = "1.3.6.1.5.5.7.3.1";

/// What the verifier needs from one certificate.
#[derive(Debug)]
pub struct CertInfo<'a> {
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
}

impl CertInfo<'_> {
    /// Issued by itself: issuer and subject are the same name.
    pub fn is_self_issued(&self) -> bool {
        self.issuer == self.subject
    }

    /// When the extension is present, it names serverAuth (OpenSSL's rule for an SSL server).
    pub fn permits_server_auth(&self) -> bool {
        match &self.eku {
            None => true,
            Some(usages) => usages.iter().any(|u| u == OID_SERVER_AUTH),
        }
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
    fields.optional(asn1::context_constructed(0))?;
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
    if let Some(wrapper) = fields.optional(asn1::context_constructed(3))? {
        let mut outer = wrapper.children();
        let list = outer.element()?.expect(asn1::TAG_SEQUENCE)?;
        outer.finish()?;
        let mut extensions = list.children();
        while let Some(extension) = extensions.next_element()? {
            let mut parts = extension.expect(asn1::TAG_SEQUENCE)?.children();
            let oid = parts.element()?.oid()?;
            parts.optional(asn1::TAG_BOOLEAN)?;
            let value = parts.element()?.expect(asn1::TAG_OCTET_STRING)?;
            parts.finish()?;
            match oid.as_str() {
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
        issuer: issuer.raw,
        subject: subject.raw,
        not_before,
        not_after,
        spki: spki.raw,
        eku,
        has_dns_san,
    })
}

/// The last commonName in a subject, as OpenSSL takes it for a host-name fallback.
pub fn common_name(subject: &[u8]) -> Option<String> {
    let name = asn1::parse_one(subject).ok()?;
    let mut found = None;
    let mut rdns = name.children();
    while let Ok(Some(rdn)) = rdns.next_element() {
        let mut attributes = rdn.children();
        while let Ok(Some(attribute)) = attributes.next_element() {
            let mut parts = attribute.children();
            let (Ok(oid), Ok(value)) = (parts.element(), parts.element()) else { continue };
            if oid.oid().ok().as_deref() != Some(OID_CN) {
                continue;
            }
            found = directory_string(value);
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

/// Iterates over PEM blocks with one of `labels`, yielding the decoded contents.
pub fn pem_blocks<'a>(text: &'a [u8], labels: &'a [&'a str]) -> impl Iterator<Item = Result<(String, Vec<u8>), Malformed>> + 'a {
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
            let compact: Vec<u8> = body.iter().copied().filter(|b| !b.is_ascii_whitespace()).collect();
            use base64::Engine;
            return Some(
                base64::engine::general_purpose::STANDARD
                    .decode(&compact)
                    .map(|bytes| (label, bytes))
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
