# Sanctum Agent Notes

How to work in this repository. [CONTRIBUTING.md](CONTRIBUTING.md) has the
setup, the commands and the layout; these notes are the rules.

## Project Shape

- Monorepo managed with `pnpm` and Turbo.
- `apps/core` — the core: modules, app host, permission gate, client gateway.
- `apps/manager` — the privileged process: Docker, updates and rollback,
  backups, TLS, USB and serial. No domain logic.
- `apps/client` — the React + Vite shell (dashboards, the sidebar, Apps and
  system app UIs), wrapped by the desktop app.
- `apps/desktop` — the Electron desktop app: discovery of hosts and the
  token's storage around the built client.
- `apps/website` — the public landing page and its waitlist: a Next.js site
  that keeps the waitlist in Resend and runs on Railway, as `.railway`
  describes.
- `apps/docs` — the documentation site at docs.meetsanctum.com: Markdown
  pages with their images, built by Starlight (Astro) into static files and
  run on Railway beside the website.
- `packages/app-sdk` — `defineApp`, `defineAction`, `defineEvent`, schemas.
- `packages/ui-sdk` — what apps' pages import: `defineAppUi`, the typed app
  client, the design components they share with the shell, and Sanctum's
  charts (`./charts`), which the shell draws too.
- `packages/auth-protocol` — what the core's Auth and the clients share: its
  routes' shapes, the sign-in binding, username and password rules, AI
  agents' setup codes, and the host CA's pin check (`./host-chain`, Node).
- `packages/app-testkit` — a fake core for apps' tests, and the conformance
  checks driver apps pass.
- `packages/mcp` — `@meetsanctum/mcp`, the connector an AI agent on a
  computer at home runs: it adds the agent with a setup's code and serves
  MCP on stdio, passing calls on to the core's `/api/mcp` over pinned HTTPS.
- `packages/typescript-config` — shared TypeScript settings.
- `catalog/apps/*` — Sanctum apps, driver apps included, one workspace
  package each: `apple-home-devices`, `assistant`, `esphome`, `moods`,
  `natural-light`, `ollama`, `shelly`, `weather` and `zigbee`. An app's
  UI, where it has one, is its package's `./ui` export, built into pages
  the core serves, which the client shows in frames.
- `crates/box` — `sanctum-box`, the program that runs apps sealed: a
  JavaScript engine for each, with limits on its memory and time.
- `crates/manager` — the Rust program `sanctum`, a manager without Docker: it
  runs the core and the two programs apps run in, and answers the core.
- `crates/platform` — the Rust library for what differs between systems:
  local sockets, programs with their children, and the data folder. It holds
  the box program's engine too, as WebAssembly it compiles for each system.
- `crates/home-network` — the Rust library that finds devices on the home's
  network over mDNS and announces the home there.
- `assets/brand` — `@meetsanctum/brand`, the brand's files under their own
  licence: the logo, the app icons, the desktop app's icon and the brand's
  photos.

## Architecture Rules

- In Rust, only `crates/platform` asks which operating system it is on, and
  only it has `unsafe` code.
- Apps depend only on `@meetsanctum/app-sdk` and `@meetsanctum/ui-sdk` plus
  plain libraries — never on `apps/*` or other `catalog/*` packages.
- Apps never call or subscribe to other apps, except through `ctx.ai`, as an
  AI agent, for someone in the home who opened a turn. Cooperation goes
  through workflows and standard intents.
- Shared nouns (people, places and where the home is, devices) belong to the
  core, not to an app. Weather and natural light are apps. So do the pages
  that show places and devices: the sidebar and room and category pages are
  the shell's, and apps add to a room's page only through room sections.
- Every read or write of app data goes through an action with schemas and a
  safety tier.
- What an app brings to the home is declared in its manifest under `provides`
  (entities of declared types, widgets) and published through the core,
  which keeps each app's catalog. Other apps read entities by standard type
  only, never from a named app.
- Clients only ever talk to the core. Only the manager touches Docker, the
  network stack and hardware, and only the core talks to the manager. Smart
  speakers fetch announcements from the core on port 4180, plain HTTP on the
  home's network, at one-off addresses only the core makes.
- Clients never assume the core served the page: build every core URL with
  `coreUrl()` from `apps/client/src/core-url.ts`, never a bare `/api` path.
- The core starts and stops through named phases and steps
  (`apps/core/src/lifecycle.ts`, with each phase's steps in
  `apps/core/src/core.ts`): whatever starts or stops with the core is a step
  of a phase. A module's factory builds state and starts no ongoing work:
  timers, polls and connections begin in a step of starting and end in one of
  stopping.

## Public Repository

This repository is public. It describes what is built, in the present tense:

- Comments state their reason in place, without pointing at documents
  outside the repository.
- Code, comments, tests, fixtures, commit messages and pull request
  descriptions describe what exists. Example apps in tests are
  `sanctum.example`.
- Copyright lines read "Copyright © 2026 Sanctum"; files name no person.
- Pull request descriptions follow `.github/pull_request_template.md`: What
  changes, How, Checked.

## Licences

What is under which licence, and what neither covers, is in
[README.md](README.md#licences).

- A new package in `packages/` or `catalog/apps/` is `Apache-2.0`: a copy of
  `packages/app-sdk/LICENSE` and `"license": "Apache-2.0"` in its
  `package.json`. One in `apps/` is `"license": "AGPL-3.0-only"`, under the
  root `LICENSE`, and so is a crate in `crates/`, which takes it from the
  workspace.
- Code ported or copied into those Apache packages, and their dependencies,
  carry permissive licences (MIT, BSD, ISC, Apache-2.0 and the like).
- Brand files (logos, app icons, the brand's photos) live only in
  `assets/brand`: code imports them from `@meetsanctum/brand`, and
  `packages/` and `catalog/apps/` hold none. Files from others keep their
  licences and credits in a README beside them, listed in the README's
  Licences.

## Working Rules

- Preserve unrelated local changes. Do not revert or rewrite files you did not
  touch for the current task.
- Prefer the repo's existing patterns over new abstractions.
- Workflows pin each action to a full commit SHA, with its version in a
  comment (`actions/checkout@<sha> # v5.1.0`): a tag can be moved to other
  code. Dependabot keeps the pins current.
- Use `rg` for searching.
- Avoid cosmetic refactors. Moving code means moving ownership, not adding
  re-export wrappers.
- Refactor source or test files that grow beyond about 800 lines when touching
  them, into focused modules by domain or responsibility. Generated files,
  migrations, snapshots, lockfiles and vendored assets are exempt.
- Do not add empty placeholder packages. A package appears with its first real
  code.
- Clean up any dev servers, watchers or other services started during an agent
  loop before finishing the turn, unless the user asks to keep them running.
  `pnpm dev:stop` stops a worktree's stack, and `pnpm dev:down` removes it.
- Before presenting a concept that involves UI or UX elements, run it and its
  mockups through a review against Apple's
  [Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines)
  (the `apple-design-guidelines` skill, where it's installed) and fix what the
  review finds. The UI Guidelines below win where the two disagree.

## Performance

- Sanctum's screens run on weak devices as much as on computers: wall
  displays such as Shelly's, with a slow processor and a small web view, are
  what most homes mount. Choose the solution that costs such a device least:
  little JavaScript in each page, little work on the main thread, nothing
  running while the screen is still. A room's footprints and an
  appliance's icon are the exceptions: while a sensor in the room sees
  motion the footprints step in turn, then rest, and while an appliance is
  on its icon's moving part loops, a fan's blades turning, each on the
  compositor alone.
- Weigh every dependency, one you add or one you touch, by what it adds to
  each page that loads it and what it does at runtime. Where a smaller
  library or a few lines of our own do what is needed, use those instead.
- Judge a change's cost on a home of real size, `pnpm dev:seed`'s
  sixty-four devices, not on a handful. A proportionate fix is worth making
  even where a small home hides its gain.

## UI Guidelines

- Calm, glanceable, flat, with frosted glass only for what floats over a page
  (tiles, widgets, the floating sidebar and veils) and for the sheet of the
  screens before it.
- Carbon and White are the only background colours apart from a dashboard's
  own, the Graphite backdrop of the screens before it, the green or red of a
  card that says a device was added or failed to join, and an app's colours
  on its default page. A dashboard's background shows only behind
  dashboards and room and category pages; apps' pages are full bleed Carbon
  or White by the device's mode, with filled cards.
- An app without a page of its own, such as a driver, gets the shell's
  default page (`apps/client/src/default-app-page.tsx`), the same for every
  such app: full bleed in the app's colours (its manifest's `backdrop`,
  else its icon's colour), its name with its version and Look for updates
  at the bottom left, and on the right a card with what it does and Show
  devices, which opens Settings → Devices. Its devices are listed there,
  never on this page.
- The window's frame, which the docked sidebar sits on, is in the page's
  colour, a place's background deepened or the mode's card fill, and on the
  Mac the system's sidebar material through it, not a live blur.
- Electric blue only for what you can press (buttons, links, active states),
  never for anything else.
- Inter; sentence case everywhere, never all caps (acronyms such as OS keep
  their capitals), except in names, where each word starts with a capital:
  the names Sanctum gives devices ("Office Light"), apps' names ("Natural
  Light"), the types summary tiles count ("Contact Sensors") and a show's
  season and episode ("Season 1, Episode 2"), and in Settings' titles: its
  areas' and pages' names and the headings over its cards ("AI Models",
  "Needs Attention"), where "and", articles and short prepositions inside a
  title stay small ("Rooms and Floors"), but a row and its page named for a
  setting keep the setting's sentence case ("Devices without the app"). In
  German a
  name starts with a capital and otherwise only nouns have one, as
  `packages/app-sdk/src/glossary.md` says ("Über den Wolken Licht"); no
  dividing lines; corners from the `--radius` scale, nothing pill-shaped
  but a count's badge ("3 found"), the short segments that show how far
  a dialog of steps has come, the rows of players sharing a stream on
  Playing, each its volume, as AirPlay draws them, and switches, drawn as
  Apple draws them.
- A round sits behind a tile's icon only where pressing acts at once: on
  the icon's own button, as a light's switch, or on a tile that acts as it
  is pressed, as a mood's. A tile that opens a detail or an overlay shows
  its icon alone, and so does a row's icon, as in Settings, in the 32 px
  place a person's avatar or an app's icon takes in other rows.
- Widget titles in the app's colour, but room sections' headings neutral like
  the shell's own; one primary action per widget or card at most, and an
  overlay's Back and Done are outlined, except that Done is the primary
  action where closing is what is left to do.
- One layout for tablets, desktops and phones: nothing reachable only by
  touch (a tap on empty space, a swipe, a long press), since a mouse never
  finds it. A device with its big lights switch on also leads a room's
  row with one big switch, a bigger way to the Lights tile's press, which
  every screen keeps.
- Build client UI from shadcn components, styled with Tailwind utilities on
  the theme's tokens (`bg-background`, `text-muted-foreground`, `rounded-md`).
  Those apps' pages use live in `packages/ui-sdk/src/components/ui`; those
  only the shell uses stay in `apps/client/src/components/ui`. Add a missing
  component with the shadcn CLI in the package that needs it, then format it
  with Prettier.
- Every button is `Button` from `@meetsanctum/ui-sdk`, styled only by its
  `variant` and `size`; a `className` places it, never restyles it. A look it
  lacks becomes a new variant or size there, not an override at the call
  site.
- Apps' pages import only `@meetsanctum/ui-sdk` and React, plus types from
  `@meetsanctum/app-sdk`; the shell holds no app's logic.
- People are identified by avatar and identity colour, consistently.
- A shared tablet and a signed-in person, adult or child, see and do the
  same: every screen and widget has one state, gated by nothing, and the
  only data kept per person is their language. A device may draw that one
  state more plainly: its mode, Reduce effects and Reduce motion change how
  a screen is drawn, and a person's language how it is worded on the
  devices they sign in on, never what it shows or does; shared screens and
  smart speakers keep the home's language. Reduce effects, Reduce motion
  and the big lights switch are switches of each client's, set on any
  client and independent of each other: off until someone turns one on,
  and nothing else, such as the device or its system, turns any on.
- Keep layout stable and lightweight: live `backdrop-filter` only for the
  dashboard's frosted glass, through the `frosted` utility, which draws no
  blur under Reduce effects (`data-effects="reduced"` on `<html>`, set by
  `apps/client/src/effects.ts`; `reduce-effects:` styles a part there).
  Every part has its look under Reduce effects: no live blur, mask or soft
  shadow, hairlines kept (`apps/client/test/reduce-effects-source.test.ts`
  checks the sources; a script that draws one reads `useReducedEffects` or
  `isEffectsReduced`).
  Animate only `transform` and `opacity`. The knot loader drawing its line,
  the wave drawing a voice on its canvas and the page's edge going with the
  sidebar are the exceptions. What moves
  stays still under Reduce motion (`data-motion="reduced"` on `<html>`, set
  by the same file): `motion-reduce:` and
  `motion-safe:` follow it, and so do CSS under `[data-motion="reduced"]` and
  scripts through `useReducedMotion` or `isMotionReduced`, never the media
  query (`apps/client/test/reduce-motion-source.test.ts`). What a finger
  or a mouse drags is the exception: pages it swipes slide on to their
  places when it lets go, its own movement carried on, while a tab changes
  them in place.
- Destructive operations must be explicit, gated and unsurprising.
- Never hard-code the product name in UI text; import `productName` from
  `apps/client/src/brand.ts`.
- UI text lives in words modules, one file per language beside the code
  that shows it (`words.en.ts`, `words.de.ts`), and every entry has its
  German, in the glossary's terms. AI agents get tool descriptions and
  schemas in English, and names in the home's language, but an assistant
  app gets Settings' pages and switches in the language of the request it
  acts on.
  `packages/app-sdk/src/languages.md` says which language a text takes,
  what goes wrong across languages and how to add one.
- UI text never names the machine: it says Sanctum, and a home where a
  sentence counts or picks one, never box, host or core. Docs and code call
  the machine the host and the service the core; home in code means only the
  home id, the household's data a host serves.

## Database And Migrations

- Each app owns one SQLite file; the core owns its own database, `core.db`.
  Only what hosts an app opens its file, and app code goes through
  `ctx.storage`. In an app's container that is the SDK's rule, not a wall, so
  the core treats its socket as untrusted: check what arrives there as if
  anything could have sent it.
- Schemas are written in Drizzle; migrations are generated with Drizzle Kit.
  The core's tables live in each module's `schema.ts`; generate its
  migrations with `pnpm --filter @meetsanctum/core db:generate --name <change>`.
- Do not manually create or edit migration SQL, journal files or snapshot
  files. Do not edit existing generated migrations.

## App Contracts

- Each catalog app commits its static manifest, `sanctum-app.json`. After
  changing an app's manifest, actions or events, run `pnpm manifest` and
  commit the result; never edit the file by hand. The app's `pnpm test` fails
  while it is stale.
- Removing or renaming an action, event, setting or widget needs a new major
  version, or below 1.0 a new minor; `pnpm manifest` refuses it otherwise, and
  raises the oldest of the app's pages that work with it once it does.

## Verification

Several worktrees' agents usually share one computer, and each full run
fills it: Vitest starts a worker per core in every package Turbo runs. So the
full set runs under one lock for the whole computer, from the repository
root, and so does any other full run of these tasks, such as one
`pnpm turbo run`. The command waits for another worktree's run to finish and
holds the lock to its last step, so start it in the background or with a
timeout long enough for both (on Linux, `flock` takes the place of
`lockf -k`):

```sh
lockf -k /tmp/sanctum-verification.lock sh -ec '
  pnpm typecheck
  pnpm lint
  pnpm test
  pnpm build
  pnpm format:check
'
```

- While iterating, run only what the change touches: one package's task with
  `pnpm --filter <package> <task>`, or one test file with
  `pnpm --filter <package> exec vitest run <file>`.
- Run the full set once, when the change is done and before its pull request
  is opened or updated, not after every edit. CI runs it again on the pull
  request, all but `pnpm lint`, whose tsc run is the typecheck's.

`pnpm test:containers` runs real stacks and images in Docker and takes minutes.
The [Containers workflow](.github/workflows/containers.yml) uses the changed
paths to decide when to run the tests on arm64. Leave the tests to CI for
changes the workflow covers, such as changes in `apps/manager/`, `deploy/`,
`catalog/apps/` or `packages/app-sdk/`. Run them locally to debug a failure
CI found, when CI can't run, and before merging a change to app packaging
that the workflow skips, such as a change to the page builder in
`packages/ui-sdk/tools/`.

Local container test runs take the same lock:

```sh
lockf -k /tmp/sanctum-verification.lock pnpm test:containers
```
