// What a box's bundle gets for "node:util".

type Callback = (error: unknown, answer?: unknown) => void;

/** A function that takes a callback last, as one that answers a promise. */
export const promisify =
  (work: (...args: any[]) => unknown) =>
  (...args: unknown[]) =>
    new Promise((resolve, reject) => {
      const done: Callback = (error, answer) =>
        error ? reject(error) : resolve(answer);
      work(...args, done);
    });

/** What classes were made of before `class`. */
export function inherits(
  heir: { prototype: object; super_?: unknown },
  from: { prototype: object },
) {
  heir.super_ = from;
  Object.setPrototypeOf(heir.prototype, from.prototype);
}

/**
 * Node's `isDeepStrictEqual` for plain objects, arrays, Maps, Sets, Dates,
 * regular expressions and bytes.
 */
export function isDeepStrictEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null ||
    Object.getPrototypeOf(a) !== Object.getPrototypeOf(b) ||
    Object.prototype.toString.call(a) !== Object.prototype.toString.call(b)
  ) {
    return false;
  }
  if (a instanceof Date) {
    if (!Object.is(a.getTime(), (b as Date).getTime())) return false;
  } else if (a instanceof RegExp) {
    if (String(a) !== String(b)) return false;
  } else if (a instanceof Set || a instanceof Map) {
    const other = b as Set<unknown>;
    if (a.size !== other.size) return false;
    const left = [...other];
    for (const item of a) {
      const at = left.findIndex((candidate) =>
        isDeepStrictEqual(item, candidate),
      );
      if (at < 0) return false;
      left.splice(at, 1);
    }
  } else if (Array.isArray(a) || ArrayBuffer.isView(a)) {
    if ((a as unknown[]).length !== (b as unknown[]).length) return false;
  }
  const keys = (value: object) =>
    Reflect.ownKeys(value).filter((key) =>
      Object.prototype.propertyIsEnumerable.call(value, key),
    );
  const own = keys(a);
  return (
    own.length === keys(b).length &&
    own.every(
      (key) =>
        Object.prototype.propertyIsEnumerable.call(b, key) &&
        isDeepStrictEqual(
          (a as Record<PropertyKey, unknown>)[key],
          (b as Record<PropertyKey, unknown>)[key],
        ),
    )
  );
}
