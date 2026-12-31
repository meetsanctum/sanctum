import {
  diffieHellman,
  generateKeyPairSync,
  randomBytes,
  sign,
  verify,
  type KeyObject,
} from "node:crypto";

import { SRP, SrpServer } from "fast-srp-hap";

import "./powers.js";

// The library keeps what it speaks to itself; a fake box speaks the same.
import {
  opened,
  sealed,
} from "../node_modules/@meetsanctum/apple-home-connect/dist/auth/setup.js";
import {
  ed25519PublicKeyFromRaw,
  hkdfSha512,
  x25519PublicKeyFromRaw,
} from "../node_modules/@meetsanctum/apple-home-connect/dist/util/crypto.js";
import {
  TlvTag,
  tlvDecode,
  tlvEncode,
  type TlvData,
} from "../node_modules/@meetsanctum/apple-home-connect/dist/util/tlv.js";

// A box's side of HAP's pairings, which AirPlay and Companion share: with the
// code on its screen, without one as a HomePod, and with the keys of an
// earlier pairing. Ported from apple-home-connect's own tests.

/** Takes one message of a pairing and answers it. */
export type Step = (body: Buffer) => Promise<Buffer>;

export const stepOf = (body: Buffer) => tlvDecode(body)[TlvTag.SeqNo]?.[0];
export const isTransient = (body: Buffer) =>
  tlvDecode(body)[TlvTag.Flags]?.[0] === 0x10;

const message = (step: number, more: TlvData = {}) =>
  tlvEncode({ [TlvTag.SeqNo]: Buffer.from([step]), ...more });

/** HAP's error 2, "authentication", in one step's answer. */
export const refusal = (step: number, error = 2) =>
  message(step, { [TlvTag.Error]: Buffer.from([error]) });

const rawKey = (key: KeyObject) =>
  Buffer.from(key.export({ type: "spki", format: "der" })).subarray(-32);

function srpOf(code: string) {
  const salt = randomBytes(16);
  const srp = new SrpServer(
    SRP.params.hap,
    salt,
    Buffer.from("Pair-Setup"),
    Buffer.from(code),
    randomBytes(32),
  );
  return {
    m2: () =>
      message(2, {
        [TlvTag.Salt]: salt,
        [TlvTag.PublicKey]: srp.computeB(),
      }),
    /** The session's key, or nothing where the code was another. */
    read(m3: Buffer) {
      const tlv = tlvDecode(m3);
      srp.setA(tlv[TlvTag.PublicKey]!);
      try {
        srp.checkM1(tlv[TlvTag.Proof]!);
      } catch {
        return undefined;
      }
      return Buffer.from(srp.computeK());
    },
    m4: () => message(4, { [TlvTag.Proof]: srp.computeM2() }),
  };
}

export class PairingServer {
  readonly #keys = generateKeyPairSync("ed25519");
  readonly #publicKey = rawKey(this.#keys.publicKey);
  /** Each client's public key, by the id it gave itself. */
  readonly #clients = new Map<string, Buffer>();

  constructor(private readonly id: string) {}

  /** `entered` hears whether the code was right, and may refuse all the same. */
  setup(
    code: string,
    entered: (isRight: boolean) => Promise<void>,
    paired: (clientId: string) => void,
  ): Step {
    const srp = srpOf(code);
    let key: Buffer | undefined;
    return async (body) => {
      const step = stepOf(body);
      if (step === 1) return srp.m2();
      if (step === 3) {
        key = srp.read(body);
        await entered(key !== undefined);
        return key ? srp.m4() : refusal(4);
      }
      if (step !== 5 || !key) throw new Error(`No step ${step} of a pairing`);
      const derive = (what: string) =>
        hkdfSha512(
          key!,
          `Pair-Setup-${what}-Salt`,
          `Pair-Setup-${what}-Info`,
          32,
        );
      const encryption = await derive("Encrypt");
      const inner = tlvDecode(
        opened(
          encryption,
          "PS-Msg05",
          tlvDecode(body)[TlvTag.EncryptedData]!,
          "M5",
        ),
      );
      const clientId = inner[TlvTag.Identifier]!;
      const clientKey = inner[TlvTag.PublicKey]!;
      const signed = Buffer.concat([
        await derive("Controller-Sign"),
        clientId,
        clientKey,
      ]);
      const signature = inner[TlvTag.Signature]!;
      if (
        !verify(null, signed, ed25519PublicKeyFromRaw(clientKey), signature)
      ) {
        return refusal(6);
      }
      this.#clients.set(clientId.toString(), clientKey);
      paired(clientId.toString());
      const id = Buffer.from(this.id);
      const ours = Buffer.concat([
        await derive("Accessory-Sign"),
        id,
        this.#publicKey,
      ]);
      const reply = tlvEncode({
        [TlvTag.Identifier]: id,
        [TlvTag.PublicKey]: this.#publicKey,
        [TlvTag.Signature]: sign(null, ours, this.#keys.privateKey),
      });
      return message(6, {
        [TlvTag.EncryptedData]: sealed(encryption, "PS-Msg06", reply),
      });
    };
  }

  /** A pairing without a code on a screen, which leaves no keys. */
  transient(paired: (secret: Buffer) => void): Step {
    const srp = srpOf("3939");
    return async (body) => {
      if (stepOf(body) === 1) return srp.m2();
      const key = srp.read(body);
      if (!key) return refusal(4);
      paired(key);
      return srp.m4();
    };
  }

  /** `known` lets the client in, or not. */
  verify(
    known: (clientId: string) => Promise<boolean>,
    verified: (secret: Buffer) => void,
  ): Step {
    const { publicKey, privateKey } = generateKeyPairSync("x25519");
    const ours = rawKey(publicKey);
    let theirs: Buffer;
    let shared: Buffer;
    let key: Buffer;
    return async (body) => {
      const tlv = tlvDecode(body);
      if (stepOf(body) === 1) {
        theirs = tlv[TlvTag.PublicKey]!;
        shared = diffieHellman({
          privateKey,
          publicKey: x25519PublicKeyFromRaw(theirs),
        });
        key = await hkdfSha512(
          shared,
          "Pair-Verify-Encrypt-Salt",
          "Pair-Verify-Encrypt-Info",
          32,
        );
        const id = Buffer.from(this.id);
        const signed = Buffer.concat([ours, id, theirs]);
        const inner = tlvEncode({
          [TlvTag.Identifier]: id,
          [TlvTag.Signature]: sign(null, signed, this.#keys.privateKey),
        });
        return message(2, {
          [TlvTag.PublicKey]: ours,
          [TlvTag.EncryptedData]: sealed(key, "PV-Msg02", inner),
        });
      }
      const inner = tlvDecode(
        opened(key, "PV-Msg03", tlv[TlvTag.EncryptedData]!, "M3"),
      );
      const id = inner[TlvTag.Identifier]!;
      const clientKey = this.#clients.get(id.toString());
      const signed = Buffer.concat([theirs, id, ours]);
      const isTheirs =
        clientKey !== undefined &&
        verify(
          null,
          signed,
          ed25519PublicKeyFromRaw(clientKey),
          inner[TlvTag.Signature]!,
        );
      if (!isTheirs || !(await known(id.toString()))) return refusal(4);
      verified(shared);
      return message(4);
    };
  }
}
