use std::thread;

use super::*;

#[test]
fn usage_is_reported_during_a_turn_until_the_test_stops_it() {
    struct Folder(std::path::PathBuf);

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    let folder = Folder(std::env::temp_dir().join(format!("sb-usage-{}", std::process::id())));
    fs::create_dir_all(folder.0.join("dist")).unwrap();
    fs::write(folder.0.join("dist/box.js"), "for (;;);").unwrap();
    fs::write(
        folder.0.join("sanctum-app.json"),
        r#"{"id":"sanctum.example","version":"1.0.0"}"#,
    )
    .unwrap();
    let engine = Engine::load().unwrap();
    let usage = Arc::new(Usage::default());
    let inbox = Arc::new(Inbox::default());
    let (output, writing) = Output::start(io::sink()).unwrap();

    thread::scope(|scope| {
        let working = scope.spawn(|| {
            let around = Around {
                inbox: Arc::clone(&inbox),
                connections: Arc::default(),
                usage: Arc::clone(&usage),
            };
            let mut sealed = Sealed::new(
                &engine,
                Start {
                    id: "sanctum.example".into(),
                    package: folder.0.clone(),
                    core: folder.0.join("core"),
                    memory_mb: 64,
                },
                &output,
                &around,
            )
            .unwrap();
            let (initialize, start) = (sealed.initialize.clone(), sealed.start.clone());
            let bundle = std::mem::take(&mut sealed.bundle);
            let length = bundle.len() as u32;
            sealed.store.data_mut().answer = bundle;
            // The test ends this turn after observing it; this deadline only
            // bounds a broken stop so the worker cannot outlive the test.
            sealed.turn(Duration::from_secs(60), |store| {
                initialize.call(&mut *store, ())?;
                start.call(store, length)
            })
        });
        let until = Instant::now() + Duration::from_secs(19);
        let reading = loop {
            let reading = usage.read();
            if reading.1 >= 200 || working.is_finished() || Instant::now() >= until {
                break reading;
            }
            thread::sleep(Duration::from_millis(20));
        };
        let still_working = !working.is_finished();
        // Release the worker before asserting, including on a failed reading.
        inbox.stop(Duration::ZERO);
        let ended = working.join().unwrap().unwrap_err();

        assert!(still_working);
        assert!(reading.0 > 0 && reading.1 >= 200, "{reading:?}");
        assert_eq!(ended.reason, Ending::stopped_late().reason);
    });
    drop(output);
    writing.join().unwrap();
}
