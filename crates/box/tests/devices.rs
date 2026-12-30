//! A box's connections to devices, which are this test's own listeners: what an
//! app may reach, what it can't, and what is left once a permission goes.

mod support;

use std::io::{ErrorKind, Read, Write};
use std::net::{Ipv4Addr, Shutdown, TcpListener, TcpStream};
use std::sync::mpsc::{self, Receiver};
use std::thread;
use std::time::{Duration, Instant, SystemTime};

use serde_json::{Value, json};
use socket2::SockRef;
use support::{APP, Core, Ended, Program, SOON, read};

/// A device on this computer.
struct Device {
    listener: TcpListener,
    port: u16,
}

impl Device {
    fn new() -> Self {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        Self { listener, port }
    }

    fn accept(&self) -> TcpStream {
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
    fn is_alone(&self) -> bool {
        self.listener.set_nonblocking(true).unwrap();
        self.listener.accept().is_err()
    }
}

fn reach(count: u64, ports: &[u16]) -> Value {
    json!({ "count": count, "addresses": ["127.0.0.1"], "ports": ports })
}

/// An app that connects to the device on `port`, then does `work` at each event.
/// `to` is its connection, and `say` logs a value.
fn connects(port: u16, work: &str) -> String {
    format!(
        "const box = sanctumBox;
         const say = (value) => box.log(JSON.stringify(value));
         let to = box.connect('127.0.0.1', {port});
         box.listen((event) => {{ {work} }});"
    )
}

/// This app in a program of its own, which may reach the device.
fn with(device: &Device, work: &str) -> Program {
    let mut program = Program::with_devices_here();
    let bundle = connects(device.port, work);
    program.start_reaching(APP, &bundle, &reach(1, &[device.port]));
    program
}

/// Reads until the end, and answers what came and whether the end was a cut.
fn rest(stream: &mut TcpStream) -> (Vec<u8>, bool) {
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

/// Checks that a device whose connection was cut gets no more than what it had
/// already. Reading makes room, which would bring the rest if anything still
/// sent it.
fn nothing_more_comes(stream: &mut TcpStream) {
    let had = stream.peek(&mut vec![0; 2_000_000]).unwrap_or(0);
    let (all, _) = rest(stream);
    assert!(all.len() <= had, "{} bytes came, not {had}", all.len());
}

fn now() -> u64 {
    let since = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH);
    since.unwrap().as_micros() as u64
}

#[test]
fn a_connection_carries_bytes_both_ways() {
    let device = Device::new();
    let mut program = with(
        &device,
        "if (event.type === 'data') box.write(to, event.bytes);
         else say(event);
         if (event.type === 'connected') box.write(to, box.encodeUtf8('hello'));",
    );
    let mut stream = device.accept();
    assert_eq!(
        program.answer(),
        json!({ "type": "connected", "connection": 1 })
    );
    let mut hello = [0; 5];
    stream.read_exact(&mut hello).unwrap();
    assert_eq!(&hello, b"hello");
    stream.write_all(&[0, 255, 128]).unwrap();
    let mut echo = [0; 3];
    stream.read_exact(&mut echo).unwrap();
    assert_eq!(echo, [0, 255, 128]);
    drop(stream);
    assert_eq!(
        program.answer(),
        json!({ "type": "closed", "connection": 1 })
    );
}

#[test]
fn a_device_that_refuses_closes_the_connection_with_the_reason() {
    let device = Device::new();
    let port = device.port;
    drop(device);
    let mut program = Program::with_devices_here();
    program.start_reaching(APP, &connects(port, "say(event);"), &reach(1, &[port]));
    let event = program.answer();
    assert_eq!(event["type"], "closed");
    assert!(
        event["error"].as_str().unwrap().contains("refused"),
        "{event}"
    );
}

#[test]
fn a_big_message_arrives_whole_both_ways() {
    let device = Device::new();
    let mut program = with(
        &device,
        "globalThis.got ??= 0; globalThis.sum ??= 0;
         if (event.type === 'connected') {
           for (let n = 0; n < 9; n++) box.write(to, new Uint8Array(1e5).fill(n));
         }
         if (event.type === 'data') {
           for (const byte of event.bytes) sum = (sum * 31 + byte) % 1000003;
           got += event.bytes.length;
           if (got === 1000000) say(sum);
         }",
    );
    let mut stream = device.accept();
    let bytes: Vec<u8> = (0..1_000_000u32).map(|n| (n * 7 / 3) as u8).collect();
    let mut sending = stream.try_clone().unwrap();
    let sent = bytes.clone();
    let writing = thread::spawn(move || sending.write_all(&sent).unwrap());
    let mut got = vec![0; 900_000];
    stream.read_exact(&mut got).unwrap();
    writing.join().unwrap();
    let expected: Vec<u8> = (0..9).flat_map(|n| vec![n; 100_000]).collect();
    assert!(got == expected);
    let sum = |sum: u64, byte: &u8| (sum * 31 + u64::from(*byte)) % 1_000_003;
    assert_eq!(program.answer(), bytes.iter().fold(0, sum));
}

#[test]
fn a_connection_the_app_closes_sends_the_rest_and_says_nothing_more() {
    let device = Device::new();
    let mut program = with(
        &device,
        "if (event.type === 'connected') {
           box.write(to, new Uint8Array(1e6).fill(9)); box.close(to);
           box.write(to, new Uint8Array([1])); box.setTimer(200);
         } else say(event.type);",
    );
    let mut stream = device.accept();
    let _ = stream.write_all(b"unheard");
    assert_eq!(rest(&mut stream), (vec![9; 1_000_000], false));
    assert_eq!(program.answer(), "timer");
}

/// The real program, whatever its orders say.
#[test]
fn this_computer_and_what_names_no_device_are_out_of_reach() {
    let device = Device::new();
    let everywhere = TcpListener::bind((Ipv4Addr::UNSPECIFIED, 0)).unwrap();
    everywhere.set_nonblocking(true).unwrap();
    let port = everywhere.local_addr().unwrap().port();
    let mut addresses: Vec<String> = [
        "127.0.0.1",
        "127.0.0.2",
        "0.0.0.0",
        "0.0.0.1",
        "169.254.169.254",
        "224.0.0.251",
        "239.255.255.250",
        "255.255.255.255",
    ]
    .map(String::from)
    .to_vec();
    for interface in if_addrs::get_if_addrs().unwrap() {
        if let if_addrs::IfAddr::V4(own) = interface.addr {
            addresses.push(own.ip.to_string());
            addresses.extend(own.broadcast.map(|address| address.to_string()));
        }
    }
    let ports = [device.port, port];
    let work = format!(
        "for (const address of {}) for (const port of {ports:?}) box.connect(address, port);
         box.listen((event) => box.log(JSON.stringify(event)));",
        json!(addresses)
    );
    let mut program = Program::new();
    let everything = json!({
        "count": 1, "addresses": addresses, "ports": [device.port, port, [1, 65535]],
    });
    program.start_reaching(APP, &format!("const box = sanctumBox; {work}"), &everything);
    for address in &addresses {
        for port in ports {
            let event = program.answer();
            assert_eq!(event["type"], "closed", "{address}: {event}");
            let refusal = format!("The app may not reach {address}:{port}");
            assert_eq!(event["error"], refusal);
        }
    }
    assert!(device.is_alone() && everywhere.accept().is_err());
}

#[test]
fn an_app_reaches_only_what_its_order_names() {
    let (device, other) = (Device::new(), Device::new());
    let (port, else_port) = (device.port, other.port);
    let tries = format!(
        "[['127.0.0.1', {else_port}], ['127.0.0.2', {port}], ['127.0.0.1.', {port}],
          ['127.1', {port}], ['127.0.1', {port}], ['2130706433', {port}],
          ['0x7f000001', {port}], ['0x7f.0.0.1', {port}], ['0177.0.0.1', {port}],
          ['127.0.0.01', {port}], ['127.000.000.001', {port}], [' 127.0.0.1', {port}],
          ['127.0.0.1 ', {port}], ['127.0.0.1\\n', {port}], ['127.0.0.1\\0', {port}],
          ['127.0.0.1\\0.local', {port}], ['127.0.0.1:{port}', {port}], ['', {port}],
          ['::1', {port}], ['::ffff:127.0.0.1', {port}], ['[::ffff:7f00:1]', {port}],
          ['localhost', {port}], ['１27.0.0.1', {port}], ['127。0。0。1', {port}],
          ['\\ud800', {port}], ['1'.repeat(1e6), {port}],
          ['127.0.0.1', {port}.5], ['127.0.0.1', {port} + 65536], ['127.0.0.1', -{port}],
          ['127.0.0.1', {port} + 2 ** 32], ['127.0.0.1', NaN], ['127.0.0.1', Infinity],
          ['127.0.0.1', 0], ['127.0.0.1', -0], ['127.0.0.1', 1e300]]"
    );
    let bundle = format!(
        "const box = sanctumBox; const tries = {tries}; const ids = tries.map((to) => box.connect(...to));
         let left = tries.length;
         box.listen((event) => {{
           if (event.type !== 'closed' || !event.error || !ids.includes(event.connection))
             throw new Error(JSON.stringify([event, tries[ids.indexOf(event.connection)]]));
           if (--left > 0) return;
           const thrown = [['127.0.0.1', '{port}'], ['127.0.0.1', {port}n], ['127.0.0.1'], [],
             [2130706433, {port}], [['127.0.0.1'], {port}], [{{ toString: () => '127.0.0.1' }}, {port}],
             ['127.0.0.1', [{port}]], ['127.0.0.1', {{ valueOf: () => {port} }}]].map((to) => {{
               try {{ return box.connect(...to); }} catch (error) {{ return error.name; }}
             }});
           box.log(JSON.stringify([left, new Set(thrown).size, thrown[0]]));
         }});"
    );
    let mut program = Program::with_devices_here();
    program.start_reaching(APP, &bundle, &reach(1, &[port]));
    assert_eq!(program.answer(), json!([0, 1, "TypeError"]));
    assert!(device.is_alone() && other.is_alone());
}

#[test]
fn an_app_reaches_nothing_unless_its_order_says_so() {
    let device = Device::new();
    let mut program = Program::with_devices_here();
    program.start(APP, &connects(device.port, "say(event.error);"));
    let refusal = format!("The app may not reach 127.0.0.1:{}", device.port);
    assert_eq!(program.answer(), refusal);
    program.start_reaching(
        "empty",
        &connects(device.port, "say(event.error);"),
        &reach(1, &[]),
    );
    assert_eq!(program.log("empty"), format!("\"{refusal}\""));
    assert!(device.is_alone());
}

#[test]
fn a_start_reports_its_reach_before_its_bundle_runs() {
    let device = Device::new();
    let mut program = Program::with_devices_here();
    let bundle = "const box = sanctumBox; box.log('ran'); box.listen(() => {});";
    program.start_reaching(APP, bundle, &reach(7, &[device.port]));
    assert_eq!(program.reaches(APP), 7);
    assert_eq!(program.logs, []);
    program.log(APP);
}

#[test]
fn only_a_newer_reach_counts() {
    let device = Device::new();
    let mut program = Program::with_devices_here();
    // Tries again until it is let through.
    let bundle = connects(
        device.port,
        "if (event.type === 'closed') box.setTimer(5);
         if (event.type === 'timer') to = box.connect('127.0.0.1', PORT);
         if (event.type === 'connected') say(event.type);",
    )
    .replace("PORT", &device.port.to_string());
    program.start_reaching(APP, &bundle, &reach(5, &[]));
    assert_eq!(program.reaches(APP), 5);
    let open = [device.port];
    for old in [5, 4, 0] {
        program.reach(APP, &reach(old, &open));
    }
    program.say(
        r#"{"reach":{"id":"sanctum.example","count":9,"addresses":["localhost"],"ports":[]}}"#,
    );
    // Of an app that isn't there.
    program.reach("other", &reach(1, &open));
    thread::sleep(Duration::from_millis(200));
    assert!(device.is_alone());
    program.reach(APP, &reach(6, &open));
    // The first it reports: none before held.
    assert_eq!(program.reaches(APP), 6);
    assert_eq!(program.answer(), "connected");
}

/// What the app's end had handed to the system, but hadn't left, goes too.
#[test]
fn nothing_leaves_or_arrives_once_a_permission_has_gone() {
    let device = Device::new();
    // So that the most of what the app writes waits on its end.
    let small = SockRef::from(&device.listener).set_recv_buffer_size(4_096);
    small.unwrap();
    let mut program = with(
        &device,
        "if (event.type === 'connected') { box.write(to, new Uint8Array(1e6)); say('written'); }
         if (event.type === 'data') throw new Error('It got something');
         if (event.type === 'closed') { say(event.error); box.write(to, new Uint8Array(9)); }",
    );
    let mut stream = device.accept();
    assert_eq!(program.answer(), "written");
    thread::sleep(Duration::from_millis(100));
    program.reach(APP, &reach(2, &[]));
    assert_eq!((program.reaches(APP), program.reaches(APP)), (1, 2));
    let refusal = format!("The app may not reach 127.0.0.1:{}", device.port);
    assert_eq!(program.answer(), refusal);
    nothing_more_comes(&mut stream);
    assert!(device.is_alone());
}

#[test]
fn a_connection_the_app_had_closed_is_cut_too() {
    let device = Device::new();
    SockRef::from(&device.listener)
        .set_recv_buffer_size(4_096)
        .unwrap();
    let mut program = with(
        &device,
        "if (event.type !== 'connected') throw new Error(event.type);
         box.write(to, new Uint8Array(1e6)); box.close(to); say('closed');",
    );
    let mut stream = device.accept();
    assert_eq!(program.answer(), "closed");
    thread::sleep(Duration::from_millis(100));
    program.reach(APP, &reach(2, &[]));
    assert_eq!((program.reaches(APP), program.reaches(APP)), (1, 2));
    nothing_more_comes(&mut stream);
}

/// An app that never rests: it opens connections as fast as it can and sends
/// the time on each, while the permission comes and goes under it.
#[test]
fn a_permission_that_goes_wins_every_race() {
    let device = Device::new();
    let port = device.port;
    let bundle = format!(
        "const box = sanctumBox; const open = new Set(), tried = new Set();
         const say = (value) => box.log(JSON.stringify(value));
         let heard = 0, refused = 0, waits = false;
         const more = () => {{ while (tried.size < 4) tried.add(box.connect('127.0.0.1', {port})); }};
         const send = () => {{
           for (const to of open) box.write(to, box.encodeUtf8(`${{Date.now()}}\\n`));
         }};
         more();
         box.listen((event) => {{
           const {{ type, connection }} = event;
           if (type === 'connected') open.add(connection);
           if (type === 'data') heard = Math.max(heard, ...box.decodeUtf8(event.bytes)
             .split('\\n').slice(1, -1).map(Number));
           if (type === 'closed') {{
             open.delete(connection); tried.delete(connection); refused += 1;
             if (refused % 8 === 0) {{ say(heard); }}
           }}
           if (type === 'timer' || open.size > 0) send();
           if (type === 'timer') waits = false;
           if (type !== 'closed') more();
           else if (!waits) {{ waits = true; box.setTimer(4); }}
         }});"
    );
    // Reads and writes stamps on every connection, and answers the latest one
    // it has read.
    let (sender, stamps): (_, Receiver<u64>) = mpsc::channel();
    let listener = device.listener.try_clone().unwrap();
    thread::spawn(move || {
        while let Ok((mut stream, _)) = listener.accept() {
            let sender = sender.clone();
            let mut writing = stream.try_clone().unwrap();
            thread::spawn(
                move || {
                    while writeln!(writing, "{}", now() / 1_000).is_ok() {}
                },
            );
            thread::spawn(move || {
                let mut left = Vec::new();
                let mut chunk = [0; 4_096];
                while let Ok(length @ 1..) = stream.read(&mut chunk) {
                    left.extend_from_slice(&chunk[..length]);
                    let end = left.iter().rposition(|byte| *byte == b'\n').unwrap_or(0);
                    let lines = String::from_utf8(left.drain(..end).collect()).unwrap();
                    let last = lines.lines().filter_map(|line| line.parse().ok()).max();
                    let _ = sender.send(last.unwrap_or(0));
                }
                let _ = stream.shutdown(Shutdown::Both);
            });
        }
    });
    let mut program = Program::with_devices_here();
    program.start_reaching(APP, &bundle, &reach(1, &[port]));
    assert_eq!(program.reaches(APP), 1);
    let mut worked = 0;
    for round in 1..=40 {
        // Not the same moment twice.
        thread::sleep(Duration::from_micros(700 * round));
        worked += stamps.try_iter().filter(|stamp| *stamp > 0).count();
        program.reach(APP, &reach(2 * round, &[]));
        assert_eq!(program.reaches(APP), 2 * round);
        let gone = now() / 1_000;
        thread::sleep(Duration::from_millis(15));
        // All it read by now was sent before.
        for stamp in stamps.try_iter() {
            assert!(
                stamp <= gone,
                "round {round}: sent {} ms after",
                stamp - gone
            );
        }
        program.reach(APP, &reach(2 * round + 1, &[port]));
        assert_eq!(program.reaches(APP), 2 * round + 1);
    }
    assert!(worked > 100, "only {worked} reads");
    // The same the other way: what the app heard before the last one went.
    program.reach(APP, &reach(100, &[]));
    assert_eq!(program.reaches(APP), 100);
    let gone = now() / 1_000;
    program.logs.clear();
    for _ in 0..20 {
        let heard = program.answer().as_u64().unwrap();
        assert!(heard > 0 && heard <= gone, "heard {heard}, gone {gone}");
    }
}

#[test]
fn another_boxs_connections_are_out_of_reach() {
    let device = Device::new();
    let mut program = with(
        &device,
        "if (event.type === 'connected') box.write(to, box.encodeUtf8('mine'));
         if (event.type === 'closed') throw new Error('Closed');",
    );
    let mut stream = device.accept();
    let mut mine = [0; 4];
    stream.read_exact(&mut mine).unwrap();
    program.start_reaching(
        "other",
        "const box = sanctumBox; box.listen((event) => {
           if (event.type !== 'timer') throw new Error(event.type);
           for (const id of [...Array(100).keys(), -1, 1.5, NaN, 2 ** 53, 2 ** 64]) {
             box.write(id, new Uint8Array(9)); box.close(id);
           }
           box.log('tried');
         }); box.setTimer(0);",
        &reach(1, &[device.port]),
    );
    assert_eq!(program.log("other"), "tried");
    stream
        .set_read_timeout(Some(Duration::from_millis(200)))
        .unwrap();
    let error = stream.read(&mut mine).unwrap_err();
    assert!(matches!(
        error.kind(),
        ErrorKind::WouldBlock | ErrorKind::TimedOut
    ));
}

/// As when many devices go silent together, and each has a connection closing and
/// another opening.
#[test]
fn a_connection_too_many_is_refused_and_opens_once_there_is_room() {
    let device = Device::new();
    let work = "const next = () => box.connect('127.0.0.1', PORT);
         globalThis.open ??= (Array.from({ length: 127 }, next), 0);
         globalThis.refused ??= 0;
         if (event.type === 'timer') next();
         if (event.type === 'closed') {
           if (++refused <= 2) say(event.error);
           box.setTimer(20);
         }
         if (event.type === 'connected' && ++open >= 128) {
           say(open);
           if (open === 128) { next(); box.close(to); next(); }
         }"
    .replace("PORT", &device.port.to_string());
    let mut program = with(&device, &work);
    let mut sockets: Vec<_> = (0..128).map(|_| device.accept()).collect();
    assert_eq!(program.answer(), 128);
    // One while 128 are open, and one while one of them closes.
    for _ in 0..2 {
        let refusal = "The app has 128 connections to devices already";
        assert_eq!(program.answer(), refusal);
    }
    thread::sleep(Duration::from_millis(100));
    assert!(device.is_alone());
    // The device closes the one the app closed. No other has ended.
    let is_ended = |socket: &mut TcpStream| {
        socket.set_nonblocking(true).unwrap();
        matches!(socket.read(&mut [0]), Ok(0))
    };
    let ended = sockets.iter_mut().position(is_ended).unwrap();
    drop(sockets.swap_remove(ended));
    let _again = device.accept();
    assert_eq!(program.answer(), 129);
    assert!(!sockets.iter_mut().any(is_ended));
    assert!(device.is_alone());
}

#[test]
fn connections_have_an_end() {
    let device = Device::new();
    let port = device.port;
    for (work, reason) in [
        (
            format!("for (;;) box.connect('127.0.0.1', {port});"),
            "It started over 2000 connections to devices in 10 seconds",
        ),
        (
            "for (;;) box.connect('10.0.0.1', 80);".into(),
            "It started over 2000 connections to devices in 10 seconds",
        ),
        (
            format!("for (;;) box.close(box.connect('127.0.0.1', {port}));"),
            "It started over 2000 connections to devices in 10 seconds",
        ),
        (
            "for (;;) box.close(box.connect('', 0));".into(),
            "It started over 2000 connections to devices in 10 seconds",
        ),
    ] {
        let mut program = Program::with_devices_here();
        let bundle = format!("const box = sanctumBox; box.listen(() => {{}}); {work}");
        program.start_reaching(APP, &bundle, &reach(1, &[port]));
        let ended = Ended {
            code: 1,
            reason: reason.into(),
        };
        assert_eq!(program.ended(APP), ended, "{work}");
        // Others go on.
        program.start("next", "sanctumBox.listen(() => {});");
        program.started("next");
    }
}

/// An app that answers each byte from the core with one of its own.
const ANSWERS_THE_CORE: &str = "globalThis.core ??= box.connectCore();
     if (event.connection === core) {
       if (event.type === 'data') box.write(core, event.bytes);
       return;
     }";

/// The longest the core waited for ten answers.
fn slowest_answer(core: &mut sanctum_platform::socket::Stream) -> Duration {
    let mut slowest = Duration::ZERO;
    for n in 0..10 {
        let since = Instant::now();
        core.write_all(&[n]).unwrap();
        assert_eq!(read(core, 1), [n]);
        slowest = slowest.max(since.elapsed());
    }
    slowest
}

#[test]
fn a_device_that_takes_nothing_costs_its_connection_and_no_more() {
    let device = Device::new();
    let mut program = Program::with_devices_here();
    let core = Core::listen(&program);
    let bundle = connects(
        device.port,
        &format!(
            "{ANSWERS_THE_CORE}
             if (event.type === 'closed') {{ say(event.error); return; }}
             box.write(to, new Uint8Array(5e5)); box.setTimer(1);"
        ),
    );
    program.start_reaching(APP, &bundle, &reach(1, &[device.port]));
    let _never_read = device.accept();
    let mut core = core.accept();
    assert_eq!(
        program.answer(),
        "Over 1 MB waited that the device hasn't taken"
    );
    // Its other connection is as it was.
    slowest_answer(&mut core);
}

#[test]
fn a_device_that_never_stops_is_held_back_by_the_network() {
    let device = Device::new();
    let mut program = Program::with_devices_here();
    let core = Core::listen(&program);
    // Busy most of the time.
    let bundle = connects(
        device.port,
        &format!(
            "{ANSWERS_THE_CORE}
             if (event.type === 'data') {{
               const until = Date.now() + 20; while (Date.now() < until);
             }}"
        ),
    );
    program.start_reaching(APP, &bundle, &reach(1, &[device.port]));
    let mut stream = device.accept();
    let mut core = core.accept();
    let flood = thread::spawn(move || {
        stream.set_write_timeout(None).unwrap();
        let (mut sent, since) = (0, Instant::now());
        while since.elapsed() < Duration::from_secs(2) {
            // Up to what it takes in the meantime.
            stream
                .set_write_timeout(Some(Duration::from_millis(500)))
                .unwrap();
            sent += stream.write(&[7; 65_536]).unwrap_or(0);
        }
        sent
    });
    thread::sleep(Duration::from_millis(500));
    let slowest = slowest_answer(&mut core);
    assert!(slowest < Duration::from_secs(1), "{slowest:?}");
    // 100 turns take 1.6 MB, and the system's buffers hold a few more.
    let sent = flood.join().unwrap();
    assert!(sent < 16 * 1024 * 1024, "{sent} bytes were taken");
}

#[test]
fn a_device_that_sends_one_byte_at_a_time_holds_up_nobody() {
    let device = Device::new();
    let mut program = Program::with_devices_here();
    let core = Core::listen(&program);
    let bundle = connects(
        device.port,
        &format!(
            "{ANSWERS_THE_CORE}
             globalThis.next ??= 0;
             for (const byte of event.bytes ?? []) if (byte !== next++ % 251) throw new Error('Order');
             if (next === 50000) say('all');"
        ),
    );
    program.start_reaching(APP, &bundle, &reach(1, &[device.port]));
    let mut stream = device.accept();
    let mut core = core.accept();
    let sending = thread::spawn(move || {
        stream.set_nodelay(true).unwrap();
        for n in 0..50_000 {
            stream.write_all(&[(n % 251) as u8]).unwrap();
        }
        stream
    });
    let slowest = slowest_answer(&mut core);
    assert!(slowest < Duration::from_secs(1), "{slowest:?}");
    assert_eq!(program.answer(), "all");
    drop(sending.join().unwrap());
}

#[test]
fn a_box_that_is_over_has_no_connections() {
    let device = Device::new();
    let mut program = with(
        &device,
        "if (event.type === 'data') { box.write(to, box.encodeUtf8('bye')); box.end(0, 'Done'); }",
    );
    let mut stream = device.accept();
    // This one never closes its end.
    stream.write_all(b"x").unwrap();
    assert_eq!(program.ended(APP).reason, "Done");
    // It got all that was written, and is cut by now.
    let since = Instant::now();
    assert_eq!(rest(&mut stream).0, b"bye");
    assert!(since.elapsed() < Duration::from_millis(500));

    // The same for one that is stopped, and one that fails.
    for work in [
        "if (event.type === 'stop') box.end(0, 'stop');",
        "if (event.type === 'stop') throw new Error('stop');",
    ] {
        let mut program = with(&device, work);
        let mut stream = device.accept();
        program.stop(APP, 1_000);
        assert!(program.ended(APP).reason.contains("stop"));
        assert_eq!(rest(&mut stream).0, b"");
    }
}

#[test]
fn it_connects_again_and_again() {
    let device = Device::new();
    let bundle = format!(
        "const box = sanctumBox; let left = 500; const go = () => box.connect('127.0.0.1', {});
         go();
         box.listen((event) => {{
           if (event.type !== 'connected') throw new Error(JSON.stringify(event));
           box.close(event.connection);
           if (--left === 0) box.end(0, 'Done'); else go();
         }});",
        device.port
    );
    let mut program = Program::with_devices_here();
    program.start_reaching(APP, &bundle, &reach(1, &[device.port]));
    for _ in 0..500 {
        device.accept();
    }
    assert_eq!(program.ended(APP).reason, "Done");
}

/// Temporary: what a device still gets from a socket that is aborted, by what
/// was done to the socket before. It fails so that its numbers are shown.
#[test]
fn measures_what_an_aborted_socket_still_sends() {
    use std::io;
    let zero = Some(Duration::ZERO);
    type Before = fn(&TcpStream) -> io::Result<()>;
    let ways: [(&str, Before); 7] = [
        ("nothing", |_| Ok(())),
        ("shut", |socket| socket.shutdown(Shutdown::Write)),
        ("shut, linger again", |socket| {
            socket.shutdown(Shutdown::Write)?;
            SockRef::from(socket).set_linger(Some(Duration::ZERO))
        }),
        ("shut, shut reading", |socket| {
            socket.shutdown(Shutdown::Write)?;
            socket.shutdown(Shutdown::Read)
        }),
        ("shut, shut both", |socket| {
            socket.shutdown(Shutdown::Write)?;
            socket.shutdown(Shutdown::Both)
        }),
        ("shut, no room to send", |socket| {
            socket.shutdown(Shutdown::Write)?;
            SockRef::from(socket).set_send_buffer_size(0)
        }),
        ("shut 300 ms before", |socket| {
            socket.shutdown(Shutdown::Write)?;
            thread::sleep(Duration::from_millis(300));
            Ok(())
        }),
    ];
    let mut lines = Vec::new();
    for (way, before) in ways {
        for is_polled in [false, true] {
            let device = Device::new();
            let small = SockRef::from(&device.listener).set_recv_buffer_size(4_096);
            small.unwrap();
            let mut app = TcpStream::connect((Ipv4Addr::LOCALHOST, device.port)).unwrap();
            SockRef::from(&app).set_linger(zero).unwrap();
            app.set_nonblocking(true).unwrap();
            let mut stream = device.accept();
            let mut taken = 0;
            while let Ok(length) = app.write(&vec![7; 1_000_000 - taken]) {
                taken += length;
                if taken == 1_000_000 {
                    break;
                }
            }
            thread::sleep(Duration::from_millis(100));
            let done = before(&app).map_err(|error| error.kind());
            thread::sleep(Duration::from_millis(100));
            if is_polled {
                let mut poll = mio::Poll::new().unwrap();
                let mut app = mio::net::TcpStream::from_std(app);
                let all = mio::Interest::READABLE | mio::Interest::WRITABLE;
                poll.registry()
                    .register(&mut app, mio::Token(1), all)
                    .unwrap();
                let mut events = mio::Events::with_capacity(8);
                poll.poll(&mut events, zero).unwrap();
                drop(app);
            } else {
                drop(app);
            }
            thread::sleep(Duration::from_millis(100));
            let had = stream.peek(&mut vec![0; 2_000_000]).ok();
            let (all, is_cut) = rest(&mut stream);
            lines.push(format!(
                "{way}, polled {is_polled}: {done:?}, taken {taken}, had {had:?}, came {}, cut {is_cut}",
                all.len()
            ));
        }
    }
    panic!("\n{}", lines.join("\n"));
}
