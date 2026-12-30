# The engine

`engine.wasm` is the JavaScript engine each app in a box runs in, compiled to
WebAssembly: [QuickJS-ng](https://github.com/quickjs-ng/quickjs) 0.19.0 and
[`shim.c`](shim.c), which gives the app its calls. All it imports are the
functions of the box program that `shim.c` names, so nothing in it can ask a
system for a file, the environment or the network.

[`build.sh`](build.sh) makes it from sources and a compiler it pins, and CI
checks that it comes out the same. Run it after changing `shim.c`, and commit
both. The platform crate's build then compiles and embeds it for the system
the box program runs on.

## Licences

`shim.c` and `build.sh` are Sanctum's. What else is in `engine.wasm`:

- QuickJS-ng is under the [MIT licence](LICENSE-quickjs-ng).
- The C library, from [wasi-sdk](https://github.com/WebAssembly/wasi-sdk) 35,
  is [wasi-libc](https://github.com/WebAssembly/wasi-libc), under the MIT
  licence, with parts of [musl](https://musl.libc.org), under the
  [MIT licence](LICENSE-musl), and dlmalloc, in the public domain (CC0 1.0).
- The compiler's own functions are LLVM's compiler-rt, under the
  [Apache License 2.0 with LLVM exceptions](https://llvm.org/LICENSE.txt).
