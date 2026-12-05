import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { answerOf, challengeOf } from "../src/digest.js";

// Shelly's digest answer, worked out as its documentation gives it, and
// the challenges a 401 error carries.

const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");

describe("a challenge", () => {
  it("is read from a 401 error's message", () => {
    expect(
      challengeOf(
        JSON.stringify({
          auth_type: "digest",
          nonce: "bm9uY2U=",
          realm: "shellyplus1-aabbcc000003",
          algorithm: "SHA-256",
        }),
      ),
    ).toEqual({
      realm: "shellyplus1-aabbcc000003",
      nonce: "bm9uY2U=",
      stale: false,
    });
  });

  it.each([
    "not JSON",
    JSON.stringify({ auth_type: "basic", nonce: "n", realm: "r" }),
    JSON.stringify({
      auth_type: "digest",
      nonce: "n",
      realm: "r",
      algorithm: "MD5",
    }),
    JSON.stringify({ auth_type: "digest", nonce: "n" }),
  ])("isn't one in %s", (message) => {
    expect(challengeOf(message)).toBeNull();
  });
});

it("answers with the password's hash, never the password", () => {
  const challenge = {
    realm: "shellyplus1-aabbcc000003",
    nonce: "1234",
    stale: false,
  };
  const answer = answerOf(challenge, "secret", 1, 42);
  const ha1 = sha256("admin:shellyplus1-aabbcc000003:secret");
  const ha2 = sha256("dummy_method:dummy_uri");
  expect(answer).toEqual({
    realm: "shellyplus1-aabbcc000003",
    username: "admin",
    nonce: "1234",
    cnonce: 42,
    nc: "00000001",
    response: sha256(`${ha1}:1234:00000001:42:auth:${ha2}`),
    algorithm: "SHA-256",
  });
  expect(JSON.stringify(answer)).not.toContain("secret");
  expect(answerOf(challenge, "secret", 255, 42).nc).toBe("000000ff");
});
