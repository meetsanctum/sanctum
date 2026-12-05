import { createHash, randomInt } from "node:crypto";

// Shelly's password, as its Gen2 and later firmware checks it: a request
// to a device with one is answered with error 401 and a challenge, and
// each request after carries an answer worked out from the challenge and
// the password, never the password itself. The user is always admin.

/** What a device asks a request to answer, from its 401 error's message. */
export type Challenge = {
  realm: string;
  nonce: string;
  /** Whether it refused an answer only for being old, not for being wrong. */
  stale: boolean;
};

/** What a request carries to answer a challenge, as its `auth`. */
export type Answer = {
  realm: string;
  username: "admin";
  nonce: string;
  cnonce: number;
  nc: string;
  response: string;
  algorithm: "SHA-256";
};

const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");

/** The challenge in a 401 error's message, or null where it holds none. */
export function challengeOf(message: unknown): Challenge | null {
  if (typeof message !== "string") return null;
  let said: unknown;
  try {
    said = JSON.parse(message);
  } catch {
    return null;
  }
  if (typeof said !== "object" || said === null) return null;
  const { auth_type, realm, nonce, algorithm, stale } = said as Record<
    string,
    unknown
  >;
  if (
    auth_type !== "digest" ||
    typeof realm !== "string" ||
    (typeof nonce !== "string" && typeof nonce !== "number") ||
    (algorithm !== undefined && algorithm !== "SHA-256")
  ) {
    return null;
  }
  return { realm, nonce: String(nonce), stale: stale === true };
}

/**
 * The answer to a challenge with a password: the nth request answering
 * the same challenge counts up `nc`, as the device expects.
 */
export function answerOf(
  challenge: Challenge,
  password: string,
  count: number,
  cnonce: number = randomInt(1, 2 ** 31),
): Answer {
  const nc = count.toString(16).padStart(8, "0");
  const ha1 = sha256(`admin:${challenge.realm}:${password}`);
  const ha2 = sha256("dummy_method:dummy_uri");
  return {
    realm: challenge.realm,
    username: "admin",
    nonce: challenge.nonce,
    cnonce,
    nc,
    response: sha256(`${ha1}:${challenge.nonce}:${nc}:${cnonce}:auth:${ha2}`),
    algorithm: "SHA-256",
  };
}
