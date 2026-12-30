// What a box's bundle gets for "node:stream": a `Stream` to be made of, which
// is all that `bplist-creator` does with it. A function, as a class can't be
// called the way classes were made before `class`.

export function Stream() {}

for (const name of ["on", "once", "emit", "pipe"]) {
  Stream.prototype[name] = () => {
    throw new Error(`A box's Stream has no ${name}`);
  };
}
