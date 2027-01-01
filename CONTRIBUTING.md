# Contributing to Sanctum

Thanks for your interest in Sanctum. Bug reports and feature requests are welcome in
[Issues](https://github.com/meetsanctum/sanctum/issues). Sanctum doesn't take
outside pull requests at the moment. Report a security problem privately, as
[SECURITY.md](SECURITY.md) says. Everyone taking part follows the
[code of conduct](CODE_OF_CONDUCT.md).

This guide is for running Sanctum from source and finding your way around the
code. [AGENTS.md](AGENTS.md) holds the rules the code follows, for people and
coding agents alike.

## What you need

- Node.js 24 or newer and pnpm 10 (`corepack enable` picks the version in
  `package.json`).
- Docker, for the development stack and the container tests.
- Rust, installed with [rustup](https://rustup.rs), for `crates/`:
  `rust-toolchain.toml` picks the version.
- Python 3.8 or newer and a `tar` with bzip2 support, for the test suite.
- For a host of your own: a Raspberry Pi 4 or another 64-bit Linux machine
  with Docker, and a Zigbee USB stick that Zigbee2MQTT supports.

## Getting started

```sh
pnpm install
pnpm dev          # the manager and core in Docker, client on :5173, website on :5174, docs on :5175
pnpm dev:seed     # a claimed home: sixty-four fake devices in nine rooms, its sensors changing
pnpm dev:status   # the core's address, and any other stacks
pnpm dev:stop     # stop this worktree's stack
pnpm dev:down     # remove this worktree's stack and its data
```

`pnpm dev` runs a stack for each checkout or worktree, on a port of its own.
Its apps run in containers of their own, as on a host, the fake lights too:
the manager stages each from the worktree's build, and a new build is an
update, so a saved change to an app runs about ten seconds later, with the
app's data copied first.
The client's dev server proxies `/api` to the core. To call the core
cross-origin instead, as the desktop app does, point the client at the core
and allow the client's origin:

```sh
VITE_SANCTUM_CORE_URL=http://127.0.0.1:<port> \
CORE_ALLOWED_ORIGINS=http://localhost:5173 pnpm dev
```

Apps' pages and device pages open in frames the core serves; the client
bundles none of them. The core lets only the origins it allows show its
pages in a frame, so for the dev server's shell start the stack with
`CORE_ALLOWED_ORIGINS=http://localhost:5173`. A saved change to an app's
pages shows in its frame once the stack has staged the new build, about ten
seconds later: the frame opens afresh on the app's new build. A change that
doesn't build leaves the last good pages, and a rebuilt kit is read again.

`pnpm dev` runs the core over plain HTTP, for development only. On a host the
core serves its client API over HTTPS, with a certificate the manager signs as
the host's certificate authority, and the desktop app pins that authority.
Smart speakers fetch one-time announcement audio over a separate plain HTTP
listener on port 4180, restricted to the home's network. To test announcements
on a real speaker, use a Linux host such as a dev host. Docker Desktop forwards
requests through its virtual machine, so the core cannot verify the speaker's
network address. See [Docker Desktop networking](https://docs.docker.com/desktop/features/networking/#how-exposed-ports-work).

Wall displays that can't run the app, such as Shelly's, connect over plain
HTTP on port 4140 while the household has wall displays on. The manager
publishes the port only then, by recreating the core's container, and the core
serves the shell built into its image there, to the home's networks only.
With Home Assistant compatibility on as well, the host also publishes port
8123 onto the display port, where the core answers Home Assistant's
`POST /auth/login_flow`, for displays that open only a Home Assistant address.
A `pnpm dev` stack publishes the display port at its own port plus three, and
Home Assistant's at plus four, serving the client the last `pnpm build` left
in `apps/client/dist`.

The desktop app finds hosts on the network and talks to them cross-origin; see
[apps/desktop](apps/desktop/README.md).

### A wall display

```sh
pnpm dev:display              # pnpm dev, with the client on the network on :8123
pnpm dev:approve ABCD-EFGH    # approve the code the display shows
```

`pnpm dev:display` runs the plain-HTTP development stack and opens the
client's dev server on the Mac's network interfaces. A wall display such as
Shelly's accepts an address in its Home Assistant slot only when it answers
Home Assistant's first sign-in step. The dev server answers that step and
serves the Sanctum client. The core allows the network addresses as origins
so apps' pages can open in frames. Give the display a Network address from
Vite's output, choose the home, then "Everyone at home". Approve its
code with `pnpm dev:approve <code> [name]` after setting up the home with
`pnpm dev:seed`. Anyone on the network can reach the stack over this port
and use the seed's login.

`SANCTUM_DISPLAY_PORT` sets the display port. Give each concurrent
worktree's display mode its own port. Set `SANCTUM_DISPLAY_TOUCHES=true` to
record each gesture's pointer and touch events in the worktree's
`.sanctum-display-touches.jsonl` file.

Set `SANCTUM_DISPLAY_FRAMES=true` to record frame gaps, input that took a
frame or more to show, long animation frames with their longest scripts, and
how often a moving finger reports. The recorder samples the first words of
the screen so you can check which screen the run timed. The timings go to
`.sanctum-display-frames.jsonl` on this Mac. Use the local command line to
change what the display shows and measures:

```sh
pnpm --filter @meetsanctum/client build:display   # the production client, served at /__display/built/
curl -d '{"page":"built","label":"home scroll"}' localhost:8123/__display/control
curl -d '{"blur":false}' localhost:8123/__display/control   # or masks; reload: true loads the page again
node apps/client/dev/display-frames-summary.ts     # one block per page, label and effects, with its screens
```

Choose `dev` for the dev client, `built` for the built client, or `blank` for
a page with just the frame recorder. Build the client before switching to
`built`. The built client uses the same address, so the display keeps its
sign-in.

## Checks

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm format:check
```

The Rust crates have their own checks, which CI runs on macOS, Linux and
Windows:

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

`sanctum` runs a whole home without Docker, the core and the apps that have a
bundle for the box, from a checkout. Build both, then start it with a data
folder of its own, here for this computer alone:

```sh
pnpm build
cargo build --release -p sanctum-manager -p sanctum-box
target/release/sanctum run --node "$(which node)" \
  --core apps/core/dist/index.js --kit packages/ui-sdk/dist/kit \
  --apps catalog/apps --data /tmp/sanctum-home \
  --this-computer-only --no-discovery
```

The core's own client is tested against both programs with
`node --test crates/manager/tests/client.test.mjs`, once the core and the debug
builds of both are there.

A whole home, with the core and the catalog's apps, is tested with
`node --test crates/manager/tests/home/home.test.mjs`, once `pnpm build` and the
debug builds are done. It serves this computer alone, switches pretend lights,
and ends the apps and each program to see them come back.

Use focused runs while iterating, such as `pnpm --filter @meetsanctum/core
test`, then the full set before you finish. After changing an app's actions,
events, settings or widgets, run `pnpm manifest` and commit the regenerated
`sanctum-app.json`.

CI runs `pnpm test:containers` for covered changes. See
[Verification in AGENTS.md](AGENTS.md#verification) for when to run it locally.

The Assistant's behaviour eval asks a real model about 40 requests in the
seeded home and judges what it did. It runs only on demand, never in CI.
Run it before and after changing what the Assistant tells the model:

```sh
SANCTUM_EVAL_SOURCE=computer SANCTUM_EVAL_ADDRESS=192.168.1.40 \
  SANCTUM_EVAL_MODEL=qwen3:8b pnpm --filter @meetsanctum/core eval:assistant
```

`apps/core/eval/assistant.eval.ts` says which models it takes and where it
writes each run, and `assistant-cases.ts` holds the requests.

## How it fits together

```
clients (the shell in the desktop app or a browser)
   │  HTTPS and a WebSocket, only ever to the core
   ▼
core ── hosts the apps, keeps the household's data, checks every request
   │  a local socket
   ▼
manager ── Docker, updates and rollback, backups, certificates, USB and serial
```

- **The core** (`apps/core`) owns what the whole home shares: people,
  places, devices, dashboards, workflows, history and the activity log. It
  hosts the apps and is the only thing clients talk to.
- **Apps** (`catalog/apps/*`) are built with `@meetsanctum/app-sdk`: each
  declares its actions, events, settings and what it provides in a manifest,
  and keeps its data in a SQLite file of its own. Driver apps, such as
  Zigbee, connect devices to the core. `sanctum-app box` bundles a built app
  into `dist/box.js`, which runs in a JavaScript engine that has only the
  calls in `packages/app-sdk/src/box-calls.ts`.
- **The manager** (`apps/manager`) is the only privileged process. It starts
  and updates the core and the services apps ask for (Mosquitto,
  Zigbee2MQTT, Ollama), backs up before each update and rolls back when a new
  version isn't healthy.
- **The shell** (`apps/client`) is the React app behind every screen. Apps'
  pages are built with `@meetsanctum/ui-sdk`, served by the core and shown
  in sandboxed frames, which talk to the shell over a message channel.

## Repository layout

```
apps/core                  the core: modules, app host, client gateway
apps/manager               the privileged process: Docker, updates, backups
apps/client                the React + Vite shell
apps/desktop               the Electron desktop app
apps/website               the landing page and its waitlist
apps/docs                  the documentation site, built by Starlight
packages/app-sdk           defineApp, defineAction, defineEvent, schemas
packages/ui-sdk            what apps' pages import: components, the app client
packages/auth-protocol     Auth's routes, sign-in binding and rules
packages/app-testkit       a fake core for apps' tests, and driver apps' conformance checks
packages/mcp               @meetsanctum/mcp, the connector AI agents reach a home through
packages/typescript-config shared TypeScript settings
catalog/apps/*             Sanctum's apps, driver apps included
assets/brand               the brand's files, under their own licence
crates/box                 the program that runs apps sealed, a JavaScript engine for each
crates/manager             `sanctum`, which runs the core without Docker
crates/platform            local sockets, programs and the data folder, per system, and the box's engine
crates/home-network        finding devices over mDNS and announcing the home
deploy/                    a host's installer and compose file; deploy/dev for development
```

## Driver apps

Driver apps bring devices to the core. They come in two kinds, and an app's
layout follows its kind.

|                      | Hub driver                                             | Network driver                                      |
| -------------------- | ------------------------------------------------------ | --------------------------------------------------- |
| Apps                 | Zigbee                                                 | ESPHome, Shelly, Apple Home Devices                 |
| Connections          | One, to the hub, kept across a core restart (`resume`) | One or more for each added device                   |
| Who lists devices    | The hub                                                | The app, from what the home's network announces     |
| Adding a device      | The core opens and closes joining                      | Add devices: the found list, add, questions, repair |
| The Drivers contract | `bridge.ts`                                            | `driver.ts`                                         |

Network drivers take on their devices as they start with `takeOwnDevices`,
and send the list Add devices shows with `createFoundList`, both from
`@meetsanctum/app-sdk/driver-kit`. What a driver does when one of its
devices is removed stays in its own `removed` callback.

### Files

Each role has one name. A role may have helper files beside it, each named
for the job it does within the role (`motion-timing.ts`, `power-polls.ts`,
`speaker-commands.ts`, `pictures.ts`). A driver keeps only the files its
roles need, in a flat `src/`: apart from `ui/` for a page, it has no
folders. Migrations, which Drizzle Kit writes, sit beside it in
`migrations/`.

| Role                                                                      | File                                                                                                           | Who has it                   |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| The manifest, permissions, and hand-offs to the driver                    | `index.ts`                                                                                                     | Every driver                 |
| The Drivers contract                                                      | `driver.ts`, or `bridge.ts` for a hub                                                                          | Every driver                 |
| Words                                                                     | `words.ts`, `words.en.ts`, `words.de.ts`                                                                       | Every driver                 |
| The device as the core keeps it (`registrationOf`)                        | `registration.ts`                                                                                              | Every driver                 |
| States and commands between the protocol and Sanctum's kinds              | `states.ts`                                                                                                    | Every driver                 |
| What a device is, from what it announces or says                          | `models.ts`                                                                                                    | Where it isn't trivial       |
| One added device: its state, reports and problems                         | named for the device (`tv.ts`, `speaker.ts`), or `device.ts`                                                   | Network drivers              |
| A kept connection                                                         | `connection.ts`, or `<name>-link.ts` when a device has several                                                 | Network drivers              |
| Protocol support, where no library covers that layer                      | named for it (`rpc.ts`, `digest.ts`, `requests.ts`, `types.ts`, `boxes.ts`)                                    | Where needed                 |
| Announcements: service names and reading them                             | `sightings.ts` (`announcedOf`, or `createSightings` where it gathers them)                                     | Network drivers              |
| The Add devices list beyond the shared piece, such as probing             | `found.ts`                                                                                                     | Where needed                 |
| Adding a device someone picked from Add devices                           | `adding.ts`                                                                                                    | Where it is more than a call |
| Pairing, keys and passwords                                               | `pairing.ts`, `keys.ts`, and `keying.ts` where setup, repair and a lost key need running together              | Where a device asks for them |
| Secrets' names                                                            | in that file, or `secrets.ts` where there is none                                                              | Where the app keeps secrets  |
| What it tells the core as things happen                                   | `reports.ts`                                                                                                   | Where it is more than a call |
| A feature of its own                                                      | named for it (`motion.ts`, `power.ts`)                                                                         | Where needed                 |
| Storage                                                                   | `schema.ts`, `facts.ts`                                                                                        | Apps with a database         |
| A device page                                                             | `page.ts`, `ui/`                                                                                               | Apps with a page             |
| A hub's connection and its queue, its device list, joining and first list | the connection named for it (`broker.ts`), `message-queue.ts`, `device-list.ts`, `joining.ts`, `first-list.ts` | Hub drivers                  |

Tests follow the same roles:

- `conformance.test.ts`, which runs the test kit's `describeDriver`, and
  `words.test.ts` in every driver;
- `driver.test.ts`, and once it grows, `driver-<feature>.test.ts` or a
  file named for the feature (`recovery.test.ts`, `now-playing.test.ts`);
- `<module>.test.ts` for a module's own tests, or
  `<module>-<feature>.test.ts` for one feature of it
  (`reports-power.test.ts`); a test may cover the modules a feature uses;
- `fake-<thing>.ts` for a stand-in device or hub, and for the protocol
  helpers a stand-in uses (`fake-protobuf.ts`);
- `homes.ts` for test homes and timings, `support.ts` for set-up the tests
  share, and fixtures named for what they hold (`motion-sensors.ts`);
- `recordings/` for captured device traffic, recorded with
  `scripts/record.mjs`.

A file's name changes only when its job changes, as when it is split, never
for the name alone. So some files keep older names:

- Zigbee says what a device is to the core in `devices.ts` and
  `exposes.ts`, and turns Zigbee2MQTT's values into kinds' in `values.ts`
  beside `states.ts`;
- ESPHome maps a device's entities onto capabilities in `entities.ts` and
  `session-details.ts`, which also keeps what a connection says of itself,
  beside `registration.ts`;
- Shelly's `parts.ts` holds its registration and states, and Apple Home
  Devices keeps them in `tv.ts`, `speaker.ts` and `playing.ts`;
- ESPHome and Shelly keep one added device in `driver.ts`. Shelly and
  Apple Home Devices also add a device and name their secrets there.

## Releasing the connector

The MCP Connector workflow stages `@meetsanctum/mcp` on npm from a tag
`mcp-vX.Y.Z`. It checks that the tag names the package's version, runs the
connector's checks, and packs it to hold only `dist/cli.js`, `package.json`,
the README and the licence. CI also checks the archive and runs the installed
connector's `--version` command. A staged version installs for nobody until a
maintainer of the `@meetsanctum` scope approves it, on npmjs.com under Staged
Packages or with `npm stage approve`, with two-factor authentication.

Settings' prompt pins the connector's version (`agentConnector` in
`packages/auth-protocol/src/agent-setup.ts`), and the connector's tests hold it
to `packages/mcp/package.json`. A new connector version bumps both together,
is tagged and approved, and only then ships in a core.

Release maintainers tag reviewed commits from `main`. In GitHub, activate a
tag ruleset for `mcp-v*` that restricts creation, updates and deletion, and
allows only release maintainers to bypass those restrictions. The workflow
requires a protected tag. Configure the `mcp-connector-release` environment
to allow only `mcp-v*` tags and require approval from release maintainers.

npm trusts the staging job through OIDC and attaches provenance: no npm token
is kept. On npmjs.com, `mcp-connector.yml` is the package's trusted publisher
with environment `mcp-connector-release`, allowed only staged publishing.

Before creating a release tag, confirm that GitHub has the workflow's
`mcp-connector-release` environment and that npm's trusted publisher for
`mcp-connector.yml` names the same environment.

## Running a host

The Images workflow publishes multi-architecture images (`linux/amd64`,
`linux/arm64`) to GitHub's container registry: every `vX.Y.Z` tag as
`:X.Y.Z` and `:stable`, and `main`, when the workflow is run by hand
(`gh workflow run images.yml`), as `:edge`.

A host runs the released images. [`deploy/install.sh`](deploy/install.sh)
sets one up on Raspberry Pi OS (64-bit), Debian or Ubuntu, and with
`--uninstall` removes it again, the home's data included.
[The install guide](https://docs.meetsanctum.com/install/) has the steps a
person takes, from a blank card to a first device.

On a machine that already has Docker, the same by hand is
[`deploy/compose.yml`](deploy/compose.yml):

```sh
cp deploy/.env.example deploy/.env
docker compose -f deploy/compose.yml up -d
```

Compose starts only the manager, which creates and updates the core's
container and updates itself.

To run your own builds on a Raspberry Pi through the same update path, use
`pnpm host:setup` once and then `pnpm host:push` (settings in
`deploy/dev/.env.example`). A dev host is set up this way, not with the
installer, which refuses one.

## Licences

The product, the Rust crates included, is under the AGPL, and `packages/` and
`catalog/apps/` are under the Apache License; the
[README](README.md#licences) says which is which. The brand's files in
`assets/brand` are not open source, and a fork needs a name and logo of its own
([TRADEMARKS.md](TRADEMARKS.md)).
