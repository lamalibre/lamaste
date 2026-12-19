//! The connection: TCP to one of the addresses, the TLS handshake, then plaintext both ways
//! between stdio and the TLS stream.

use crate::errno;
use crate::status::{Code, Failure};
use crate::verify::Verifier;
use rustls::{ClientConnection, ProtocolVersion};
use std::io::{self, ErrorKind, Read, Write};
use std::net::{IpAddr, SocketAddr, TcpStream};
use std::os::fd::AsRawFd;
use std::sync::Arc;
use std::time::{Duration, Instant};

/// Exit codes after `ok`.
pub const EXIT_CLEAN: i32 = 0;
pub const EXIT_TRUNCATED: i32 = 3;
pub const EXIT_ERROR: i32 = 4;

/// Connects to the first address that answers within the budget, which covers all of them.
pub fn connect(addresses: &[IpAddr], port: u16, budget: Duration) -> Result<TcpStream, Failure> {
    let deadline = Instant::now() + budget;
    let mut last = Failure::new(Code::Timeout);
    for address in addresses {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err(Failure::new(Code::Timeout));
        }
        match TcpStream::connect_timeout(&SocketAddr::new(*address, port), remaining) {
            Ok(stream) => {
                let _ = stream.set_nodelay(true);
                return Ok(stream);
            }
            Err(error) if error.kind() == ErrorKind::TimedOut && Instant::now() >= deadline => {
                return Err(Failure::new(Code::Timeout));
            }
            Err(error) => last = Failure::connect(errno::name(&error)),
        }
    }
    Err(last)
}

/// Runs the handshake to completion within the budget.
pub fn handshake(conn: &mut ClientConnection, stream: &mut TcpStream, budget: Duration, verifier: &Verifier) -> Result<(), Failure> {
    let deadline = Instant::now() + budget;
    while conn.is_handshaking() {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err(Failure::new(Code::Timeout));
        }
        let _ = stream.set_read_timeout(Some(remaining));
        let _ = stream.set_write_timeout(Some(remaining));
        match conn.complete_io(stream) {
            Ok((0, 0)) if conn.is_handshaking() => {
                // The peer closed the connection during the handshake.
                return Err(verifier.failure().unwrap_or(Failure::because(Code::Tls, "closed")));
            }
            Ok(_) => {}
            Err(error) => {
                if let Some(failure) = verifier.failure() {
                    return Err(failure);
                }
                if matches!(error.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) {
                    return Err(Failure::new(Code::Timeout));
                }
                return Err(tls_failure(&error));
            }
        }
    }
    // Send whatever the handshake left to write (the client's Finished, its certificate).
    while conn.wants_write() {
        conn.write_tls(stream).map_err(|e| tls_failure(&e))?;
    }
    Ok(())
}

fn tls_failure(error: &io::Error) -> Failure {
    let inner = error.get_ref().and_then(|e| e.downcast_ref::<rustls::Error>());
    match inner {
        Some(rustls::Error::PeerIncompatible(_)) => Failure::because(Code::Tls, "protocol_version"),
        Some(rustls::Error::AlertReceived(alert)) => match alert {
            rustls::AlertDescription::ProtocolVersion => Failure::because(Code::Tls, "protocol_version"),
            rustls::AlertDescription::HandshakeFailure | rustls::AlertDescription::InsufficientSecurity => {
                Failure::because(Code::Tls, "handshake_failure")
            }
            _ => Failure::because(Code::Tls, "alert"),
        },
        Some(_) => Failure::because(Code::Tls, "handshake"),
        None if error.kind() == ErrorKind::UnexpectedEof => Failure::because(Code::Tls, "closed"),
        None => Failure::because(Code::Tls, "io"),
    }
}

pub fn protocol_name(conn: &ClientConnection) -> &'static str {
    match conn.protocol_version() {
        Some(ProtocolVersion::TLSv1_3) => "TLSv1.3",
        Some(ProtocolVersion::TLSv1_2) => "TLSv1.2",
        _ => "unknown",
    }
}

/// Hands what rustls has queued to the socket, until it is all written or the socket is full.
fn flush(conn: &mut ClientConnection, stream: &mut TcpStream) -> io::Result<()> {
    while conn.wants_write() {
        match conn.write_tls(stream) {
            Ok(_) => {}
            Err(e) if e.kind() == ErrorKind::WouldBlock => break,
            Err(e) if e.kind() == ErrorKind::Interrupted => {}
            Err(e) => return Err(e),
        }
    }
    Ok(())
}

/// Plaintext from stdin to TLS and from TLS to stdout until one side ends. Returns the exit code.
///
/// RFC 8446 §6.1: while the helper has not sent its own `close_notify`, the peer closing TCP
/// without one is truncation (exit 3). Once stdin has ended and `close_notify` is sent, the peer
/// may simply close. A peer `close_notify` ends the stream cleanly.
pub fn pump(mut conn: ClientConnection, stream: TcpStream, _verifier: Arc<Verifier>) -> i32 {
    let mut stream = stream;
    if stream.set_nonblocking(true).is_err() {
        return EXIT_ERROR;
    }
    let _ = stream.set_read_timeout(None);
    let _ = stream.set_write_timeout(None);
    let stdin_fd = io::stdin().as_raw_fd();
    let mut stdout = io::stdout().lock();
    let mut buffer = vec![0u8; 16 * 1024];
    let mut stdin_open = true;
    // Our close_notify is queued once stdin ends, and sent only once rustls has handed every
    // queued byte to the socket: before that, the peer going away is still truncation.
    let mut close_queued = false;
    let mut sent_close = false;

    loop {
        if flush(&mut conn, &mut stream).is_err() {
            return if sent_close { EXIT_CLEAN } else { EXIT_TRUNCATED };
        }
        sent_close |= close_queued && !conn.wants_write();

        // Read stdin only while rustls's outgoing buffer is small, so a slow peer pushes back.
        let want_stdin = stdin_open && !conn.wants_write();
        let mut fds = [
            libc::pollfd { fd: if want_stdin { stdin_fd } else { -1 }, events: libc::POLLIN, revents: 0 },
            libc::pollfd {
                fd: stream.as_raw_fd(),
                events: libc::POLLIN | if conn.wants_write() { libc::POLLOUT } else { 0 },
                revents: 0,
            },
        ];
        // SAFETY: `fds` is a valid array of two pollfd structures.
        let ready = unsafe { libc::poll(fds.as_mut_ptr(), 2, -1) };
        if ready < 0 {
            if io::Error::last_os_error().kind() == ErrorKind::Interrupted {
                continue;
            }
            return EXIT_ERROR;
        }

        if fds[0].revents != 0 {
            // SAFETY: reading into a buffer we own, from our own stdin descriptor.
            let n = unsafe { libc::read(stdin_fd, buffer.as_mut_ptr().cast(), buffer.len()) };
            if n < 0 {
                if io::Error::last_os_error().kind() != ErrorKind::Interrupted {
                    return EXIT_ERROR;
                }
            } else if n == 0 {
                stdin_open = false;
                conn.send_close_notify();
                close_queued = true;
            } else if conn.writer().write_all(&buffer[..n as usize]).is_err() {
                return EXIT_ERROR;
            }
        }

        if fds[1].revents != 0 {
            let mut tcp_closed = false;
            match conn.read_tls(&mut stream) {
                Ok(0) => tcp_closed = true,
                Ok(_) => {}
                Err(e) if e.kind() == ErrorKind::WouldBlock => {}
                Err(e) if e.kind() == ErrorKind::Interrupted => {}
                Err(_) => tcp_closed = true,
            }
            let state = match conn.process_new_packets() {
                Ok(state) => state,
                Err(_) => {
                    let _ = conn.write_tls(&mut stream);
                    return EXIT_ERROR;
                }
            };
            if state.plaintext_bytes_to_read() > 0 {
                loop {
                    match conn.reader().read(&mut buffer) {
                        Ok(0) => break,
                        Ok(n) => {
                            if stdout.write_all(&buffer[..n]).and_then(|()| stdout.flush()).is_err() {
                                return EXIT_ERROR;
                            }
                        }
                        Err(e) if e.kind() == ErrorKind::WouldBlock => break,
                        Err(_) => break,
                    }
                }
            }
            if state.peer_has_closed() {
                if !sent_close {
                    conn.send_close_notify();
                    let _ = stream.set_nonblocking(false);
                    while conn.wants_write() {
                        if conn.write_tls(&mut stream).is_err() {
                            break;
                        }
                    }
                }
                return EXIT_CLEAN;
            }
            if tcp_closed {
                // A close_notify queued in this round may still go out (the peer may have only
                // half-closed); a socket that refuses it leaves the stream truncated.
                if flush(&mut conn, &mut stream).is_ok() {
                    sent_close |= close_queued && !conn.wants_write();
                }
                return if sent_close { EXIT_CLEAN } else { EXIT_TRUNCATED };
            }
        }
    }
}
