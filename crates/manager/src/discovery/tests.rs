use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{self, Sender};
use std::thread;
use std::time::Instant;

use super::*;

const SOON: Duration = Duration::from_secs(10);
const HOME: &str = "test-home-0001";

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
        r#"{"after":"run:1","full":true,"found":[],"lost":[]}"#.into()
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
        let said = Arc::new(Mutex::new(Vec::new()));
        let log: Log = {
            let said = Arc::clone(&said);
            Arc::new(move |line: &str| said.lock().unwrap().push(line.to_owned()))
        };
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
        let deadline = Instant::now() + SOON;
        while self.discovery.shared.lock().network.is_none() {
            assert!(Instant::now() < deadline, "the network was not taken");
            thread::sleep(Duration::from_millis(1));
        }
    }

    fn report(&self, state_file: &Path, claimed: bool) -> u16 {
        let body = json!({ "claimed": claimed, "homeId": HOME }).to_string();
        super::claimed(state_file, Some(&*self.discovery), body.as_bytes()).status
    }

    fn ask(&self, query: &str) -> thread::JoinHandle<Response> {
        let discovery = Arc::clone(&self.discovery);
        let query = query.to_owned();
        thread::spawn(move || discovery.sightings(&query))
    }

    fn wait_for_asking(&self, count: usize) {
        let deadline = Instant::now() + SOON;
        while self.discovery.shared.lock().asking != count {
            assert!(Instant::now() < deadline, "not {count} asking");
            thread::sleep(Duration::from_millis(1));
        }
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

    assert_eq!(body(waiting.join().unwrap())["after"], "run:1");
    assert_eq!(
        *tried.told.reports.lock().unwrap(),
        [(true, Some(HOME.to_owned()))]
    );
    assert_eq!(
        *tried.told.asked.lock().unwrap(),
        [(Some("not-yet".to_owned()), vec!["_hap._tcp".to_owned()])]
    );
    let deadline = Instant::now() + SOON;
    while tried.said.lock().unwrap().len() < 2 && Instant::now() < deadline {
        thread::sleep(Duration::from_millis(1));
    }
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
fn a_report_that_cant_be_taken_or_kept_is_refused() {
    let file = StateFile::new();
    let report =
        |file: &Path, body: &str| super::claimed::<Fake>(file, None, body.as_bytes()).status;
    for body in [
        "",
        "claimed",
        r#"{"claimed": true}"#,
        r#"{"homeId": "test-home-0001"}"#,
        r#"{"claimed": "yes", "homeId": "test-home-0001"}"#,
        r#"{"claimed": true, "homeId": "short"}"#,
        r#"{"claimed": true, "homeId": "test home 0001"}"#,
    ] {
        assert_eq!(report(&file.0, body), 400, "{body}");
    }
    assert!(!file.0.exists());

    let nowhere = file.0.join("manager.json");
    fs::write(&file.0, "{}").unwrap();
    let body = r#"{"claimed": false, "homeId": "test-home-0001"}"#;
    assert_eq!(report(&nowhere, body), 503);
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
