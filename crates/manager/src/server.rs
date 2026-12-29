//! A small HTTP server on a local socket, for the core alone: one request a
//! connection, each connection on a thread of its own, so that an answer that
//! takes long holds up no other. Sizes, times and the number of connections
//! are limited.

use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use sanctum_platform::socket::{Listener, Stream};

use crate::threads::vital;

/// How many requests are answered at once.
const CONNECTIONS: usize = 32;
const HEAD_BYTES: usize = 8 * 1024;
const BODY_BYTES: usize = 64 * 1024;
/// How long a request may take to arrive, and an answer to leave.
const TRANSFER: Duration = Duration::from_secs(10);

/// What was asked.
pub struct Request {
    pub method: String,
    /// The path without the query.
    pub path: String,
    /// What follows `?`, or nothing. Kept for answers that depend on it.
    #[allow(dead_code)]
    pub query: String,
    pub body: Vec<u8>,
}

/// An answer: a status, and JSON unless the status takes none.
#[derive(Debug, PartialEq)]
pub struct Response {
    pub status: u16,
    pub body: Option<String>,
}

impl Response {
    pub fn json(status: u16, body: serde_json::Value) -> Self {
        Self {
            status,
            body: Some(body.to_string()),
        }
    }

    pub fn ok(body: serde_json::Value) -> Self {
        Self::json(200, body)
    }

    pub fn empty() -> Self {
        Self {
            status: 204,
            body: None,
        }
    }

    pub fn error(status: u16, why: &str) -> Self {
        Self::json(status, serde_json::json!({ "error": why }))
    }
}

/// Answers a request, taking as long as it needs.
pub type Handler = dyn Fn(&Request) -> Response + Send + Sync;

/// Answering, until closed.
pub struct Server {
    path: PathBuf,
    closing: Arc<AtomicBool>,
    accepting: JoinHandle<()>,
}

/// Answers on `listener`, which listens at `path`, with `handler`.
pub fn serve(listener: Listener, path: &Path, handler: Arc<Handler>) -> io::Result<Server> {
    let closing = Arc::new(AtomicBool::new(false));
    let stop = Arc::clone(&closing);
    let accepting = vital("server", move || {
        let open = Arc::new(AtomicUsize::new(0));
        loop {
            let accepted = listener.accept();
            if stop.load(Ordering::SeqCst) {
                return;
            }
            let Ok(stream) = accepted else {
                // Such as too many open files: not worth spinning over.
                thread::sleep(Duration::from_millis(100));
                continue;
            };
            // Past the limit, a connection is closed at once.
            if open.load(Ordering::SeqCst) >= CONNECTIONS {
                continue;
            }
            let slot = Slot::take(&open);
            let handler = Arc::clone(&handler);
            let _ = thread::Builder::new()
                .name("request".into())
                .spawn(move || {
                    let _slot = slot;
                    answer(stream, &*handler);
                });
        }
    })?;
    Ok(Server {
        path: path.to_owned(),
        closing,
        accepting,
    })
}

impl Server {
    /// Stops taking requests and frees the socket.
    pub fn close(self) {
        self.closing.store(true, Ordering::SeqCst);
        // Wakes the thread that waits for a connection.
        if Stream::connect(&self.path).is_ok() {
            let _ = self.accepting.join();
        }
    }
}

/// One of the connections that are open.
struct Slot(Arc<AtomicUsize>);

impl Slot {
    fn take(open: &Arc<AtomicUsize>) -> Self {
        open.fetch_add(1, Ordering::SeqCst);
        Self(Arc::clone(open))
    }
}

impl Drop for Slot {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}

fn answer(mut stream: Stream, handler: &Handler) {
    let response = match read(&mut stream) {
        Ok(request) => handler(&request),
        Err(Refusal::Status(status, why)) => Response::error(status, why),
        Err(Refusal::Gone) => return,
    };
    // Whoever asked may have given up, which is theirs to notice.
    let _ = send(&mut stream, &encode(&response), Instant::now() + TRANSFER);
}

/// Writes all of `bytes` before `deadline`, however slowly they are taken.
fn send(stream: &mut Stream, mut bytes: &[u8], deadline: Instant) -> io::Result<()> {
    while !bytes.is_empty() {
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Err(io::ErrorKind::TimedOut.into());
        }
        stream.set_timeout(Some(left))?;
        let sent = stream.write(bytes)?;
        bytes = &bytes[sent..];
    }
    Ok(())
}

fn encode(response: &Response) -> Vec<u8> {
    let reason = match response.status {
        200 => "OK",
        204 => "No Content",
        400 => "Bad Request",
        404 => "Not Found",
        409 => "Conflict",
        413 => "Content Too Large",
        431 => "Request Header Fields Too Large",
        501 => "Not Implemented",
        503 => "Service Unavailable",
        _ => "Unknown",
    };
    let mut head = format!(
        "HTTP/1.1 {} {reason}\r\nconnection: close\r\n",
        response.status
    );
    let body = response.body.as_deref().unwrap_or("");
    if response.body.is_some() {
        head.push_str("content-type: application/json\r\n");
    }
    if response.status != 204 {
        head.push_str(&format!("content-length: {}\r\n", body.len()));
    }
    [head.as_bytes(), b"\r\n", body.as_bytes()].concat()
}

enum Refusal {
    Status(u16, &'static str),
    /// Nothing to answer: it closed, or took too long to ask.
    Gone,
}

/// Reads more into `buffer`, before `deadline`.
fn more(stream: &mut Stream, buffer: &mut Vec<u8>, deadline: Instant) -> Result<(), Refusal> {
    let left = deadline.saturating_duration_since(Instant::now());
    let mut chunk = [0; 4096];
    let read = (!left.is_zero())
        .then(|| {
            stream.set_timeout(Some(left))?;
            stream.read(&mut chunk)
        })
        .and_then(Result::ok)
        .filter(|&read| read > 0)
        .ok_or(Refusal::Gone)?;
    buffer.extend_from_slice(&chunk[..read]);
    Ok(())
}

fn read(stream: &mut Stream) -> Result<Request, Refusal> {
    let deadline = Instant::now() + TRANSFER;
    let mut buffer = Vec::new();
    let (head, length, mut request) = loop {
        more(stream, &mut buffer, deadline)?;
        let mut headers = [httparse::EMPTY_HEADER; 32];
        let mut parsed = httparse::Request::new(&mut headers);
        match parsed.parse(&buffer) {
            Ok(httparse::Status::Complete(head)) if head <= HEAD_BYTES => {
                let (length, request) = understand(&parsed)?;
                break (head, length, request);
            }
            Ok(httparse::Status::Partial) if buffer.len() < HEAD_BYTES => {}
            Ok(_) | Err(httparse::Error::TooManyHeaders) => {
                return Err(Refusal::Status(431, "The request's head is too large"));
            }
            Err(_) => return Err(Refusal::Status(400, "That isn't a request")),
        }
    };
    while buffer.len() < head + length {
        more(stream, &mut buffer, deadline)?;
    }
    request.body = buffer[head..head + length].to_vec();
    Ok(request)
}

/// The length of the body that follows, and the request without it.
fn understand(parsed: &httparse::Request<'_, '_>) -> Result<(usize, Request), Refusal> {
    let mut length = 0;
    for header in parsed.headers.iter() {
        if header.name.eq_ignore_ascii_case("transfer-encoding") {
            return Err(Refusal::Status(501, "Send the body with its length"));
        }
        if header.name.eq_ignore_ascii_case("content-length") {
            length = std::str::from_utf8(header.value)
                .ok()
                .and_then(|value| value.parse().ok())
                .ok_or(Refusal::Status(400, "That isn't a length"))?;
        }
    }
    if length > BODY_BYTES {
        return Err(Refusal::Status(413, "The body is too large"));
    }
    let target = parsed.path.unwrap_or_default();
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    Ok((
        length,
        Request {
            method: parsed.method.unwrap_or_default().to_owned(),
            path: path.to_owned(),
            query: query.to_owned(),
            body: Vec::new(),
        },
    ))
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc;

    use super::*;

    /// A server whose `/slow` answers only once the test says so.
    struct Served {
        path: PathBuf,
        server: Option<Server>,
        release: mpsc::Sender<()>,
        entered: mpsc::Receiver<()>,
    }

    impl Served {
        fn new(name: &str) -> Self {
            let path = std::env::temp_dir().join(format!("sm{}-{name}", std::process::id()));
            let (release, released) = mpsc::channel();
            let (enter, entered) = mpsc::channel();
            let released = std::sync::Mutex::new(released);
            let handler = move |request: &Request| {
                if request.path == "/slow" {
                    enter.send(()).unwrap();
                    released.lock().unwrap().recv().unwrap();
                }
                Response::ok(serde_json::json!({
                    "path": request.path,
                    "query": request.query,
                    "body": String::from_utf8_lossy(&request.body),
                }))
            };
            let listener = Listener::bind(&path).unwrap();
            let server = serve(listener, &path, Arc::new(handler)).unwrap();
            Self {
                path,
                server: Some(server),
                release,
                entered,
            }
        }

        fn connect(&self) -> Stream {
            let mut stream = Stream::connect(&self.path).unwrap();
            stream.set_timeout(Some(Duration::from_secs(10))).unwrap();
            stream
        }

        fn ask(&self, request: &str) -> String {
            let mut stream = self.connect();
            // One that is refused may be closed before it is all sent.
            let _ = stream.write_all(request.as_bytes());
            read_all(stream)
        }
    }

    impl Drop for Served {
        fn drop(&mut self) {
            self.server.take().unwrap().close();
        }
    }

    fn read_all(mut stream: Stream) -> String {
        let mut answer = Vec::new();
        stream.read_to_end(&mut answer).unwrap();
        String::from_utf8(answer).unwrap()
    }

    #[test]
    fn a_request_is_read_with_its_query_and_body() {
        let served = Served::new("a");

        let answer = served.ask("PUT /a/b?c=d HTTP/1.1\r\nContent-Length: 4\r\n\r\nbody");

        assert!(answer.starts_with("HTTP/1.1 200 OK\r\n"), "{answer}");
        assert!(
            answer.ends_with(r#"{"body":"body","path":"/a/b","query":"c=d"}"#),
            "{answer}"
        );
    }

    #[test]
    fn an_answer_nobody_takes_is_given_up_at_its_time() {
        let path = std::env::temp_dir().join(format!("sm{}-e", std::process::id()));
        let listener = Listener::bind(&path).unwrap();
        let _deaf = Stream::connect(&path).unwrap();
        let mut answering = listener.accept().unwrap();
        let asked = Instant::now();
        let limit = Duration::from_millis(200);

        let error = send(&mut answering, &vec![0; 16 << 20], asked + limit).unwrap_err();

        assert_eq!(error.kind(), io::ErrorKind::TimedOut);
        assert!(asked.elapsed() < limit * 20);
    }

    #[test]
    fn an_answer_that_takes_long_holds_up_no_other() {
        let served = Served::new("b");
        let mut slow = served.connect();
        slow.write_all(b"GET /slow HTTP/1.1\r\n\r\n").unwrap();

        let answer = served.ask("GET /quick HTTP/1.1\r\n\r\n");

        assert!(answer.contains(r#""path":"/quick""#), "{answer}");
        served.release.send(()).unwrap();
        assert!(read_all(slow).contains(r#""path":"/slow""#));
    }

    #[test]
    fn what_is_too_large_or_no_request_is_refused() {
        let served = Served::new("c");
        let status = |request: &str| served.ask(request)[9..12].to_owned();

        let long = format!("GET /{} HTTP/1.1\r\n\r\n", "a".repeat(HEAD_BYTES));
        assert_eq!(status(&long), "431");
        let large = format!(
            "PUT / HTTP/1.1\r\nContent-Length: {}\r\n\r\n",
            BODY_BYTES + 1
        );
        assert_eq!(status(&large), "413");
        assert_eq!(
            status("PUT / HTTP/1.1\r\nTransfer-Encoding: chunked\r\n\r\n"),
            "501"
        );
        assert_eq!(status("PUT / HTTP/1.1\r\nContent-Length: x\r\n\r\n"), "400");
        assert_eq!(status("nonsense\r\n\r\n"), "400");
    }

    #[test]
    fn past_the_limit_a_connection_is_closed_at_once() {
        let served = Served::new("d");
        let waiting: Vec<_> = (0..CONNECTIONS)
            .map(|_| {
                let mut stream = served.connect();
                stream.write_all(b"GET /slow HTTP/1.1\r\n\r\n").unwrap();
                served.entered.recv_timeout(TRANSFER).unwrap();
                stream
            })
            .collect();
        let mut over = served.connect();
        over.set_timeout(Some(Duration::from_secs(1))).unwrap();
        let mut answer = Vec::new();
        let closed = over.read_to_end(&mut answer);

        for _ in &waiting {
            served.release.send(()).unwrap();
        }
        for stream in waiting {
            assert!(read_all(stream).starts_with("HTTP/1.1 200"));
        }
        closed.expect("the extra connection must close before its transfer deadline");
        assert!(answer.is_empty());
    }
}
