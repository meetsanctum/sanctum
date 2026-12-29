//! What the manager answers the core. It runs no containers, services or
//! updates, and says so: each answer is in the shape the core checks it
//! against. A request not named here answers 404.

use std::time::Instant;

use sanctum_platform::host;
use serde_json::{Value, json};

use crate::server::{Request, Response};

/// There is nothing newer to go to: it runs what was built from source.
const CHANNEL: &str = "dev";

/// What the answers are made of.
pub struct Facts {
    /// The id apps paired with this Sanctum know it by.
    pub host_id: String,
    pub started: Instant,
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
            "discovery": false,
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
