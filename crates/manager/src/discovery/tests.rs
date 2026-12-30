use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{self, Sender};
use std::thread;
use std::time::Instant;

use super::*;

const SOON: Duration = Duration::from_secs(10);
const HOME: &str = "test-home-0001";
/// What the stand-in network answers: one device found.
const ANSWER: &str = concat!(
    r#"{"after":"run:1","full":true,"found":[{"service":"_hap._tcp","name":"A device","#,
    r#""host":"device.local","addresses":["192.0.2.7"],"port":80,"txt":{"id":"1"}}],"lost":[]}"#,
);

/// What a stand-in for the home's network was asked and told.
#[derive(Default)]
struct Told {
    asked: Mutex<Vec<(Option<String>, Vec<String>)>>,
    reports: Mutex<Vec<(bool, Option<String>)>>,
    stopped: AtomicBool,
}

struct Fake(Arc<Told>);

impl Looking for Fake {
    fn answer(&self, after: Option<&str>, services: &[String]) -> String {
        let question = (after.map(str::to_owned), services.to_vec());
        self.0.asked.lock().unwrap().push(question);
        ANSWER.into()
    }

    fn report(&self, claimed: bool, home_id: Option<&str>) {
        let report = (claimed, home_id.map(str::to_owned));
        self.0.reports.lock().unwrap().push(report);
    }

    fn stop(&self) {
        self.0.stopped.store(true, Ordering::SeqCst);
    }
}

/// The manager's own file, in a folder of its own, removed when dropped.
struct StateFile(PathBuf);

impl StateFile {
    fn new() -> Self {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let next = NEXT.fetch_add(1, Ordering::Relaxed);
        let folder = std::env::temp_dir().join(format!("smd{}-{next}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        Self(folder.join("manager.json"))
    }
}

impl Drop for StateFile {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(self.0.parent().unwrap());
    }
}

/// A log, and the lines said to it.
fn listening() -> (Log, Arc<Mutex<Vec<String>>>) {
    let said = Arc::new(Mutex::new(Vec::new()));
    let lines = Arc::clone(&said);
    let log: Log = Arc::new(move |line: &str| lines.lock().unwrap().push(line.to_owned()));
    (log, said)
}

/// For a report that resets nothing.
fn no_reset() -> io::Result<()> {
    Ok(())
}

fn wait_until(what: &str, is: impl Fn() -> bool) {
    let deadline = Instant::now() + SOON;
    while !is() {
        assert!(Instant::now() < deadline, "{what}");
        thread::sleep(Duration::from_millis(1));
    }
}

/// A discovery whose network the test hands over, or refuses, each time it is
/// tried.
struct Tried {
    discovery: Arc<Discovery<Fake>>,
    /// Whether the next try gets the network.
    next: Sender<bool>,
    /// What each try was given to announce of the home.
    tries: mpsc::Receiver<(bool, Option<String>)>,
    told: Arc<Told>,
    said: Arc<Mutex<Vec<String>>>,
}

impl Tried {
    fn new(state_file: &Path) -> Self {
        let (log, said) = listening();
        let discovery = Discovery::new(state::home(state_file).unwrap(), log);
        let (next, outcomes) = mpsc::channel();
        let (tried, tries) = mpsc::channel();
        let told = Arc::new(Told::default());
        let network = Arc::clone(&told);
        let wait = Duration::from_millis(1);
        discovery
            .start(wait, wait, move |claimed, home_id| {
                let _ = tried.send((claimed, home_id.map(str::to_owned)));
                match outcomes.recv() {
                    Ok(true) => Ok(Fake(Arc::clone(&network))),
                    _ => Err("the port is taken".into()),
                }
            })
            .unwrap();
        Self {
            discovery: Arc::new(discovery),
            next,
            tries,
            told,
            said,
        }
    }

    fn tried(&self) -> (bool, Option<String>) {
        self.tries.recv_timeout(SOON).expect("it was not tried")
    }

    /// Hands the network over and waits until it is taken.
    fn hand_over(&self) {
        self.next.send(true).unwrap();
        wait_until("the network was not taken", || {
            self.discovery.shared.lock().network.is_some()
        });
    }

    fn report(&self, state_file: &Path, claimed: bool) -> u16 {
        let body = json!({ "claimed": claimed, "homeId": HOME }).to_string();
        Claimed::new(state_file.into())
            .put(Some(&*self.discovery), no_reset, body.as_bytes())
            .status
    }

    fn ask(&self, query: &str) -> thread::JoinHandle<Response> {
        let discovery = Arc::clone(&self.discovery);
        let query = query.to_owned();
        thread::spawn(move || discovery.sightings(&query))
    }

    fn wait_for_asking(&self, count: usize) {
        wait_until("not as many asking", || {
            self.discovery.shared.lock().asking == count
        });
    }

    /// Stops, while a try may be waiting to hear how it went.
    fn stop(self) {
        drop(self.next);
        self.discovery.stop();
    }
}

fn body(response: Response) -> Value {
    assert_eq!(response.status, 200);
    serde_json::from_str(&response.body.unwrap()).unwrap()
}

#[test]
fn dropping_discovery_wakes_and_joins_a_failed_start() {
    let discovery = Discovery::<Fake>::new((false, None), Arc::new(|_| {}));
    let shared = Arc::downgrade(&discovery.shared);
    let (tried, tries) = mpsc::channel();
    discovery
        .start(SOON * 3, SOON * 3, move |_, _| {
            let _ = tried.send(());
            Err("the port is taken".into())
        })
        .unwrap();
    tries.recv_timeout(SOON).unwrap();

    let stopping = Instant::now();
    drop(discovery);

    assert!(stopping.elapsed() < Duration::from_secs(1));
    assert!(
        shared.upgrade().is_none(),
        "the retry thread is still alive"
    );
}

#[test]
fn dropping_discovery_stops_the_network() {
    let file = StateFile::new();
    let tried = Tried::new(&file.0);
    tried.tried();
    tried.hand_over();
    let told = Arc::clone(&tried.told);

    drop(tried);

    assert!(told.stopped.load(Ordering::SeqCst));
}

#[test]
fn it_tries_until_the_network_is_there_and_says_why_once() {
    let file = StateFile::new();
    let tried = Tried::new(&file.0);
    assert_eq!(tried.tried(), (false, None));
    for _ in 0..3 {
        tried.next.send(false).unwrap();
        tried.tried();
    }
    // Nothing is found meanwhile, and whoever knows that waits.
    assert_eq!(
        body(tried.discovery.sightings("services=_hap._tcp")),
        json!({ "after": "not-yet", "full": true, "found": [], "lost": [] })
    );
    let waiting = tried.ask("services=_hap._tcp&after=not-yet");
    tried.wait_for_asking(1);
    // Reported while the next try was under way.
    assert_eq!(tried.report(&file.0, true), 204);

    tried.hand_over();

    // What the network found reaches the core as the network wrote it.
    assert_eq!(waiting.join().unwrap().body.as_deref(), Some(ANSWER));
    assert_eq!(
        *tried.told.reports.lock().unwrap(),
        [(true, Some(HOME.to_owned()))]
    );
    assert_eq!(
        *tried.told.asked.lock().unwrap(),
        [(Some("not-yet".to_owned()), vec!["_hap._tcp".to_owned()])]
    );
    wait_until("it did not say it started", || {
        tried.said.lock().unwrap().len() == 2
    });
    assert_eq!(
        *tried.said.lock().unwrap(),
        [
            "mDNS: can't start, trying again until it does: the port is taken",
            "mDNS: started"
        ]
    );
    let told = Arc::clone(&tried.told);
    tried.stop();
    assert!(told.stopped.load(Ordering::SeqCst));
}

#[test]
fn a_panic_while_the_network_starts_is_a_failed_start() {
    let (log, said) = listening();
    let discovery = Discovery::<Fake>::new((false, None), log);
    let wait = Duration::from_millis(1);
    let mut tries = 0;

    discovery
        .start(wait, wait, move |_, _| {
            tries += 1;
            assert!(tries > 2, "on purpose");
            Ok(Fake(Arc::default()))
        })
        .unwrap();

    wait_until("it was not tried again", || said.lock().unwrap().len() == 2);
    assert!(discovery.shared.lock().network.is_some());
    assert_eq!(
        *said.lock().unwrap(),
        [
            "mDNS: can't start, trying again until it does: starting it panicked",
            "mDNS: started"
        ]
    );
}

#[test]
fn what_the_core_reports_is_kept_and_announced_after_a_restart() {
    let file = StateFile::new();
    let first = Tried::new(&file.0);
    first.tried();
    first.hand_over();
    assert!(first.said.lock().unwrap().is_empty());

    assert_eq!(first.report(&file.0, true), 204);

    assert_eq!(
        first.told.reports.lock().unwrap().last().unwrap(),
        &(true, Some(HOME.to_owned()))
    );
    first.stop();
    let again = Tried::new(&file.0);
    assert_eq!(again.tried(), (true, Some(HOME.to_owned())));
    again.stop();
}

#[test]
fn questions_past_the_few_that_may_wait_are_turned_away() {
    let file = StateFile::new();
    let tried = Tried::new(&file.0);
    tried.tried();
    let waiting: Vec<_> = (0..ASKING).map(|_| tried.ask("after=not-yet")).collect();
    tried.wait_for_asking(ASKING);

    assert_eq!(tried.discovery.sightings("after=not-yet").status, 503);

    let discovery = Arc::clone(&tried.discovery);
    tried.stop();
    for waiting in waiting {
        assert_eq!(body(waiting.join().unwrap())["after"], "not-yet");
    }
    assert_eq!(discovery.sightings("").status, 503);
    assert_eq!(discovery.shared.lock().asking, 0);
}

#[test]
fn a_report_that_cant_be_taken_is_refused() {
    let file = StateFile::new();
    let claimed = Claimed::new(file.0.clone());
    for body in [
        "",
        "claimed",
        r#"{"claimed": true}"#,
        r#"{"homeId": "test-home-0001"}"#,
        r#"{"claimed": "yes", "homeId": "test-home-0001"}"#,
        r#"{"claimed": true, "homeId": "short"}"#,
        r#"{"claimed": true, "homeId": "test home 0001"}"#,
    ] {
        let status = claimed.put::<Fake>(None, no_reset, body.as_bytes()).status;
        assert_eq!(status, 400, "{body}");
    }
    assert!(!file.0.exists());
}

#[test]
fn a_report_that_cant_be_kept_is_refused_and_said_once_until_one_is() {
    let file = StateFile::new();
    // A file where the folder of the manager's file should be.
    let folder = file.0.with_file_name("in-the-way");
    fs::write(&folder, "").unwrap();
    let (log, said) = listening();
    let claimed = Claimed {
        log,
        ..Claimed::new(folder.join("manager.json"))
    };
    let body = r#"{"claimed": false, "homeId": "test-home-0001"}"#;
    let put = || claimed.put::<Fake>(None, no_reset, body.as_bytes()).status;

    assert_eq!([put(), put()], [503, 503]);
    fs::remove_file(&folder).unwrap();
    fs::create_dir(&folder).unwrap();
    assert_eq!([put(), put()], [204, 204]);

    let said = said.lock().unwrap();
    assert_eq!(said.len(), 2, "{said:?}");
    assert!(
        said[0].starts_with("can't keep what the core reports of the home: "),
        "{said:?}"
    );
    assert_eq!(said[1], "what the core reports of the home is kept again");
}

#[test]
fn a_question_is_read_as_the_core_writes_it() {
    let asked = |query: &str| question(query);
    assert_eq!(
        asked("after=ab-1%3A4&services=_hap._tcp%2C_shelly._tcp"),
        Some((
            Some("ab-1:4".into()),
            vec!["_hap._tcp".into(), "_shelly._tcp".into()]
        ))
    );
    assert_eq!(asked(""), Some((None, Vec::new())));
    assert_eq!(asked("services=&other=1"), Some((None, Vec::new())));
    let many = |count: usize| format!("services={}", vec!["_hap._tcp"; count].join(","));
    assert!(asked(&many(64)).is_some());
    for refused in [
        many(65),
        "services=_hap._tcp,".into(),
        "services=printer".into(),
        "services=_hap._tcp&services=_hap._tcp".into(),
        format!("after={}", "a".repeat(101)),
    ] {
        assert_eq!(asked(&refused), None, "{refused}");
    }
}

#[test]
fn only_the_home_is_announced_as_sanctum() {
    let home = announcement(SERVICE, "host", 4100, true, Some(HOME));
    assert_eq!((home.name.as_str(), home.port), ("Sanctum", 4100));
    assert_eq!(home.home_id.as_deref(), Some(HOME));
    let trial = announcement("_sanctum-test._tcp", "host", 4100, false, None);
    assert_eq!(trial.name, "Sanctum test");
}
