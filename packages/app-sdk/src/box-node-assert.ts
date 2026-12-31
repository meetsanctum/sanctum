// What a box's bundle gets for "node:assert".

function check(isTrue: unknown, message: string) {
  if (!isTrue) throw new Error(message);
}

export default Object.assign(check, {
  strictEqual(a: unknown, b: unknown, message?: string) {
    check(Object.is(a, b), message ?? `${String(a)} is not ${String(b)}`);
  },
});
