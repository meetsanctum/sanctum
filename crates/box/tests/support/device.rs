//! Devices for the tests, which are listeners on this computer.

use std::io::{ErrorKind, Read};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::SOON;

/// A device on this computer.
pub struct Device {
    pub listener: TcpListener,
    pub port: u16,
}

impl Device {
    pub fn new() -> Self {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        Self { listener, port }
    }

    pub fn accept(&self) -> TcpStream {
        self.listener.set_nonblocking(true).unwrap();
        let since = Instant::now();
        loop {
            match self.listener.accept() {
                Ok((stream, _)) => {
                    stream.set_nonblocking(false).unwrap();
                    stream.set_read_timeout(Some(SOON)).unwrap();
                    stream.set_write_timeout(Some(SOON)).unwrap();
                    return stream;
                }
                Err(error) if error.kind() == ErrorKind::WouldBlock => {}
                Err(error) => panic!("{error}"),
            }
            assert!(since.elapsed() < SOON, "no connection");
            thread::sleep(Duration::from_millis(1));
        }
    }

    /// Whether nobody has connected.
    pub fn is_alone(&self) -> bool {
        self.listener.set_nonblocking(true).unwrap();
        self.listener.accept().is_err()
    }
}

pub fn reach(count: u64, ports: &[u16]) -> Value {
    json!({ "count": count, "addresses": ["127.0.0.1"], "ports": ports })
}

/// Reads until the end, and answers what came and whether the end was a cut.
pub fn rest(stream: &mut TcpStream) -> (Vec<u8>, bool) {
    let mut all = Vec::new();
    let mut chunk = [0; 65_536];
    loop {
        match stream.read(&mut chunk) {
            Ok(0) => return (all, false),
            Ok(length) => all.extend_from_slice(&chunk[..length]),
            Err(error) => {
                assert!(
                    !matches!(error.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut),
                    "it is still open"
                );
                return (all, true);
            }
        }
    }
}

/// Checks that a device whose connection was cut gets no more than what had left
/// for it by then. Reading makes room, which would bring the rest if anything
/// still sent it. The cut itself can get lost, as it rarely does on a busy Mac:
/// then the device hears nothing at all.
pub fn nothing_more_comes(stream: &mut TcpStream) {
    let mut bytes = vec![0; 2_000_000];
    let mut look = || stream.peek(&mut bytes).unwrap_or(0);
    // What was under way arrives without any being read.
    let mut had = look();
    loop {
        thread::sleep(Duration::from_millis(100));
        let has = look();
        if has == had {
            break;
        }
        had = has;
    }
    let quiet = Duration::from_secs(2);
    // macOS refuses it once the connection is cut.
    let _ = stream.set_read_timeout(Some(quiet));
    let mut all = Vec::new();
    let _ = stream.read_to_end(&mut all);
    assert!(all.len() <= had, "{} bytes came, not {had}", all.len());
}
