#![no_main]
// PEM bundles as the system trust store and the identity carry them.
use libfuzzer_sys::fuzz_target;

fuzz_target!(|data: &[u8]| {
    let blocks = lamaste_tls::cert::pem_blocks(data, &["CERTIFICATE", "TRUSTED CERTIFICATE"]);
    for (_, der) in blocks.take(10_000).flatten() {
        let _ = lamaste_tls::cert::parse(&der);
    }
});
