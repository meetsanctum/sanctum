//! Connections over TCP that can be cut.

use std::io;

/// Whether a connection's sending end can be shut so that aborting the
/// connection still discards what the system has yet to send of the `written`
/// bytes. That is always so here.
#[cfg(unix)]
pub fn can_shut(_socket: &impl std::os::fd::AsFd, _written: u64) -> io::Result<bool> {
    Ok(true)
}

/// Whether a connection's sending end can be shut so that aborting the
/// connection still discards what the system has yet to send of the `written`
/// bytes. Once the end is shut, Windows sends all of them, aborted or not, so
/// only when the other side has them.
#[cfg(windows)]
pub fn can_shut(socket: &impl std::os::windows::io::AsSocket, written: u64) -> io::Result<bool> {
    use std::os::windows::io::AsRawSocket;
    use std::ptr;
    use windows_sys::Win32::Networking::WinSock::{SIO_TCP_INFO, TCP_INFO_v0, WSAIoctl};

    let version = 0u32;
    let mut info = TCP_INFO_v0::default();
    let mut length = 0;
    // SAFETY: the socket is open while it is borrowed, the pointers are to the
    // two values above with their sizes, and without an OVERLAPPED the call is
    // over when it returns.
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
    // Whether what was sent again counts as sent isn't documented. If it
    // doesn't, this says no for longer than it has to.
    let sent = info.BytesOut.saturating_sub(info.BytesRetrans.into());
    Ok(info.BytesInFlight == 0 && sent >= written)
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
        assert!(can_shut(&from, 0).unwrap());

        // As much as the system keeps while nobody reads.
        from.set_nonblocking(true).unwrap();
        let mut written = 0;
        while let Ok(length) = from.write(&[7; 1_000_000]) {
            written += length as u64;
        }
        assert_eq!(can_shut(&from, written).unwrap(), cfg!(unix));

        to.set_read_timeout(Some(SOON)).unwrap();
        to.read_exact(&mut vec![0; written as usize]).unwrap();
        let since = Instant::now();
        while !can_shut(&from, written).unwrap() {
            assert!(since.elapsed() < SOON, "never taken");
            thread::sleep(Duration::from_millis(1));
        }
        // It counts the bytes alone.
        assert_eq!(can_shut(&from, written + 1).unwrap(), cfg!(unix));
    }
}
