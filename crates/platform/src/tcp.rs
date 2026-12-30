//! Connections over TCP that can be cut.

use std::io;

#[cfg(unix)]
use std::os::fd::AsFd as Socket;
#[cfg(windows)]
use std::os::windows::io::AsSocket as Socket;

/// Tells when a connection's sending end can be shut so that aborting the
/// connection still discards what the system has yet to send.
///
/// That is always so on macOS and Linux. Windows, once the end is shut, sends
/// everything that was written, aborted or not: there it can be shut only when
/// the other side has it all.
pub struct Ending {
    /// What the system had counted as sent before anything was written, such as
    /// for connecting.
    #[cfg(windows)]
    before: u64,
}

impl Ending {
    /// For a connection that is open, and that nothing was written to yet.
    pub fn new(socket: &impl Socket) -> io::Result<Self> {
        #[cfg(unix)]
        let _ = socket;
        Ok(Self {
            #[cfg(windows)]
            before: sent(socket)?.0,
        })
    }

    /// Whether the end can be shut now, with this many bytes written.
    pub fn can_shut(&self, socket: &impl Socket, written: u64) -> io::Result<bool> {
        #[cfg(unix)]
        let can = {
            let _ = (socket, written);
            true
        };
        #[cfg(windows)]
        let can = {
            let (sent, is_all_there) = sent(socket)?;
            is_all_there && sent.saturating_sub(self.before) >= written
        };
        Ok(can)
    }
}

/// The bytes sent on a connection, and whether the other side has them all.
#[cfg(windows)]
fn sent(socket: &impl Socket) -> io::Result<(u64, bool)> {
    let info = info(socket)?;
    // Whether what was sent again counts as sent isn't documented. If it
    // doesn't, this is less than what was sent, and never more.
    let sent = info.BytesOut.saturating_sub(info.BytesRetrans.into());
    Ok((sent, info.BytesInFlight == 0))
}

#[cfg(windows)]
fn info(socket: &impl Socket) -> io::Result<windows_sys::Win32::Networking::WinSock::TCP_INFO_v0> {
    use std::os::windows::io::AsRawSocket;
    use std::ptr;
    use windows_sys::Win32::Networking::WinSock::{SIO_TCP_INFO, TCP_INFO_v0, WSAIoctl};

    let version = 0u32;
    let mut info = TCP_INFO_v0::default();
    let mut length = 0;
    // SAFETY: the socket is open while it is borrowed, the pointers are to the
    // values above with their sizes, and without an OVERLAPPED the call is over
    // when it returns.
    let failed = unsafe {
        WSAIoctl(
            socket.as_socket().as_raw_socket() as _,
            SIO_TCP_INFO,
            ptr::from_ref(&version).cast(),
            size_of_val(&version) as u32,
            ptr::from_mut(&mut info).cast(),
            size_of_val(&info) as u32,
            &mut length,
            ptr::null_mut(),
            None,
        )
    };
    if failed != 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(info)
}

/// Temporary: what Windows counts, shown by a failure.
#[cfg(all(test, windows))]
mod counts {
    use std::io::{Read, Write};
    use std::net::{Ipv4Addr, TcpListener, TcpStream};
    use std::thread;
    use std::time::Duration;

    #[test]
    fn shows_what_windows_counts() {
        let mut lines = String::new();
        for (part, wait) in [(100, 0), (1_000_000, 0), (1_000_000, 3_000)] {
            let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
            let mut from = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
            let (mut to, _) = listener.accept().unwrap();
            let mut show = |when: &str, written: usize, from: &TcpStream| {
                let info = super::info(from).unwrap();
                lines += &format!(
                    "{when}: written {written} out {} retrans {} flight {} window {} mss {}\n",
                    info.BytesOut, info.BytesRetrans, info.BytesInFlight, info.SndWnd, info.Mss
                );
            };
            show("new", 0, &from);
            from.set_nonblocking(true).unwrap();
            let mut written = 0;
            while let Ok(length) = from.write(&vec![7; part]) {
                written += length;
                if part == 100 {
                    break;
                }
            }
            show("written", written, &from);
            thread::sleep(Duration::from_millis(wait));
            show("waited", written, &from);
            let mut left = written;
            while left > 0 {
                let mut some = vec![0; left.min(200_000)];
                to.read_exact(&mut some).unwrap();
                left -= some.len();
                if left < 400_000 {
                    show("reading", written, &from);
                }
            }
            thread::sleep(Duration::from_millis(50));
            show("read", written, &from);
        }
        panic!("\n{lines}");
    }
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::net::{Ipv4Addr, TcpListener, TcpStream};
    use std::thread;
    use std::time::{Duration, Instant};

    use super::*;

    const SOON: Duration = Duration::from_secs(10);

    #[test]
    fn an_end_can_be_shut_once_the_other_side_has_everything() {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let mut from = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
        let (mut to, _) = listener.accept().unwrap();
        let ending = Ending::new(&from).unwrap();
        assert!(ending.can_shut(&from, 0).unwrap());
        assert_eq!(ending.can_shut(&from, 1).unwrap(), cfg!(unix));

        // As much as the system keeps while nobody reads.
        from.set_nonblocking(true).unwrap();
        let mut written = 0;
        while let Ok(length) = from.write(&[7; 1_000_000]) {
            written += length as u64;
        }
        assert_eq!(ending.can_shut(&from, written).unwrap(), cfg!(unix));

        to.set_read_timeout(Some(SOON)).unwrap();
        to.read_exact(&mut vec![0; written as usize]).unwrap();
        let since = Instant::now();
        while !ending.can_shut(&from, written).unwrap() {
            assert!(since.elapsed() < SOON, "never taken");
            thread::sleep(Duration::from_millis(1));
        }
        // It counts what was written alone.
        assert_eq!(ending.can_shut(&from, written + 1).unwrap(), cfg!(unix));
    }
}
