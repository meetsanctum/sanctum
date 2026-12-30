#!/usr/bin/env bash
# Builds engine.wasm: QuickJS-ng, SQLite and shim.c, compiled to WebAssembly.
#
#   crates/platform/engine/build.sh [folder]
#
# The source and the compiler are pinned here by version and SHA-256. They are
# downloaded into `folder`, target/engine without one, and kept there for the
# next build. The same pins give the same bytes on macOS and Linux, which CI
# checks: commit engine.wasm with whatever changes it.
set -euo pipefail

quickjs=0.19.0
quickjs_sha256=755a7a2f1c432402e31d7b7e903be09ce30d73a3be6ed4c9f219e1c0621946c7
# SQLite as this crate brings it, without the crate's own code.
sqlite=0.41.0
sqlite_sha256=7afda52a0fe64b054cb7027592478e1121f85e3a81cb767e9920eeb4578572aa
wasi_sdk=35

here="$(cd "$(dirname "$0")" && pwd)"
tools="${1:-$here/../../../target/engine}"
mkdir -p "$tools"
tools="$(cd "$tools" && pwd)"

case "$(uname -s)-$(uname -m)" in
  Darwin-arm64)
    host=arm64-macos
    wasi_sdk_sha256=257b6c4cf1fa06006418c59e7c53a5ccf7d7020a8f18698ddef5550c17db3109 ;;
  Linux-x86_64)
    host=x86_64-linux
    wasi_sdk_sha256=92848e3c1e3ba924d88489232ab916af7e7ff143ae9dd5f0e437ee0ba4e88d72 ;;
  Linux-aarch64)
    host=arm64-linux
    wasi_sdk_sha256=9f80f1cf1a9fcbcd205a9ac1f0a73b3e979b1f21a91838969429a4fd6401c76d ;;
  *)
    echo "No compiler is pinned for $(uname -s) on $(uname -m)" >&2
    exit 1 ;;
esac

# Downloads a file unless it is there already, and checks it either way.
fetch() {
  local file="$tools/$1" url="$2" sha256="$3"
  if [ ! -f "$file" ]; then
    curl --fail --location --silent --show-error --retry 3 \
      --output "$file.part" "$url"
    mv "$file.part" "$file"
  fi
  echo "$sha256  $file" | shasum -a 256 --check --quiet
}

source_zip="quickjs-$quickjs.zip"
fetch "$source_zip" \
  "https://github.com/quickjs-ng/quickjs/releases/download/v$quickjs/quickjs-amalgam.zip" \
  "$quickjs_sha256"
sqlite_crate="libsqlite3-sys-$sqlite.crate"
fetch "$sqlite_crate" \
  "https://static.crates.io/crates/libsqlite3-sys/$sqlite_crate" "$sqlite_sha256"
sdk="wasi-sdk-$wasi_sdk.0-$host"
fetch "$sdk.tar.gz" \
  "https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-$wasi_sdk/$sdk.tar.gz" \
  "$wasi_sdk_sha256"

# Unpacked anew each time: only the archives are checked.
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
unzip -q "$tools/$source_zip" -d "$work/quickjs"
mkdir "$work/sqlite" "$work/sdk"
tar -xzf "$tools/$sqlite_crate" -C "$work/sqlite" --strip-components 2 \
  "libsqlite3-sys-$sqlite/sqlite3"
tar -xzf "$tools/$sdk.tar.gz" -C "$work/sdk" --strip-components 1

# Without the engine's own clock and its asserts. Its printf and fprintf stay
# calls to those in shim.c: as builtins they would turn into calls that aren't.
flags=(
  --target=wasm32-wasip1
  --sysroot="$work/sdk/share/wasi-sysroot"
  -std=gnu11 -O2 -DNDEBUG -D_GNU_SOURCE -DQJS_DISABLE_OS_CLOCK
  -funsigned-char -fno-builtin-printf -fno-builtin-fprintf
  -mbulk-memory -mnontrapping-fptoint -msign-ext
  -ffile-prefix-map="$work"=.
  -I"$work/quickjs" -I"$work/sqlite"
)
# Nothing of a system's, no file but the program's, and sorts in memory alone.
# What a statement means is as in Node, whose better-sqlite3 has the same
# settings for that: no text in double quotes, foreign keys on, a commit on the
# disk with the next checkpoint. README.md says what differs.
sqlite_flags=(
  -Os -DSQLITE_OS_OTHER=1 -DSQLITE_THREADSAFE=0 -DSQLITE_TEMP_STORE=3
  -DSQLITE_STMTJRNL_SPILL=-1 -DSQLITE_OMIT_LOAD_EXTENSION
  -DSQLITE_OMIT_LOCALTIME -DSQLITE_OMIT_DEPRECATED
  -DSQLITE_OMIT_SHARED_CACHE -DSQLITE_OMIT_DESERIALIZE
  -DSQLITE_OMIT_PROGRESS_CALLBACK -DSQLITE_DQS=0
  -DSQLITE_DEFAULT_MEMSTATUS=0 -DSQLITE_DEFAULT_FOREIGN_KEYS=1
  -DSQLITE_DEFAULT_WAL_SYNCHRONOUS=1 -DSQLITE_LIKE_DOESNT_MATCH_BLOBS
  -DSQLITE_ENABLE_MATH_FUNCTIONS
)
clang="$work/sdk/bin/clang"
# -w: warnings in its source aren't ours to fix.
"$clang" "${flags[@]}" -w -c "$work/quickjs/quickjs-amalgam.c" -o "$work/quickjs.o"
"$clang" "${flags[@]}" "${sqlite_flags[@]}" -w -c "$work/sqlite/sqlite3.c" \
  -o "$work/sqlite.o"
"$clang" "${flags[@]}" -Wall -Wextra -Wno-unused-parameter -Werror \
  -c "$here/shim.c" -o "$work/shim.o"
# The stack comes first in memory, so running over its end is caught.
"$clang" "${flags[@]}" -mexec-model=reactor "$work/quickjs.o" \
  "$work/sqlite.o" "$work/shim.o" \
  -Wl,-z,stack-size=786432 -Wl,--stack-first -Wl,--gc-sections -Wl,--strip-all \
  -o "$work/engine.wasm"
chmod 644 "$work/engine.wasm"
mv "$work/engine.wasm" "$here/engine.wasm"
