# The engine

`engine.wasm` is the JavaScript engine each app in a box runs in, compiled to
WebAssembly: [QuickJS-ng](https://github.com/quickjs-ng/quickjs) 0.19.0,
[SQLite](https://sqlite.org) 3.55.0, [`shim.c`](shim.c), which gives the app
its calls, with [`encryption.c`](encryption.c), those for encryption, and
[`database.c`](database.c), those that have to do with its database. All it
imports are the functions of the box program that these three name, so nothing in it can ask a system for a file, the environment or the
network.

SQLite runs inside too, so what an app's statements do to it stays in that
app's box: its memory is the app's, and it is stopped with the app. Its file
layer is in `database.c`: a database has its file, its log and, for a moment as
it is made, a journal. The box program keeps those three and counts their
bytes. There are no temporary files, no other databases and no extensions.

Beside better-sqlite3, which apps' databases have in Node, this SQLite:

- has no full-text search (FTS3, FTS4, FTS5), R-Tree or Geopoly tables, no
  `dbstat`, `soundex()`, `percentile()` or `median()`, and no `'localtime'`,
- takes no `LIMIT` or `ORDER BY` on `UPDATE` and `DELETE`: SQLite's single
  source file can't switch that on,
- sorts, and keeps what a statement needs to undo itself, in memory alone,
- keeps 2 MB of a database's pages in memory, not 16, and gathers no STAT4
  statistics, so a query may take another way to the same rows.

[`build.sh`](build.sh) makes it from sources and a compiler it pins, and CI
checks that it comes out the same. Run it after changing a C
file, and commit both. The platform crate's build then compiles and embeds it for the system
the box program runs on.

## Licences

`shim.c`, `encryption.c`, `database.c` and `build.sh` are Sanctum's. What else is in `engine.wasm`:

- QuickJS-ng is under the [MIT licence](LICENSE-quickjs-ng).
- SQLite is in the [public domain](https://sqlite.org/copyright.html). Its
  source is the one in the crate
  [`libsqlite3-sys`](https://crates.io/crates/libsqlite3-sys) 0.41.0.
- The C library, from [wasi-sdk](https://github.com/WebAssembly/wasi-sdk) 35,
  is [wasi-libc](https://github.com/WebAssembly/wasi-libc), under the MIT
  licence, with parts of [musl](https://musl.libc.org), under the
  [MIT licence](LICENSE-musl), and dlmalloc, in the public domain (CC0 1.0).
- The compiler's own functions are LLVM's compiler-rt, under the
  [Apache License 2.0 with LLVM exceptions](https://llvm.org/LICENSE.txt).
