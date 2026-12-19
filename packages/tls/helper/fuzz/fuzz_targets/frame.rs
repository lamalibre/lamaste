#![no_main]
// The config frame: length prefix, then strict JSON with every cap.
use libfuzzer_sys::fuzz_target;

fuzz_target!(|data: &[u8]| {
    let _ = lamaste_tls::frame::read(&mut &data[..]);
    let _ = lamaste_tls::frame::parse(data);
});
