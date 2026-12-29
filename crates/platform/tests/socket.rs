//! Local sockets and the data folder.
//!
//! No test here starts a process: while one is being started it holds its
//! parent's descriptors, which a test of what has been freed would see.

#![allow(unsafe_code)]

mod support;

use std::io::{ErrorKind, Read, Write};
use std::sync::mpsc;
use std::thread;

use sanctum_platform::data_folder;
use sanctum_platform::socket::{Listener, Stream};
use support::{Folder, SOON};

#[test]
fn an_empty_read_returns_while_the_peer_is_idle() {
    let folder = Folder::new();
    let listener = Listener::bind(folder.join("s")).unwrap();
    let mut client = Stream::connect(folder.join("s")).unwrap();
    let mut server = listener.accept().unwrap();
    let (sender, received) = mpsc::channel();
    let reader = thread::spawn(move || {
        let result = client.read(&mut []);
        sender.send(result).unwrap();
        client
    });

    let result = received.recv_timeout(SOON);
    // Also releases a broken implementation, so the test leaves no reader behind.
    server.write_all(b"x").unwrap();
    reader.join().unwrap();
    assert_eq!(result.unwrap().unwrap(), 0);
}

#[test]
fn both_ends_read_while_they_write() {
    let folder = Folder::new();
    let listener = Listener::bind(folder.join("s")).unwrap();
    let mut client = Stream::connect(folder.join("s")).unwrap();
    let mut server = listener.accept().unwrap();

    // A read is pending on each end while that end writes.
    let waiting: Vec<_> = [&client, &server]
        .map(|stream| {
            let mut reader = stream.try_clone().unwrap();
            let (sender, received) = mpsc::channel();
            thread::spawn(move || {
                let mut text = [0; 4];
                reader.read_exact(&mut text).unwrap();
                sender.send(text).unwrap();
            });
            received
        })
        .into();
    client.write_all(b"ping").unwrap();
    server.write_all(b"pong").unwrap();

    assert_eq!(waiting[0].recv_timeout(SOON).unwrap(), *b"pong");
    assert_eq!(waiting[1].recv_timeout(SOON).unwrap(), *b"ping");
}

#[test]
fn a_large_message_arrives_whole_and_then_the_end() {
    let folder = Folder::new();
    let listener = Listener::bind(folder.join("s")).unwrap();
    let path = folder.join("s");
    let sent = vec![7u8; 1 << 20];
    let sending = sent.clone();
    let client = thread::spawn(move || {
        let mut client = Stream::connect(path).unwrap();
        client.write_all(&sending).unwrap();
    });

    let mut received = Vec::new();
    listener
        .accept()
        .unwrap()
        .read_to_end(&mut received)
        .unwrap();

    client.join().unwrap();
    assert!(received == sent);
}

#[test]
fn what_a_client_said_before_hanging_up_arrives() {
    let folder = Folder::new();
    let listener = Listener::bind(folder.join("s")).unwrap();
    let mut client = Stream::connect(folder.join("s")).unwrap();
    client.write_all(b"goodbye").unwrap();
    drop(client);

    let mut received = String::new();
    listener
        .accept()
        .unwrap()
        .read_to_string(&mut received)
        .unwrap();

    assert_eq!(received, "goodbye");
}

#[test]
fn a_client_that_hung_up_without_a_word_does_not_fail_the_listener() {
    let folder = Folder::new();
    let listener = Listener::bind(folder.join("s")).unwrap();
    drop(Stream::connect(folder.join("s")).unwrap());

    let mut silent = listener.accept().unwrap();

    assert_eq!(silent.read(&mut [0; 4]).unwrap(), 0);
    let _next = Stream::connect(folder.join("s")).unwrap();
    listener.accept().unwrap();
}

#[test]
fn an_end_that_closes_without_reading_still_ends_the_stream() {
    let folder = Folder::new();
    let listener = Listener::bind(folder.join("s")).unwrap();
    let mut client = Stream::connect(folder.join("s")).unwrap();
    let mut server = listener.accept().unwrap();
    client.write_all(b"never read").unwrap();
    server.write_all(b"bye").unwrap();
    drop(server);

    let mut received = String::new();
    client.read_to_string(&mut received).unwrap();

    assert_eq!(received, "bye");
}

#[test]
fn a_connection_nobody_accepted_ends_with_the_listener() {
    let folder = Folder::new();
    let listener = Listener::bind(folder.join("s")).unwrap();
    let mut client = Stream::connect(folder.join("s")).unwrap();
    client.write_all(b"never read").unwrap();
    drop(listener);

    let mut rest = Vec::new();
    client.read_to_end(&mut rest).unwrap();

    assert!(rest.is_empty());
}

#[test]
fn a_second_listener_cannot_take_a_live_socket() {
    let folder = Folder::new();
    let first = Listener::bind(folder.join("s")).unwrap();

    let second = Listener::bind(folder.join("s"));

    assert_eq!(second.err().unwrap().kind(), ErrorKind::AddrInUse);
    let _client = Stream::connect(folder.join("s")).unwrap();
    first.accept().unwrap();
}

#[test]
fn a_dropped_listener_frees_its_path() {
    let folder = Folder::new();
    drop(Listener::bind(folder.join("s")).unwrap());

    let gone = Stream::connect(folder.join("s"));

    assert_eq!(gone.err().unwrap().kind(), ErrorKind::NotFound);
    Listener::bind(folder.join("s")).unwrap();
}

#[cfg(unix)]
mod unix {
    use std::fs::{self, Permissions};
    use std::os::unix::fs::PermissionsExt;
    use std::os::unix::net::UnixListener;
    use std::path::Path;

    use super::*;

    fn mode(path: &Path) -> u32 {
        fs::metadata(path).unwrap().permissions().mode() & 0o777
    }

    #[test]
    fn the_socket_is_open_to_its_owner_alone() {
        let folder = Folder::new();
        let _listener = Listener::bind(folder.join("s")).unwrap();

        assert_eq!(mode(&folder.join("s")), 0o600);
    }

    #[test]
    fn a_socket_another_library_left_is_replaced_and_a_live_one_kept() {
        let folder = Folder::new();
        let other = UnixListener::bind(folder.join("s")).unwrap();

        let taken = Listener::bind(folder.join("s"));
        assert_eq!(taken.err().unwrap().kind(), ErrorKind::AddrInUse);

        // std leaves the file behind.
        drop(other);
        Listener::bind(folder.join("s")).unwrap();
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_full_connection_queue_does_not_block_binding() {
        use std::os::fd::AsRawFd;
        use std::os::unix::net::UnixStream;

        let folder = Folder::new();
        let path = folder.join("s");
        let other = UnixListener::bind(&path).unwrap();
        // One pending connection fills a listener with backlog zero on Linux.
        // SAFETY: this is the live listener's descriptor.
        assert_eq!(unsafe { libc::listen(other.as_raw_fd(), 0) }, 0);
        let _pending = UnixStream::connect(&path).unwrap();
        let (sender, received) = mpsc::channel();
        let binding = thread::spawn(move || {
            sender
                .send(Listener::bind(path).err().unwrap().kind())
                .unwrap();
        });

        let result = received.recv_timeout(SOON);
        // Free queue space even if a broken probe is waiting for it.
        let _accepted = other.accept().unwrap();
        binding.join().unwrap();
        assert_eq!(result.unwrap(), ErrorKind::AddrInUse);
    }

    #[test]
    fn a_file_at_the_path_is_not_removed() {
        let folder = Folder::new();
        fs::write(folder.join("s"), "kept").unwrap();

        let refused = Listener::bind(folder.join("s"));

        assert_eq!(refused.err().unwrap().kind(), ErrorKind::AlreadyExists);
        assert_eq!(fs::read_to_string(folder.join("s")).unwrap(), "kept");
    }

    #[test]
    fn the_data_folder_is_open_to_its_owner_alone() {
        let folder = Folder::new();
        let data = folder.join("above/data");

        data_folder::create(&data).unwrap();

        assert_eq!(mode(&data), 0o700);
        assert_eq!(mode(&folder.join("above")), 0o700);
    }

    #[test]
    fn a_data_folder_that_others_could_read_is_closed() {
        let folder = Folder::new();
        let data = folder.join("data");
        fs::create_dir(&data).unwrap();
        fs::set_permissions(&data, Permissions::from_mode(0o755)).unwrap();

        data_folder::create(&data).unwrap();

        assert_eq!(mode(&data), 0o700);
    }
}

#[test]
fn the_data_folder_can_be_created_twice() {
    let folder = Folder::new();
    data_folder::create(folder.join("data")).unwrap();
    std::fs::write(folder.join("data/kept"), "").unwrap();

    data_folder::create(folder.join("data")).unwrap();

    assert!(folder.join("data/kept").exists());
}
