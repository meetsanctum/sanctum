// What a box's bundle gets for "node:stream/web". Libraries offer their streams
// this way too, and no app takes them.

export class ReadableStream {
  constructor() {
    throw new Error("A box has no ReadableStream");
  }

  static from(): never {
    throw new Error("A box has no ReadableStream");
  }
}
