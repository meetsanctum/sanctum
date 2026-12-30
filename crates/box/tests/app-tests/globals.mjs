// What the tests and expectations use that no box has. chai tells its
// plugins of each expectation, and here it has none.

globalThis.EventTarget = class {
  addEventListener() {}
  dispatchEvent() {
    return true;
  }
};
globalThis.Event = class {
  constructor(type) {
    this.type = type;
  }
};

// The tests copy plain data only.
globalThis.structuredClone = function copy(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(copy);
  if (Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error("Only plain data can be copied here");
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, copy(inner)]),
  );
};

globalThis.setImmediate = (work) => setTimeout(work, 0);
