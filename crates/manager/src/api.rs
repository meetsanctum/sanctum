//! What the manager answers the core. It runs no services or updates, and says
//! so: each answer is in the shape the core checks it against. A request not
//! named here answers 404.

use std::sync::Arc;
use std::time::Instant;

use sanctum_platform::{clock, host};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::apps::{self, AppId, Kept};
use crate::audit::Audit;
use crate::certificate::{Authority, Names, Now, Refusal};
use crate::discovery::{Claimed, Discovery};
use crate::say;
use crate::server::{Request, Response};
use crate::starts::Starts;

/// There is nothing newer to go to: it runs what was built from source.
const CHANNEL: &str = "dev";

/// What the answers are made of.
pub struct Facts {
    /// The id apps paired with this Sanctum know it by.
    pub host_id: String,
    pub started: Instant,
    pub authority: Authority,
    pub starts: Starts,
    pub audit: Arc<Audit>,
    /// What the core reports of the home.
    pub claimed: Claimed,
    /// The home's network, unless the manager is told to leave it alone.
    pub discovery: Option<Arc<Discovery>>,
}

pub fn answer(facts: &Facts, request: &Request) -> Response {
    let path: Vec<&str> = request.path.split('/').skip(1).collect();
    match (request.method.as_str(), path.as_slice()) {
        ("GET", ["api", "health"]) => Response::ok(json!({
            "service": "manager",
            "status": "ok",
            "version": env!("CARGO_PKG_VERSION"),
            "uptimeSeconds": facts.started.elapsed().as_secs(),
        })),
        ("GET", ["api", "capabilities"]) => Response::ok(json!({
            "appContainers": true,
            "memoryLimits": true,
            "discovery": facts.discovery.is_some(),
            "lan": true,
            "portRanges": true,
            "deletesData": true,
            "reserves": false,
        })),
        ("GET", ["api", "host"]) => Response::ok(json!({ "id": facts.host_id })),
        ("GET", ["api", "host", "status"]) => Response::ok(status()),
        ("GET", ["api", "host", "history"]) => Response::ok(json!({ "points": [] })),
        ("GET", ["api", "host", "writeout"]) => {
            Response::error(503, "This manager reports no writeout")
        }
        ("POST", ["api", "host", "restart" | "shutdown"]) => Response::error(
            409,
            "This Sanctum doesn't restart or shut down the computer",
        ),
        ("GET", ["api", "host", "space"]) | ("POST", ["api", "host", "space", "free"]) => {
            Response::error(503, "This manager frees no space")
        }
        ("GET", ["api", "clock"]) => Response::ok(json!({ "synchronised": clock::synchronised() })),
        ("POST", ["api", "certificate"]) => sign(facts, &request.body),
        ("GET", ["api", "certificate", "ca"]) => {
            Response::ok(json!({ "certificate": facts.authority.certificate() }))
        }
        ("GET", ["api", "audit"]) => match after(&request.query) {
            Some(after) => Response::ok(facts.audit.after(after)),
            None => Response::error(400, "Invalid audit request"),
        },
        ("GET", ["api", "discovery"]) => match &facts.discovery {
            Some(discovery) => discovery.sightings(&request.query),
            None => Response::error(503, "This manager doesn't look for devices"),
        },
        ("PUT", ["api", "claimed"]) => {
            let reset = || facts.authority.replace(Now::read());
            facts
                .claimed
                .put(facts.discovery.as_deref(), reset, &request.body)
        }
        ("PUT", ["api", "displays"]) => Response::json(
            503,
            json!({ "error": "This host serves no wall displays", "code": "unavailable" }),
        ),
        ("GET", ["api", "update"]) => Response::ok(json!({
            "channel": CHANNEL,
            "update": null,
            "download": null,
        })),
        ("GET", ["api", "update", "versions"]) => {
            Response::ok(json!({ "channel": CHANNEL, "versions": [] }))
        }
        ("POST", ["api", "update"]) => Response::error(503, "This manager installs no updates"),

        // No service runs, so there is nothing for anyone to let go of.
        ("GET", ["api", "services"]) => Response::ok(json!({ "services": [] })),
        ("GET", ["api", "services", "zigbee2mqtt", "coordinator"]) => {
            Response::ok(json!({ "candidates": [] }))
        }
        ("DELETE", ["api", "services", _, "apps", _])
        | ("DELETE", ["api", "services", _, "core" | "data"]) => Response::empty(),
        (_, ["api", "services", ..]) => Response::error(404, "No such service"),

        ("GET", ["api", "apps", "staged"]) => Response::ok(facts.starts.staged()),
        ("GET", ["api", "apps", "containers"]) => Response::ok(facts.starts.list()),
        (method, ["api", "apps", id, "container"]) => with_app(id, |app| match method {
            "GET" => Response::ok(facts.starts.state(app)),
            "PUT" => facts.starts.start(app, &request.body),
            "DELETE" => facts.starts.remove(app),
            _ => Response::error(404, "There is no such request"),
        }),
        ("POST", ["api", "apps", id, "container", "stop"]) => {
            with_app(id, |app| facts.starts.stop(app, &request.body))
        }
        ("PUT", ["api", "apps", id, "container", "lan"]) => {
            with_app(id, |app| facts.starts.reach(app, &request.body))
        }

        // Nothing is being updated, and there is nothing to go back to: the
        // core starts a new build on its data as it is.
        ("POST", ["api", "apps", _, "update"]) => Response::json(
            409,
            json!({ "error": "This manager keeps no copies of apps", "code": "no_copies" }),
        ),
        ("GET", ["api", "apps", "updates"]) => Response::ok(json!({ "updates": {} })),
        ("GET", ["api", "apps", _, "update", "kept"]) => Response::ok(json!({ "kept": null })),
        ("GET", ["api", "apps", id, "usage"]) => with_app(id, |app| {
            Response::ok(apps::usage(&facts.starts.handle, &facts.starts.data, app))
        }),
        ("DELETE", ["api", "apps", id, "data"]) => with_app(id, |app| delete_data(facts, app)),
        (_, ["api", "apps", ..]) => Response::error(
            503,
            "This manager keeps no copies of apps and no room for them",
        ),

        _ => Response::error(404, "There is no such request"),
    }
}

/// Signs the public key a request holds.
fn sign(facts: &Facts, body: &[u8]) -> Response {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Asked {
        public_key: String,
    }
    let Ok(asked) = serde_json::from_slice::<Asked>(body) else {
        return Response::error(400, "Invalid certificate request");
    };
    let signed = facts
        .authority
        .sign(&asked.public_key, &Names::of_host(), Now::read());
    match signed {
        Ok(issued) => Response::ok(json!(issued)),
        Err(Refusal::Key) => Response::error(400, "Not a P-256 public key"),
        Err(Refusal::Failed(error)) => {
            say!("couldn't sign the core's certificate: {error}");
            Response::error(500, "The certificate couldn't be signed")
        }
    }
}

/// The number after which entries are asked for: all of them unless it says.
fn after(query: &str) -> Option<u64> {
    let mut fields = query.split('&').filter_map(|field| field.split_once('='));
    match fields.find(|(name, _)| *name == "after") {
        Some((_, "")) | None => Some(0),
        Some((_, number)) => number.parse().ok(),
    }
}

fn with_app(id: &str, answer: impl FnOnce(&AppId) -> Response) -> Response {
    match AppId::parse(id) {
        Some(app) => answer(&app),
        None => Response::error(400, "That isn't an app's id"),
    }
}

fn delete_data(facts: &Facts, app: &AppId) -> Response {
    match apps::delete_data(&facts.starts, app) {
        Ok(()) => Response::empty(),
        Err(Kept::Running) => Response::error(409, "The app is running"),
        Err(Kept::Busy) => Response::error(503, "Another request about the app isn't done"),
        Err(Kept::Failed(error)) => {
            say!("couldn't delete the data of {}: {error}", app.as_str());
            Response::error(503, "The app's data couldn't be deleted")
        }
    }
}

/// The computer, as far as the manager reads it.
fn status() -> Value {
    json!({
        "channel": CHANNEL,
        "model": null,
        "os": host::system(),
        "architecture": std::env::consts::ARCH,
        "uptimeSeconds": null,
        "hostname": host::name(),
        "memory": null,
        "storage": null,
        "processor": {
            "cores": std::thread::available_parallelism().map_or(1, usize::from),
            "usage": null,
            "mhz": null,
            "celsius": null,
        },
        "power": null,
        "network": null,
        "clock": clock::synchronised(),
        "services": [],
    })
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::time::Duration;

    use super::*;

    fn ask(method: &str, path: &str) -> Response {
        static FOLDERS: AtomicU32 = AtomicU32::new(0);
        let next = FOLDERS.fetch_add(1, Ordering::Relaxed);
        let folder = std::env::temp_dir().join(format!("sm-api-{}-{next}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let host_id = "6b0f6f4e-2a52-4f8e-9a51-1d1d1f6e6e73";
        let audit = Arc::new(Audit::open(folder.join("audit.json")).unwrap());
        let facts = Facts {
            host_id: host_id.into(),
            started: Instant::now() - Duration::from_secs(3),
            authority: Authority::open(&folder, host_id, Now::read()).unwrap(),
            starts: Starts::of_nobody(&folder, Arc::clone(&audit)),
            audit,
            claimed: Claimed::new(folder.join("manager.json")),
            discovery: None,
        };
        let (path, query) = path.split_once('?').unwrap_or((path, ""));
        let response = answer(
            &facts,
            &Request {
                method: method.into(),
                path: path.into(),
                query: query.into(),
                body: Vec::new(),
            },
        );
        std::fs::remove_dir_all(folder).unwrap();
        response
    }

    fn body(response: Response) -> Value {
        assert_eq!(response.status, 200);
        serde_json::from_str(&response.body.unwrap()).unwrap()
    }

    #[test]
    fn health_names_the_manager_and_its_uptime() {
        let health = body(ask("GET", "/api/health"));
        assert_eq!(health["service"], "manager");
        assert_eq!(health["status"], "ok");
        assert_eq!(health["version"], env!("CARGO_PKG_VERSION"));
        assert!(health["uptimeSeconds"].as_u64().unwrap() >= 3);
    }

    #[test]
    fn the_host_id_and_capabilities_have_the_shapes_the_core_reads() {
        assert_eq!(
            body(ask("GET", "/api/host")),
            json!({ "id": "6b0f6f4e-2a52-4f8e-9a51-1d1d1f6e6e73" })
        );
        assert_eq!(
            body(ask("GET", "/api/capabilities")),
            json!({
                "appContainers": true,
                "memoryLimits": true,
                "discovery": false,
                "lan": true,
                "portRanges": true,
                "deletesData": true,
                "reserves": false,
            })
        );
    }

    #[test]
    fn status_includes_the_readings_and_explicit_nulls_the_core_reads() {
        let status = body(ask("GET", "/api/host/status"));
        for key in ["os", "hostname"] {
            assert!(status[key].is_string() || status[key].is_null(), "{key}");
        }
        assert_eq!(status["architecture"], std::env::consts::ARCH);
        assert!(status["processor"]["cores"].as_u64().unwrap() > 0);
        assert_eq!(
            status,
            json!({
                "channel": "dev",
                "model": null,
                "os": status["os"],
                "architecture": status["architecture"],
                "uptimeSeconds": null,
                "hostname": status["hostname"],
                "memory": null,
                "storage": null,
                "processor": {
                    "cores": status["processor"]["cores"],
                    "usage": null,
                    "mhz": null,
                    "celsius": null,
                },
                "power": null,
                "network": null,
                "clock": status["clock"],
                "services": [],
            })
        );
    }

    #[test]
    fn the_clock_the_ca_and_the_audit_have_the_shapes_the_core_reads() {
        assert_eq!(
            body(ask("GET", "/api/clock")),
            json!({ "synchronised": clock::synchronised() })
        );
        let ca = body(ask("GET", "/api/certificate/ca"));
        assert!(ca["certificate"].is_string());
        let audit = body(ask("GET", "/api/audit?after=7"));
        assert_eq!(audit["entries"], json!([]));
        assert!(!audit["audit"].as_str().unwrap().is_empty());
        // Nobody runs it here, nor keeps anything of it.
        assert_eq!(
            body(ask("GET", "/api/apps/sanctum.example/usage")),
            json!({ "memoryBytes": null, "processor": null, "dataBytes": null })
        );
    }

    #[test]
    fn empty_catalogs_and_updates_are_returned_in_their_envelopes() {
        for (path, expected) in [
            ("/api/host/history", json!({ "points": [] })),
            (
                "/api/update",
                json!({ "channel": "dev", "update": null, "download": null }),
            ),
            (
                "/api/update/versions",
                json!({ "channel": "dev", "versions": [] }),
            ),
            ("/api/services", json!({ "services": [] })),
            (
                "/api/services/zigbee2mqtt/coordinator",
                json!({ "candidates": [] }),
            ),
            ("/api/apps/staged", json!({ "apps": {} })),
            ("/api/apps/containers", json!({ "containers": [] })),
            ("/api/apps/updates", json!({ "updates": {} })),
            (
                "/api/apps/sanctum.example/update/kept",
                json!({ "kept": null }),
            ),
        ] {
            assert_eq!(body(ask("GET", path)), expected, "{path}");
        }
        for path in [
            "/api/services/mosquitto/apps/sanctum.example",
            "/api/services/mosquitto/core",
            "/api/services/mosquitto/data",
        ] {
            assert_eq!(ask("DELETE", path), Response::empty());
        }
    }

    #[test]
    fn unsupported_operations_return_the_status_and_error_the_core_reads() {
        for (method, path, status) in [
            ("GET", "/api/host/writeout", 503),
            ("POST", "/api/host/restart", 409),
            ("POST", "/api/host/shutdown", 409),
            ("GET", "/api/host/space", 503),
            ("POST", "/api/host/space/free", 503),
            ("PUT", "/api/displays", 503),
            ("GET", "/api/discovery", 503),
            ("PUT", "/api/claimed", 400),
            ("POST", "/api/update", 503),
            ("PUT", "/api/services/mosquitto", 404),
            ("PUT", "/api/apps/sanctum.example/container", 400),
            ("PUT", "/api/apps/sanctum.example/container/lan", 400),
            ("POST", "/api/apps/sanctum.example/container", 404),
            ("GET", "/api/apps/Sanctum.Example/container", 400),
            ("POST", "/api/apps/capacity", 503),
            ("POST", "/api/apps/sanctum.example/reservation", 503),
            ("POST", "/api/apps/sanctum.example/update", 409),
            ("POST", "/api/certificate", 400),
            ("GET", "/api/audit?after=x", 400),
            ("GET", "/api/apps/Sanctum.Example/usage", 400),
            ("DELETE", "/api/apps/../data", 400),
            ("DELETE", "/api/apps/%2e%2e/data", 400),
            ("DELETE", "/api/apps/sanctum.example/../../core/data", 503),
            ("POST", "/api/host", 404),
            ("GET", "/api/unknown", 404),
        ] {
            let response = ask(method, path);
            assert_eq!(response.status, status, "{method} {path}");
            let body: Value = serde_json::from_str(&response.body.unwrap()).unwrap();
            assert!(!body["error"].as_str().unwrap().is_empty(), "{path}");
            if path == "/api/displays" {
                assert_eq!(body["code"], "unavailable");
            }
            if path.ends_with("/update") && method == "POST" && path.contains("apps") {
                assert_eq!(body["code"], "no_copies");
            }
        }
    }
}
