//! Local sockets and the data folder.
//!
//! No test here starts a process: while one is being started it holds its
//! parent's descriptors, which a test of what has been freed would see.

#![allow(unsafe_code)]

mod support;

use std::io::{ErrorKind, Read, Write};
use std::sync::mpsc::{self, Receiver};
use std::sync::{Arc, Barrier};
use std::thread;
use std::time::{Duration, Instant};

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
fn a_read_with_a_time_limit_gives_up_and_can_be_tried_again() {
    let folder = Folder::new();
    let listener = Listener::bind(folder.join("s")).unwrap();
    let mut client = Stream::connect(folder.join("s")).unwrap();
    let mut server = listener.accept().unwrap();
    let limit = Duration::from_millis(100);
    server.set_timeout(Some(limit)).unwrap();
    let mut byte = [0];

    let asked = Instant::now();
    // A clone keeps the limit.
    let mut clone = server.try_clone().unwrap();
    let error = clone.read(&mut byte).unwrap_err();
    assert_eq!(error.kind(), ErrorKind::TimedOut);
    assert!(asked.elapsed() >= limit / 2);

    client.write_all(b"x").unwrap();
    server.read_exact(&mut byte).unwrap();
    assert_eq!(&byte, b"x");

    server.set_timeout(None).unwrap();
    let writer = thread::spawn(move || {
        thread::sleep(limit * 3);
        client.write_all(b"y").unwrap();
        client
    });
    // Clearing the original's limit leaves the clone's unchanged.
    assert_eq!(
        clone.read(&mut byte).unwrap_err().kind(),
        ErrorKind::TimedOut
    );
    server.read_exact(&mut byte).unwrap();
    assert_eq!(&byte, b"y");
    writer.join().unwrap();
}

#[test]
fn a_write_with_a_time_limit_gives_up_when_nothing_is_read() {
    let folder = Folder::new();
    let listener = Listener::bind(folder.join("s")).unwrap();
    let _client = Stream::connect(folder.join("s")).unwrap();
    let mut server = listener.accept().unwrap();
    server
        .set_timeout(Some(Duration::from_millis(100)))
        .unwrap();
    let (sender, result) = mpsc::channel();
    // More than any buffer between the two holds.
    thread::spawn(move || sender.send(server.write_all(&vec![0; 16 << 20])));

    let written = result.recv_timeout(SOON).expect("still writing");

    assert_eq!(written.unwrap_err().kind(), ErrorKind::TimedOut);
}

#[test]
fn an_empty_write_returns_when_the_send_buffer_is_full() {
    let folder = Folder::new();
    let listener = Listener::bind(folder.join("s")).unwrap();
    let _client = Stream::connect(folder.join("s")).unwrap();
    let mut server = listener.accept().unwrap();
    server
        .set_timeout(Some(Duration::from_millis(100)))
        .unwrap();
    // More than the socket can hold, with nobody reading.
    let error = server.write_all(&vec![0; 16 << 20]).unwrap_err();
    assert_eq!(error.kind(), ErrorKind::TimedOut);

    assert_eq!(server.write(&[]).unwrap(), 0);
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

/// Both ends of a connection.
fn pair(listener: &Listener, folder: &Folder) -> (Stream, Stream) {
    let client = Stream::connect(folder.join("s")).unwrap();
    (client, listener.accept().unwrap())
}

/// Runs `work` on a thread of its own and hands over what it returns.
fn in_the_background<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Receiver<T> {
    let (sender, result) = mpsc::channel();
    thread::spawn(move || sender.send(work()));
    result
}

/// Long enough for a thread to be waiting where it was sent.
const SETTLE: Duration = Duration::from_millis(100);

#[test]
fn closing_ends_a_read_on_another_thread_and_both_ends_see_the_end() {
    let folder = Folder::new();
    let listener = Listener::bind(folder.join("s")).unwrap();
    let (mut client, mut server) = pair(&listener, &folder);
    let mut reader = server.try_clone().unwrap();
    let read = in_the_background(move || (reader.read(&mut [0; 4]), reader));
    thread::sleep(SETTLE);

    server.close().unwrap();

    let (first, mut reader) = read.recv_timeout(SOON).expect("still reading");
    assert_eq!(first.unwrap(), 0);
    assert_eq!(reader.read(&mut [0; 4]).unwrap(), 0);
    assert_eq!(server.read(&mut [0; 4]).unwrap(), 0);
    assert!(reader.write(b"x").is_err());
    assert!(server.write(b"x").is_err());
    // With both handles on the closed end still held.
    let end = in_the_background(move || client.read(&mut [0; 4]));
    assert_eq!(end.recv_timeout(SOON).expect("no end").unwrap(), 0);
}

#[test]
fn of_two_handles_reading_at_once_the_one_left_with_nothing_waits_on() {
    let folder = Folder::new();
    let listener = Listener::bind(folder.join("s")).unwrap();
    let (mut client, server) = pair(&listener, &folder);
    let (sender, read) = mpsc::channel();
    for _ in 0..2 {
        let mut reader = server.try_clone().unwrap();
        let sender = sender.clone();
        thread::spawn(move || {
            let mut byte = [0];
            while reader.read(&mut byte).unwrap() > 0 {
                sender.send(Some(byte[0])).unwrap();
            }
            sender.send(None).unwrap();
        });
    }

    // Either may be woken by each, and one of them takes it.
    for sent in 0..100 {
        client.write_all(&[sent]).unwrap();
        assert_eq!(read.recv_timeout(SOON).unwrap(), Some(sent));
    }
    server.close().unwrap();

    for _ in 0..2 {
        assert_eq!(read.recv_timeout(SOON).unwrap(), None);
    }
}

#[test]
fn closing_ends_a_write_that_waits_for_room() {
    let folder = Folder::new();
    let listener = Listener::bind(folder.join("s")).unwrap();
    let (_client, server) = pair(&listener, &folder);
    let mut writer = server.try_clone().unwrap();
    // More than any buffer between the two holds, and nobody reads.
    let written = in_the_background(move || writer.write(&vec![0; 16 << 20]));
    thread::sleep(SETTLE);
    assert!(written.try_recv().is_err(), "it didn't wait");

    server.close().unwrap();

    let written = written.recv_timeout(SOON).expect("still writing");
    assert!(written.is_err(), "{written:?}");
}

#[test]
fn closing_ends_reads_and_writes_that_start_just_as_it_runs() {
    let folder = Folder::new();
    let listener = Listener::bind(folder.join("s")).unwrap();
    for round in 0..500 {
        let (_client, server) = pair(&listener, &folder);
        let ready = Arc::new(Barrier::new(3));
        let mut reader = server.try_clone().unwrap();
        let mut writer = server.try_clone().unwrap();
        let read = {
            let ready = Arc::clone(&ready);
            in_the_background(move || {
                ready.wait();
                reader.read(&mut [0; 4])
            })
        };
        let written = {
            let ready = Arc::clone(&ready);
            in_the_background(move || {
                ready.wait();
                let block = [0; 4096];
                while writer.write(&block).is_ok() {}
            })
        };

        ready.wait();
        server.close().unwrap();

        let read = read.recv_timeout(SOON);
        assert_eq!(read.expect("still reading").unwrap(), 0, "in round {round}");
        written.recv_timeout(SOON).expect("still writing");
    }
}

#[test]
fn what_was_written_before_closing_arrives_and_then_the_end() {
    let folder = Folder::new();
    let listener = Listener::bind(folder.join("s")).unwrap();
    let (mut client, mut server) = pair(&listener, &folder);
    server.write_all(b"last words").unwrap();
    server.close().unwrap();

    let mut received = String::new();
    client.read_to_string(&mut received).unwrap();
    assert_eq!(received, "last words");

    // And more than the buffers hold, read as it is written.
    let (mut client, mut server) = pair(&listener, &folder);
    let received = in_the_background(move || {
        let mut received = Vec::new();
        client.read_to_end(&mut received).map(|_| received.len())
    });
    server.write_all(&vec![7; 1 << 20]).unwrap();
    server.close().unwrap();

    assert_eq!(received.recv_timeout(SOON).unwrap().unwrap(), 1 << 20);
}

#[test]
fn closing_again_or_after_the_other_end_has_gone_is_fine() {
    let folder = Folder::new();
    let listener = Listener::bind(folder.join("s")).unwrap();
    let (mut client, mut server) = pair(&listener, &folder);
    client.write_all(b"not read").unwrap();

    server.close().unwrap();
    server.close().unwrap();
    server.try_clone().unwrap().close().unwrap();

    // What had arrived is not read either.
    assert_eq!(server.read(&mut [0; 16]).unwrap(), 0);
    drop(client);
    server.close().unwrap();
    let (client, server) = pair(&listener, &folder);
    drop(client);
    server.close().unwrap();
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
