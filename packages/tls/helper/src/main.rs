//! `lamaste-tls`: Lamaste's TLS client helper. See `packages/core/docs/tls-client-helper-design.md`.

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    std::process::exit(lamaste_tls::run::main(&args));
}
