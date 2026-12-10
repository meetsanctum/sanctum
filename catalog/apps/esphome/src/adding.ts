import {
  ActionError,
  type AppContext,
  type DriverAdd,
  type DriverAddResult,
} from "@meetsanctum/app-sdk";

import type { Address, connectOnce, Session, Timings } from "./connection.js";
import type { Found } from "./found.js";
import type { Keying } from "./keying.js";
import { giveKey, givenOf, newKey, secretOf, setupOf } from "./keys.js";
import { makerOf } from "./registration.js";

// Adding a device someone picked from Add devices. What it does is decided
// by what its card said and what the device says now: a key Sanctum gave it
// before is tried first, older firmware gets a setup key and then its own,
// a key someone typed is checked, and one that waits for a key is given
// one. Nothing happens that its card didn't say.

// A Noise key as ESPHome writes it: 32 bytes in base64.
export const isKey = (text: string) => /^[A-Za-z0-9+/]{43}=$/.test(text);

export const wrongKey = { refused: { question: "key", refusal: "wrongKey" } };
const refused = (refusal: string) => ({ refused: { refusal } });

export function createAdding(options: {
  ctx: AppContext;
  timings: Timings;
  finds: Found;
  keying: Keying;
  addressOf: (mac: string) => Address | null;
  givenKey: (mac: string) => Promise<string | null>;
  check: (mac: string, key: string | null) => ReturnType<typeof connectOnce>;
  /** Whether the device is already the home's. */
  isAdded: (mac: string) => boolean;
  /** Makes a device from a checked session the core's. */
  take: (mac: string, session: Session) => Promise<void>;
}) {
  const { ctx, timings, finds, addressOf, givenKey, check, isAdded, take } =
    options;
  const { keepZero, giveOlderKey, giveOwnKey } = options.keying;

  // A key Sanctum gave a device that no longer takes it, forgotten, the
  // marker first, so a key it was flashed with is never taken for one.
  async function forgetGiven(mac: string) {
    await ctx.secrets.delete(givenOf(mac));
    await ctx.secrets.delete(secretOf(mac));
    await ctx.secrets.delete(setupOf(mac));
  }

  // Keeps the key a device was added with, or that it has none, before the
  // core has the device, so no device of Sanctum's is ever without the key
  // it was added with. The marker of a key Sanctum gave goes first, so a key
  // it was flashed with is never taken for one.
  async function keep(mac: string, psk: string | null, session: Session) {
    // A session in the clear, or under a typed key, can reach a device that
    // waits to be given a key: it's given one only once its card says so.
    if (session.info.apiEncryptionProvisionable === true) {
      session.client.disconnect();
      finds.learn(mac, "waits", makerOf(session.info).manufacturer);
      await finds.list();
      return refused("changed");
    }
    try {
      await ctx.secrets.delete(givenOf(mac));
      await ctx.secrets.delete(setupOf(mac));
      if (psk !== null) await ctx.secrets.set(secretOf(mac), psk);
      else await ctx.secrets.delete(secretOf(mac));
    } catch (error) {
      session.client.disconnect();
      throw error;
    }
    return take(mac, session);
  }

  return {
    async add({ key, answers }: DriverAdd): Promise<DriverAddResult> {
      if (isAdded(key)) return;
      const listed = finds.said(key);
      if (!listed) {
        throw new ActionError("not_found", "It isn't on the home's network");
      }
      // A key Sanctum gave it, as before an answer was lost or as it was
      // removed while out of reach, is tried first, and only ever encrypted.
      const given = await givenKey(key);
      if (given) {
        const kept = await check(key, given);
        if ("session" in kept) return take(key, kept.session);
        if ("error" in kept) throw new Error("It didn't answer");
      }
      // Older firmware that took its setup key while the answer was lost
      // gets its own key over it, again only encrypted.
      const setup = await ctx.secrets.get(setupOf(key));
      if (setup) {
        const half = await check(key, setup);
        if ("error" in half) throw new Error("It didn't answer");
        if ("session" in half) {
          const session = await giveOwnKey(
            key,
            half.session,
            given ?? newKey(),
          );
          return take(key, session);
        }
      }
      const hasKeptKey = Boolean(given || setup);
      // The key someone typed decides; where it doesn't match, what the
      // device says now does, as its record may be from before it was given
      // a key or had one taken off.
      if (answers.key !== undefined) {
        const psk = answers.key.trim();
        if (!isKey(psk)) return wrongKey;
        const result = await check(key, psk);
        if ("error" in result) throw new Error("It didn't answer");
        if ("halt" in result) {
          const now = await finds.ask(key);
          return now.says === "key" || now.says === "unclear"
            ? wrongKey
            : refused("changed");
        }
        return keep(key, psk, result.session);
      }
      const current = finds.said(key);
      if (
        (listed === "clear") !== (current === "clear") ||
        (listed === "older") !== (current === "older")
      ) {
        return refused("changed");
      }
      if (current === "older") {
        // Give the setup key on the same connection that confirmed the card.
        const now = await finds.ask(key, { keepClearSession: true });
        if (now.says === "unclear") throw new Error("It didn't answer");
        if (now.says !== "older" || !now.session) {
          if (now.says === "key" && hasKeptKey) {
            await forgetGiven(key);
            await finds.list();
          }
          return refused("changed");
        }
        const session = await giveOlderKey(key, now.session, given ?? newKey());
        return take(key, session);
      }
      if (current === "clear") {
        // It booted without advertising encryption. Check it as listed;
        // some firmware can take a key without ever advertising provisioning.
        const result = await check(key, null);
        if ("halt" in result) {
          if (hasKeptKey) await forgetGiven(key);
          finds.learn(key, "key");
          await finds.list();
          return refused(hasKeptKey ? "keyChanged" : "hasKey");
        }
        if ("error" in result) throw new Error("It didn't answer");
        return keep(key, null, result.session);
      }
      // Asked first every time, so nothing happens that its card didn't say.
      const now = await finds.ask(key, { keepSession: true });
      if (now.says === "closed") return refused("notWaiting");
      if (now.says === "key") {
        // It no longer takes the key Sanctum gave it, as after it was
        // flashed again or keyed by another app: that key is forgotten.
        if (hasKeptKey) {
          await forgetGiven(key);
          await finds.list();
          return refused("keyChanged");
        }
        return refused("hasKey");
      }
      // Older firmware after all, as one reset since it was given a key.
      // Another Add confirms the change before sending a setup key.
      if (now.says === "older") return refused("changed");
      // An answer in the clear, from a device whose record says it takes a
      // key, says only that it was busy or restarting, or that something
      // else answered: nothing is sent, and it's asked again.
      if (now.says !== "waits" || !now.session)
        throw new Error("It didn't answer");
      const session = await giveKey({
        mac: key,
        key: given ?? newKey(),
        session: now.session,
        address: () => addressOf(key),
        timings,
        // Kept before it's sent, so a device that took it while the
        // answer was lost isn't locked out.
        keep: keepZero(key),
      }).catch((error: unknown) => {
        finds.retry(key);
        throw error;
      });
      return take(key, session);
    },
  };
}

export type Adding = ReturnType<typeof createAdding>;
