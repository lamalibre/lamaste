#![no_main]
// PKCS#12: MAC, PBES1/PBES2, bags.
use libfuzzer_sys::fuzz_target;

fuzz_target!(|data: &[u8]| lamaste_tls::p12::fuzz(data));
