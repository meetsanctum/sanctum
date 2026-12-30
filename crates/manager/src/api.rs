//! What the manager answers the core. It runs no containers, services or
//! updates, and says so: each answer is in the shape the core checks it
//! against. A request not named here answers 404.

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;

use sanctum_platform::host;
use serde_json::{Value, json};

use crate::discovery::{self, Discovery};
use crate::server::{Request, Response};

/// There is nothing newer to go to: it runs what was built from source.
const CHANNEL: &str = "dev";

/// What the answers are made of.
pub struct Facts {
    /// The id apps paired with this Sanctum know it by.
    pub host_id: String,
    pub started: Instant,
    /// The manager's own file.
    pub state_file: PathBuf,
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
            "appContainers": false,
            "memoryLimits": false,
            "discovery": facts.discovery.is_some(),
            "lan": false,
            "portRanges": false,
            "deletesData": false,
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
        ("GET", ["api", "discovery"]) => match &facts.discovery {
            Some(discovery) => discovery.sightings(&request.query),
            None => Response::error(503, "This manager doesn't look for devices"),
        },
        ("PUT", ["api", "claimed"]) => {
            discovery::claimed(&facts.state_file, facts.discovery.as_deref(), &request.body)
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

        // Nothing is staged or being updated, and there is nothing to go back
        // to.
        ("GET", ["api", "apps", "staged"]) => Response::ok(json!({ "apps": {} })),
        ("GET", ["api", "apps", "updates"]) => Response::ok(json!({ "updates": {} })),
        ("GET", ["api", "apps", _, "update", "kept"]) => Response::ok(json!({ "kept": null })),
        (_, ["api", "apps", ..]) => Response::error(503, "This manager runs no apps"),

        _ => Response::error(404, "There is no such request"),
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
        "clock": null,
        "services": [],
    })
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::*;

    fn ask(method: &str, path: &str) -> Response {
        answer(
            &Facts {
                host_id: "6b0f6f4e-2a52-4f8e-9a51-1d1d1f6e6e73".into(),
                started: Instant::now() - Duration::from_secs(3),
                // Never written: no test here reports anything it takes.
                state_file: PathBuf::new(),
                discovery: None,
            },
            &Request {
                method: method.into(),
                path: path.into(),
                query: String::new(),
                body: Vec::new(),
            },
        )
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
                "appContainers": false,
                "memoryLimits": false,
                "discovery": false,
                "lan": false,
                "portRanges": false,
                "deletesData": false,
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
                "clock": null,
                "services": [],
            })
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
            ("PUT", "/api/apps/sanctum.example/container", 503),
            ("POST", "/api/certificate", 404),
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
        }
    }
}
