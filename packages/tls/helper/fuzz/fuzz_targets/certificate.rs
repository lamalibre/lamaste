#![no_main]
// The helper's own certificate reader, and the verifier on whatever parses.
use libfuzzer_sys::fuzz_target;

fuzz_target!(|data: &[u8]| {
    if let Ok(info) = lamaste_tls::cert::parse(data) {
        let _ = info.is_self_issued();
        let _ = info.permits_server_auth();
        let _ = lamaste_tls::cert::common_names(info.subject);
    }
});
