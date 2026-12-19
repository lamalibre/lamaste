//! The digests and ciphers a PKCS#12 file may use, as OpenSSL's default provider accepts them:
//! the PKCS#12 key derivation (RFC 7292, Appendix B), HMAC, PBKDF2 and block-cipher decryption.

use cipher::{Block, BlockCipherDecrypt, BlockCipherEncrypt, KeyInit};
use digest::{Digest, FixedOutput, Update, block_api::BlockSizeUser};
use hmac::SimpleHmac;
use zeroize::Zeroizing;

/// A digest algorithm.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DigestAlg {
    Md5,
    Sha1,
    Sha224,
    Sha256,
    Sha384,
    Sha512,
    Sha512_224,
    Sha512_256,
    Sha3_224,
    Sha3_256,
    Sha3_384,
    Sha3_512,
    Ripemd160,
    Sm3,
    Blake2b512,
    Blake2s256,
}

macro_rules! with_digest {
    ($alg:expr, $d:ident => $body:expr) => {
        match $alg {
            DigestAlg::Md5 => { type $d = md5::Md5; $body }
            DigestAlg::Sha1 => { type $d = sha1::Sha1; $body }
            DigestAlg::Sha224 => { type $d = sha2::Sha224; $body }
            DigestAlg::Sha256 => { type $d = sha2::Sha256; $body }
            DigestAlg::Sha384 => { type $d = sha2::Sha384; $body }
            DigestAlg::Sha512 => { type $d = sha2::Sha512; $body }
            DigestAlg::Sha512_224 => { type $d = sha2::Sha512_224; $body }
            DigestAlg::Sha512_256 => { type $d = sha2::Sha512_256; $body }
            DigestAlg::Sha3_224 => { type $d = sha3::Sha3_224; $body }
            DigestAlg::Sha3_256 => { type $d = sha3::Sha3_256; $body }
            DigestAlg::Sha3_384 => { type $d = sha3::Sha3_384; $body }
            DigestAlg::Sha3_512 => { type $d = sha3::Sha3_512; $body }
            DigestAlg::Ripemd160 => { type $d = ripemd::Ripemd160; $body }
            DigestAlg::Sm3 => { type $d = sm3::Sm3; $body }
            DigestAlg::Blake2b512 => { type $d = blake2::Blake2b512; $body }
            DigestAlg::Blake2s256 => { type $d = blake2::Blake2s256; $body }
        }
    };
}

impl DigestAlg {
    /// The digest named by a DigestInfo algorithm OID (the classic PKCS#12 MAC).
    pub fn from_digest_oid(oid: &str) -> Option<Self> {
        Some(match oid {
            "1.2.840.113549.2.5" => Self::Md5,
            "1.3.14.3.2.26" => Self::Sha1,
            "2.16.840.1.101.3.4.2.1" => Self::Sha256,
            "2.16.840.1.101.3.4.2.2" => Self::Sha384,
            "2.16.840.1.101.3.4.2.3" => Self::Sha512,
            "2.16.840.1.101.3.4.2.4" => Self::Sha224,
            "2.16.840.1.101.3.4.2.5" => Self::Sha512_224,
            "2.16.840.1.101.3.4.2.6" => Self::Sha512_256,
            "2.16.840.1.101.3.4.2.7" => Self::Sha3_224,
            "2.16.840.1.101.3.4.2.8" => Self::Sha3_256,
            "2.16.840.1.101.3.4.2.9" => Self::Sha3_384,
            "2.16.840.1.101.3.4.2.10" => Self::Sha3_512,
            "1.3.36.3.2.1" => Self::Ripemd160,
            "1.2.156.10197.1.401" => Self::Sm3,
            "1.3.6.1.4.1.1722.12.2.1.16" => Self::Blake2b512,
            "1.3.6.1.4.1.1722.12.2.2.8" => Self::Blake2s256,
            _ => return None,
        })
    }

    /// The digest of an HMAC algorithm OID (a PBKDF2 PRF, or PBMAC1's message authentication).
    pub fn from_hmac_oid(oid: &str) -> Option<Self> {
        Some(match oid {
            "1.2.840.113549.2.6" => Self::Md5,
            "1.2.840.113549.2.7" => Self::Sha1,
            "1.2.840.113549.2.8" => Self::Sha224,
            "1.2.840.113549.2.9" => Self::Sha256,
            "1.2.840.113549.2.10" => Self::Sha384,
            "1.2.840.113549.2.11" => Self::Sha512,
            "1.2.840.113549.2.12" => Self::Sha512_224,
            "1.2.840.113549.2.13" => Self::Sha512_256,
            "2.16.840.1.101.3.4.2.13" => Self::Sha3_224,
            "2.16.840.1.101.3.4.2.14" => Self::Sha3_256,
            "2.16.840.1.101.3.4.2.15" => Self::Sha3_384,
            "2.16.840.1.101.3.4.2.16" => Self::Sha3_512,
            "1.2.156.10197.1.401.3.1" => Self::Sm3,
            _ => return None,
        })
    }

    pub fn output_len(self) -> usize {
        with_digest!(self, D => <D as Digest>::output_size())
    }

    /// HMAC of `data` under `key`.
    pub fn hmac(self, key: &[u8], data: &[u8]) -> Vec<u8> {
        with_digest!(self, D => hmac_with::<D>(key, data))
    }

    /// PBKDF2 with HMAC over this digest.
    pub fn pbkdf2(self, password: &[u8], salt: &[u8], iterations: u32, out: &mut [u8]) {
        with_digest!(self, D => pbkdf2::pbkdf2::<SimpleHmac<D>>(password, salt, iterations, out)
            .expect("HMAC accepts a key of any length"))
    }

    /// The PKCS#12 key derivation (RFC 7292, Appendix B.2) over this digest.
    pub fn pkcs12_kdf(self, password: &[u8], salt: &[u8], id: u8, iterations: u32, len: usize) -> Zeroizing<Vec<u8>> {
        with_digest!(self, D => pkcs12_kdf::<D>(password, salt, id, iterations, len))
    }
}

fn hmac_with<D: Digest + BlockSizeUser + Clone>(key: &[u8], data: &[u8]) -> Vec<u8> {
    let mut mac = <SimpleHmac<D> as KeyInit>::new_from_slice(key).expect("HMAC accepts a key of any length");
    Update::update(&mut mac, data);
    mac.finalize_fixed().to_vec()
}

fn pkcs12_kdf<D: Digest + BlockSizeUser>(password: &[u8], salt: &[u8], id: u8, iterations: u32, len: usize) -> Zeroizing<Vec<u8>> {
    let v = <D as BlockSizeUser>::block_size();
    let u = <D as Digest>::output_size();
    // Every buffer below holds the password or material derived from it: each is zeroizing and
    // sized once, so no reallocation leaves a copy behind.
    let filled = |source: &[u8]| if source.is_empty() { 0 } else { v * source.len().div_ceil(v) };
    let mut i_block = Zeroizing::new(Vec::with_capacity(filled(salt) + filled(password)));
    for source in [salt, password] {
        i_block.extend(source.iter().copied().cycle().take(filled(source)));
    }
    let d_block = vec![id; v];
    let mut out = Zeroizing::new(Vec::with_capacity(len + u));
    let mut a = Zeroizing::new(vec![0u8; u]);
    let mut b = Zeroizing::new(vec![0u8; v]);
    while out.len() < len {
        let mut hasher = D::new();
        Digest::update(&mut hasher, &d_block);
        Digest::update(&mut hasher, &*i_block);
        hasher.finalize_into((&mut a[..]).try_into().expect("A is one digest long"));
        for _ in 1..iterations {
            let mut hasher = D::new();
            Digest::update(&mut hasher, &*a);
            hasher.finalize_into((&mut a[..]).try_into().expect("A is one digest long"));
        }
        out.extend_from_slice(&a);
        if out.len() >= len {
            break;
        }
        // B = A repeated to v bytes; each v-byte block of I becomes (I_j + B + 1) mod 2^(8v).
        for (k, byte) in b.iter_mut().enumerate() {
            *byte = a[k % u];
        }
        for chunk in i_block.chunks_mut(v) {
            let mut carry: u16 = 1;
            for k in (0..v).rev() {
                let sum = u16::from(chunk[k]) + u16::from(b[k]) + carry;
                chunk[k] = sum as u8;
                carry = sum >> 8;
            }
        }
    }
    out.truncate(len);
    out
}

/// A block cipher.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CipherAlg {
    Aes128,
    Aes192,
    Aes256,
    Camellia128,
    Camellia192,
    Camellia256,
    Aria128,
    Aria192,
    Aria256,
    Sm4,
    DesEde3,
    DesEde2,
}

/// A mode of operation.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Ecb,
    Cbc,
    /// CFB with a full-block segment (OpenSSL's `cfb128`).
    Cfb,
    Ofb,
    Ctr,
}

impl CipherAlg {
    pub fn key_len(self) -> usize {
        match self {
            Self::Aes128 | Self::Camellia128 | Self::Aria128 | Self::Sm4 | Self::DesEde2 => 16,
            Self::Aes192 | Self::Camellia192 | Self::Aria192 | Self::DesEde3 => 24,
            Self::Aes256 | Self::Camellia256 | Self::Aria256 => 32,
        }
    }

    pub fn block_len(self) -> usize {
        match self {
            Self::DesEde3 | Self::DesEde2 => 8,
            _ => 16,
        }
    }

    /// The cipher and mode of a PBES2 encryption scheme OID.
    pub fn from_pbes2_oid(oid: &str) -> Option<(Self, Mode)> {
        use CipherAlg::*;
        use Mode::*;
        let aes = |n: u32| -> Option<(Self, Mode)> {
            let (alg, rest) = match n {
                1..=4 => (Aes128, n),
                21..=24 => (Aes192, n - 20),
                41..=44 => (Aes256, n - 40),
                _ => return None,
            };
            Some((alg, [Ecb, Cbc, Ofb, Cfb][rest as usize - 1]))
        };
        let camellia_modes = |n: u32| -> Option<(Self, Mode)> {
            let (alg, rest) = match n {
                1..=9 => (Camellia128, n),
                21..=29 => (Camellia192, n - 20),
                41..=49 => (Camellia256, n - 40),
                _ => return None,
            };
            let mode = match rest {
                1 => Ecb,
                3 => Ofb,
                4 => Cfb,
                9 => Ctr,
                _ => return None,
            };
            Some((alg, mode))
        };
        let aria = |n: u32| -> Option<(Self, Mode)> {
            if !(1..=15).contains(&n) {
                return None;
            }
            let alg = [Aria128, Aria192, Aria256][((n - 1) / 5) as usize];
            Some((alg, [Ecb, Cbc, Cfb, Ofb, Ctr][((n - 1) % 5) as usize]))
        };
        let last = |prefix: &str| -> Option<u32> { oid.strip_prefix(prefix)?.parse().ok() };
        if let Some(n) = last("2.16.840.1.101.3.4.1.") {
            return aes(n);
        }
        if let Some(n) = last("1.2.392.200011.61.1.1.1.") {
            return match n {
                2 => Some((Camellia128, Cbc)),
                3 => Some((Camellia192, Cbc)),
                4 => Some((Camellia256, Cbc)),
                _ => None,
            };
        }
        if let Some(n) = last("0.3.4401.5.3.1.9.") {
            return camellia_modes(n);
        }
        if let Some(n) = last("1.2.410.200046.1.1.") {
            return aria(n);
        }
        if let Some(n) = last("1.2.156.10197.1.104.") {
            return match n {
                1 => Some((Sm4, Ecb)),
                2 => Some((Sm4, Cbc)),
                3 => Some((Sm4, Ofb)),
                4 => Some((Sm4, Cfb)),
                7 => Some((Sm4, Ctr)),
                _ => None,
            };
        }
        match oid {
            "1.2.840.113549.3.7" => Some((DesEde3, Cbc)),
            _ => None,
        }
    }

    /// Decrypts `data`, removing PKCS#7 padding in the block modes.
    pub fn decrypt(self, mode: Mode, key: &[u8], iv: &[u8], data: &[u8]) -> Result<Zeroizing<Vec<u8>>, DecryptError> {
        match self {
            Self::Aes128 => decrypt_with::<aes::Aes128>(mode, key, iv, data),
            Self::Aes192 => decrypt_with::<aes::Aes192>(mode, key, iv, data),
            Self::Aes256 => decrypt_with::<aes::Aes256>(mode, key, iv, data),
            Self::Camellia128 => decrypt_with::<camellia::Camellia128>(mode, key, iv, data),
            Self::Camellia192 => decrypt_with::<camellia::Camellia192>(mode, key, iv, data),
            Self::Camellia256 => decrypt_with::<camellia::Camellia256>(mode, key, iv, data),
            Self::Aria128 => decrypt_with::<aria::Aria128>(mode, key, iv, data),
            Self::Aria192 => decrypt_with::<aria::Aria192>(mode, key, iv, data),
            Self::Aria256 => decrypt_with::<aria::Aria256>(mode, key, iv, data),
            Self::Sm4 => decrypt_with::<sm4::Sm4>(mode, key, iv, data),
            Self::DesEde3 => decrypt_with::<des::TdesEde3>(mode, key, iv, data),
            Self::DesEde2 => decrypt_with::<des::TdesEde2>(mode, key, iv, data),
        }
    }
}

fn decrypt_with<C>(mode: Mode, key: &[u8], iv: &[u8], data: &[u8]) -> Result<Zeroizing<Vec<u8>>, DecryptError>
where
    C: BlockCipherEncrypt + BlockCipherDecrypt + KeyInit,
{
    let cipher = C::new_from_slice(key).map_err(|_| DecryptError)?;
    let bs = <C as BlockSizeUser>::block_size();
    let mut out = Zeroizing::new(data.to_vec());
    let mut feedback = Block::<C>::default();
    if mode != Mode::Ecb {
        if iv.len() != bs {
            return Err(DecryptError);
        }
        feedback.copy_from_slice(iv);
    } else if !iv.is_empty() {
        return Err(DecryptError);
    }
    match mode {
        Mode::Ecb | Mode::Cbc => {
            if out.is_empty() || !out.len().is_multiple_of(bs) {
                return Err(DecryptError);
            }
            for chunk in out.chunks_mut(bs) {
                let mut block = Block::<C>::default();
                block.copy_from_slice(chunk);
                let cipher_text = block.clone();
                cipher.decrypt_block(&mut block);
                if mode == Mode::Cbc {
                    for (b, f) in block.iter_mut().zip(feedback.iter()) {
                        *b ^= f;
                    }
                    feedback = cipher_text;
                }
                chunk.copy_from_slice(&block);
            }
            let pad = usize::from(*out.last().ok_or(DecryptError)?);
            if pad == 0 || pad > bs || !out[out.len() - pad..].iter().all(|b| usize::from(*b) == pad) {
                return Err(DecryptError);
            }
            let keep = out.len() - pad;
            out.truncate(keep);
        }
        Mode::Cfb | Mode::Ofb | Mode::Ctr => {
            for chunk in out.chunks_mut(bs) {
                let mut stream = feedback.clone();
                cipher.encrypt_block(&mut stream);
                let mut cipher_text = Block::<C>::default();
                cipher_text[..chunk.len()].copy_from_slice(chunk);
                for (b, s) in chunk.iter_mut().zip(stream.iter()) {
                    *b ^= s;
                }
                match mode {
                    Mode::Cfb => feedback = cipher_text,
                    Mode::Ofb => feedback = stream,
                    _ => {
                        for byte in feedback.iter_mut().rev() {
                            *byte = byte.wrapping_add(1);
                            if *byte != 0 {
                                break;
                            }
                        }
                    }
                }
            }
        }
    }
    Ok(out)
}

/// A wrong key or IV length, or bad padding: the password or the data is wrong.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DecryptError;

#[cfg(test)]
mod tests {
    use super::*;

    fn hex(s: &str) -> Vec<u8> {
        (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
    }

    /// `"smeg"` as a PKCS#12 BMPString with its terminating null.
    fn smeg() -> Vec<u8> {
        vec![0, b's', 0, b'm', 0, b'e', 0, b'g', 0, 0]
    }

    // The classic PKCS#12 KDF vectors (password "smeg" as a BMPString), as Bouncy Castle and NSS
    // test them.
    #[test]
    fn pkcs12_kdf_vectors() {
        let salt = hex("0a58cf64530d823f");
        let key = DigestAlg::Sha1.pkcs12_kdf(&smeg(), &salt, 1, 1, 24);
        assert_eq!(&*key, &hex("8aaae6297b6cb04642ab5b077851284eb7128f1a2a7fbca3")[..]);
        let iv = DigestAlg::Sha1.pkcs12_kdf(&smeg(), &salt, 2, 1, 8);
        assert_eq!(&*iv, &hex("79993dfe048d3b76")[..]);
        let salt = hex("642b99ab44fb4b1f");
        let key = DigestAlg::Sha1.pkcs12_kdf(&smeg(), &salt, 1, 1, 24);
        assert_eq!(&*key, &hex("f3a95fec48d7711e985cfe67908c5ab79fa3d7c5caa5d966")[..]);
        // Further vectors from OpenSSL 3's PKCS12KDF (`openssl kdf … PKCS12KDF`), which takes the
        // password bytes as given: iteration, the SHA-3 block size and an empty password.
        let salt = hex("3d83c0e4546ac140");
        let key = DigestAlg::Sha1.pkcs12_kdf(b"queeg", &salt, 3, 1000, 20);
        assert_eq!(&*key, &hex("051e0c9504d8e845c0a54fded03e9859b6afc1d0")[..]);
        let key = DigestAlg::Sha3_256.pkcs12_kdf("ğüş".as_bytes(), &hex("0011223344556677"), 1, 3, 64);
        assert_eq!(&*key, &hex("9813ed60872f1d7dee0bbfeba2f536c1675d907afa0635752ea1b964c463b14d9f4f313b57caca83b4ef72ac8f2d5b0fa1d627ba2eba2b25417e4a1606303c92")[..]);
        let key = DigestAlg::Blake2b512.pkcs12_kdf(b"", &hex("00112233"), 3, 2, 40);
        assert_eq!(&*key, &hex("838e37bd9df27d470959bf2d146a65d7f4494513139fc1bab48553b52309a91804fe8c3b88d22a9f")[..]);
    }

    #[test]
    fn pbkdf2_vector() {
        // RFC 6070, test 2.
        let mut out = [0u8; 20];
        DigestAlg::Sha1.pbkdf2(b"password", b"salt", 2, &mut out);
        assert_eq!(out.to_vec(), hex("ea6c014dc72d6f8ccd1ed92ace1d41f0d8de8957"));
    }

    #[test]
    fn hmac_vector() {
        // RFC 4231, test case 2.
        let mac = DigestAlg::Sha256.hmac(b"Jefe", b"what do ya want for nothing?");
        assert_eq!(mac, hex("5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"));
    }

    #[test]
    fn aes_modes_match_sp800_38a() {
        // NIST SP 800-38A, F.2.2 (CBC), F.3.14 (CFB128), F.4.2 (OFB), F.5.2 (CTR), first block.
        let key = hex("2b7e151628aed2a6abf7158809cf4f3c");
        let plain = hex("6bc1bee22e409f96e93d7e117393172a");
        let iv = hex("000102030405060708090a0b0c0d0e0f");
        let cfb = CipherAlg::Aes128.decrypt(Mode::Cfb, &key, &iv, &hex("3b3fd92eb72dad20333449f8e83cfb4a")).unwrap();
        assert_eq!(&*cfb, &plain[..]);
        let ofb = CipherAlg::Aes128.decrypt(Mode::Ofb, &key, &iv, &hex("3b3fd92eb72dad20333449f8e83cfb4a")).unwrap();
        assert_eq!(&*ofb, &plain[..]);
        let counter = hex("f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff");
        let ctr = CipherAlg::Aes128.decrypt(Mode::Ctr, &key, &counter, &hex("874d6191b620e3261bef6864990db6ce9806f66b7970fdff8617187bb9fffdff")).unwrap();
        assert_eq!(&ctr[..16], &plain[..]);
        assert_eq!(&ctr[16..], &hex("ae2d8a571e03ac9c9eb76fac45af8e51")[..]);
    }

    #[test]
    fn refuses_bad_padding() {
        let key = [0u8; 16];
        assert!(CipherAlg::Aes128.decrypt(Mode::Ecb, &key, &[], &[0u8; 16]).is_err());
        assert!(CipherAlg::Aes128.decrypt(Mode::Cbc, &key, &[0u8; 16], &[0u8; 15]).is_err());
    }
}
