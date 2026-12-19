//! A small, bounded reader for ASN.1 BER and DER.
//!
//! It reads what this crate needs and nothing more: tag-length-value elements with low tag
//! numbers, definite lengths, and (for PKCS#12, which OpenSSL reads as BER) indefinite lengths and
//! constructed string types. Every length is checked against the input before it is used, nesting
//! is limited, and nothing is copied except the contents of a constructed string.

use std::borrow::Cow;

/// Deepest nesting the reader follows.
const MAX_DEPTH: usize = 32;

/// Universal tags.
pub const TAG_BOOLEAN: u8 = 0x01;
pub const TAG_INTEGER: u8 = 0x02;
pub const TAG_BIT_STRING: u8 = 0x03;
pub const TAG_OCTET_STRING: u8 = 0x04;
pub const TAG_NULL: u8 = 0x05;
pub const TAG_OID: u8 = 0x06;
pub const TAG_UTF8_STRING: u8 = 0x0c;
pub const TAG_SEQUENCE: u8 = 0x30;
pub const TAG_SET: u8 = 0x31;
pub const TAG_PRINTABLE_STRING: u8 = 0x13;
pub const TAG_T61_STRING: u8 = 0x14;
pub const TAG_IA5_STRING: u8 = 0x16;
pub const TAG_UTC_TIME: u8 = 0x17;
pub const TAG_GENERALIZED_TIME: u8 = 0x18;
pub const TAG_BMP_STRING: u8 = 0x1e;

/// Bit set in a tag byte when the element is constructed.
pub const CONSTRUCTED: u8 = 0x20;

/// Context-specific tag `[n]`, primitive.
pub const fn context(n: u8) -> u8 {
    0x80 | n
}

/// Context-specific tag `[n]`, constructed.
pub const fn context_constructed(n: u8) -> u8 {
    0xa0 | n
}

/// Why input could not be read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Malformed;

/// One element: its tag byte, its contents and the whole encoding.
#[derive(Debug, Clone, Copy)]
pub struct Element<'a> {
    pub tag: u8,
    /// The contents, without the end-of-contents octets of an indefinite length.
    pub body: &'a [u8],
    /// The whole element, header included.
    pub raw: &'a [u8],
    depth: usize,
}

impl<'a> Element<'a> {
    pub fn is_constructed(&self) -> bool {
        self.tag & CONSTRUCTED != 0
    }

    /// The elements inside a constructed element.
    pub fn children(&self) -> Reader<'a> {
        Reader {
            input: if self.is_constructed() { self.body } else { &[] },
            depth: self.depth + 1,
        }
    }

    /// Requires this element to carry `tag`.
    pub fn expect(self, tag: u8) -> Result<Self, Malformed> {
        if self.tag == tag { Ok(self) } else { Err(Malformed) }
    }

    /// The bytes of a string type whose primitive tag is `primitive`, joining the segments of a
    /// constructed encoding (BER), whose segments must carry the universal tag `segment`.
    pub fn string_bytes(&self, primitive: u8, segment: u8) -> Result<Cow<'a, [u8]>, Malformed> {
        if self.tag == primitive {
            return Ok(Cow::Borrowed(self.body));
        }
        if self.tag != primitive | CONSTRUCTED {
            return Err(Malformed);
        }
        let mut out = Vec::new();
        collect_segments(*self, segment, &mut out)?;
        Ok(Cow::Owned(out))
    }

    /// The bytes of an OCTET STRING, primitive or constructed.
    pub fn octets(&self) -> Result<Cow<'a, [u8]>, Malformed> {
        self.string_bytes(TAG_OCTET_STRING, TAG_OCTET_STRING)
    }

    /// A non-negative INTEGER that fits in a `u64`.
    pub fn uint(&self) -> Result<u64, Malformed> {
        if self.tag != TAG_INTEGER || self.body.is_empty() || self.body[0] & 0x80 != 0 {
            return Err(Malformed);
        }
        let mut digits = self.body;
        while digits.len() > 1 && digits[0] == 0 {
            digits = &digits[1..];
        }
        if digits.len() > 8 {
            return Err(Malformed);
        }
        Ok(digits.iter().fold(0u64, |acc, b| (acc << 8) | u64::from(*b)))
    }

    /// An OBJECT IDENTIFIER in dotted form.
    pub fn oid(&self) -> Result<String, Malformed> {
        if self.tag != TAG_OID {
            return Err(Malformed);
        }
        oid_to_string(self.body)
    }
}

fn collect_segments(element: Element<'_>, segment: u8, out: &mut Vec<u8>) -> Result<(), Malformed> {
    let mut children = element.children();
    while let Some(child) = children.next_element()? {
        if child.tag == segment {
            out.extend_from_slice(child.body);
        } else if child.tag == segment | CONSTRUCTED {
            collect_segments(child, segment, out)?;
        } else {
            return Err(Malformed);
        }
    }
    Ok(())
}

/// Reads elements one after another.
#[derive(Debug, Clone)]
pub struct Reader<'a> {
    input: &'a [u8],
    depth: usize,
}

impl<'a> Reader<'a> {
    pub fn new(input: &'a [u8]) -> Self {
        Self { input, depth: 0 }
    }

    pub fn is_empty(&self) -> bool {
        self.input.is_empty()
    }

    /// The next element, or `None` at the end.
    pub fn next_element(&mut self) -> Result<Option<Element<'a>>, Malformed> {
        if self.input.is_empty() {
            return Ok(None);
        }
        let (element, rest) = read_element(self.input, self.depth)?;
        self.input = rest;
        Ok(Some(element))
    }

    /// The next element, which must exist.
    pub fn element(&mut self) -> Result<Element<'a>, Malformed> {
        self.next_element()?.ok_or(Malformed)
    }

    /// The next element if it carries `tag`, else `None` (the reader does not move).
    pub fn optional(&mut self, tag: u8) -> Result<Option<Element<'a>>, Malformed> {
        match self.input.first() {
            Some(t) if *t == tag => self.element().map(Some),
            _ => Ok(None),
        }
    }

    /// Requires that nothing is left.
    pub fn finish(&self) -> Result<(), Malformed> {
        if self.input.is_empty() { Ok(()) } else { Err(Malformed) }
    }
}

/// Reads one whole element that must make up all of `input`.
pub fn parse_one(input: &[u8]) -> Result<Element<'_>, Malformed> {
    let (element, rest) = read_element(input, 0)?;
    if !rest.is_empty() {
        return Err(Malformed);
    }
    Ok(element)
}

fn read_element(input: &[u8], depth: usize) -> Result<(Element<'_>, &[u8]), Malformed> {
    if depth > MAX_DEPTH {
        return Err(Malformed);
    }
    let tag = *input.first().ok_or(Malformed)?;
    if tag & 0x1f == 0x1f || tag == 0 {
        // High tag numbers are never used here; a zero tag is end-of-contents.
        return Err(Malformed);
    }
    let first = *input.get(1).ok_or(Malformed)?;
    let mut offset = 2usize;
    if first == 0x80 {
        if tag & CONSTRUCTED == 0 {
            return Err(Malformed);
        }
        // Indefinite length: the contents are elements up to the end-of-contents octets.
        let mut reader = Reader { input: &input[offset..], depth: depth + 1 };
        loop {
            if reader.input.len() >= 2 && reader.input[0] == 0 && reader.input[1] == 0 {
                let body_len = input.len() - offset - reader.input.len();
                let body = &input[offset..offset + body_len];
                let end = offset + body_len + 2;
                return Ok((Element { tag, body, raw: &input[..end], depth }, &input[end..]));
            }
            reader.element()?;
        }
    }
    let length = if first & 0x80 == 0 {
        usize::from(first)
    } else {
        let count = usize::from(first & 0x7f);
        if count == 0 || count > 4 {
            return Err(Malformed);
        }
        let bytes = input.get(offset..offset + count).ok_or(Malformed)?;
        offset += count;
        bytes.iter().fold(0usize, |acc, b| (acc << 8) | usize::from(*b))
    };
    let end = offset.checked_add(length).ok_or(Malformed)?;
    let body = input.get(offset..end).ok_or(Malformed)?;
    Ok((Element { tag, body, raw: &input[..end], depth }, &input[end..]))
}

/// Dotted form of an OID's contents.
pub fn oid_to_string(body: &[u8]) -> Result<String, Malformed> {
    if body.is_empty() || body.len() > 64 || body[body.len() - 1] & 0x80 != 0 {
        return Err(Malformed);
    }
    let mut arcs: Vec<u64> = Vec::new();
    let mut value: u64 = 0;
    let mut started = false;
    for byte in body {
        if !started && *byte == 0x80 {
            return Err(Malformed);
        }
        started = byte & 0x80 != 0;
        value = value.checked_mul(128).ok_or(Malformed)? | u64::from(byte & 0x7f);
        if byte & 0x80 == 0 {
            arcs.push(value);
            value = 0;
        }
    }
    let first = arcs[0];
    let (a, b) = if first < 40 { (0, first) } else if first < 80 { (1, first - 40) } else { (2, first - 80) };
    let mut out = format!("{a}.{b}");
    for arc in &arcs[1..] {
        out.push('.');
        out.push_str(&arc.to_string());
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_definite_and_indefinite_lengths() {
        // SEQUENCE { INTEGER 3, OCTET STRING (constructed, indefinite) { "ab", "c" } }
        let der = [0x30, 0x80, 0x02, 0x01, 0x03, 0x24, 0x80, 0x04, 0x02, b'a', b'b', 0x04, 0x01, b'c', 0, 0, 0, 0];
        let top = parse_one(&der).unwrap();
        let mut children = top.children();
        assert_eq!(children.element().unwrap().uint().unwrap(), 3);
        assert_eq!(&*children.element().unwrap().octets().unwrap(), b"abc");
        children.finish().unwrap();
    }

    #[test]
    fn refuses_lengths_past_the_input() {
        assert!(parse_one(&[0x04, 0x05, 1, 2]).is_err());
        assert!(parse_one(&[0x04, 0x84, 0xff, 0xff, 0xff, 0xff]).is_err());
        assert!(parse_one(&[0x30, 0x80, 0x02, 0x01, 0x03]).is_err());
        assert!(parse_one(&[0x04, 0x80, 0, 0]).is_err());
    }

    #[test]
    fn limits_nesting() {
        let mut deep = Vec::new();
        for _ in 0..40 {
            deep.extend_from_slice(&[0x30, 0x80]);
        }
        for _ in 0..40 {
            deep.extend_from_slice(&[0, 0]);
        }
        assert!(parse_one(&deep).is_err());
    }

    #[test]
    fn decodes_oids() {
        assert_eq!(oid_to_string(&[0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x0c, 0x0a, 0x01, 0x03]).unwrap(), "1.2.840.113549.1.12.10.1.3");
        assert_eq!(oid_to_string(&[0x55, 0x04, 0x03]).unwrap(), "2.5.4.3");
        assert!(oid_to_string(&[0x80, 0x01]).is_err());
    }
}
