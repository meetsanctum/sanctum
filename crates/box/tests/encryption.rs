//! The calls for encryption: the published vectors, and what an app or a device
//! that means harm could hand them.

mod support;

use serde_json::json;
use support::{Program, evaluate};

/// Hex both ways, and a call's error by its kind.
const TOOLS: &str = "
    const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
    const un = (text) => new Uint8Array((text.match(/../g) ?? []).map((two) => parseInt(two, 16)));
    const text = (words) => box.encodeUtf8(words);
    const failure = (work) => { try { work(); } catch (error) { return `${error}`; } return 'none'; };
";

fn answers(code: &str) -> serde_json::Value {
    evaluate(&format!("{TOOLS}{code}"))
}

#[test]
fn hashes_and_hmacs_are_the_standards() {
    // RFC 6234's abc, and RFC 4231's cases 1, 2, 3, 4, 6 and 7.
    let answered = answers(
        "const macs = [
           ['0b'.repeat(20), hex(text('Hi There'))],
           [hex(text('Jefe')), hex(text('what do ya want for nothing?'))],
           ['aa'.repeat(20), 'dd'.repeat(50)],
           ['0102030405060708090a0b0c0d0e0f10111213141516171819', 'cd'.repeat(50)],
           ['aa'.repeat(131), hex(text('Test Using Larger Than Block-Size Key - Hash Key First'))],
           ['aa'.repeat(131), hex(text('This is a test using a larger than block-size key and a larger than block-size data. The key needs to be hashed before being used by the HMAC algorithm.'))],
         ].flatMap(([key, bytes]) =>
           ['sha256', 'sha512'].map((hash) => hex(box.hmac(hash, un(key), un(bytes)))));
         return [hex(box.sha512(text('abc'))), hex(box.sha512(text(''))), ...macs];",
    );
    assert_eq!(
        answered,
        json!([
            "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f",
            "cf83e1357eefb8bdf1542850d66d8007d620e4050b5715dc83f4a921d36ce9ce47d0d13c5d85f2b0ff8318d2877eec2f63b931bd47417a81a538327af927da3e",
            "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7",
            "87aa7cdea5ef619d4ff0b4241a1d6cb02379f4e2ce4ec2787ad0b30545e17cdedaa833b7d6b8a702038b274eaea3f4e4be9d914eeb61f1702e696c203a126854",
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
            "164b7a7bfcf819e2e395fbe73b56e0a387bd64222e831fd610270cd7ea2505549758bf75c05a994a6d034f65f8f0e6fdcaeab1a34d4a6b4b636e070a38bce737",
            "773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe",
            "fa73b0089d56a284efb0f0756c890be9b1b5dbdd8ee81a3655f83e33b2279d39bf3e848279a722c806b485a47e67c807b946a337bee8942674278859e13292fb",
            "82558a389a443c0ea4cc819899f2083a85f0faa3e578f8077a2e3ff46729665b",
            "b0ba465637458c6990e5a8c5f61d4af7e576d97ff94b872de76f8050361ee3dba91ca5c11aa25eb4d679275cc5788063a5f19741120c4f2de2adebeb10a298dd",
            "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54",
            "80b24263c7c1a3ebb71493c1dd7be8b49b46d1f41b4aeec1121b013783f8f3526b56d037e05f2598bd0fd2215d6a1e5295e64f73f63f0aec8b915a985d786598",
            "9b09ffa71b942fcb27635fbcd5b0e944bfdc63644f0713938a7f51535c3a35e2",
            "e37b6a775dc87dbaa4dfa9f96e5e3ffddebd71f8867289865df5a32d20cdc944b6022cac3c4982b10d5eeb55c3e4de15134676fb6de0446065c97440fa8c6a58",
        ])
    );
}

#[test]
fn x25519_is_rfc_7748s() {
    let answered = answers(
        "const agree = (secret, theirs) => hex(box.x25519(un(secret), un(theirs)));
         const alice = '77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a';
         const bob = '5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb';
         const theirs = [alice, bob].map((secret) => hex(box.x25519Public(un(secret))));
         let k = un('09' + '00'.repeat(31)), u = k, once;
         for (let n = 0; n < 1000; n++) {
           [k, u] = [box.x25519(k, u), k];
           once ??= hex(k);
         }
         return [
           agree('a546e36bf0527c9d3b16154b82465edd62144c0ac1fc5a18506a2244ba449ac4',
             'e6db6867583030db3594c1a424b15f7c726624ec26b3353b10a903a6d0ab1c4c'),
           agree('4b66e9d4d1b4673c5ad22691957d6af5c11b6421e0ea01d42ca4169e7918ba0d',
             'e5210f12786811d3f4b7959d0538ae2c31dbe7106fc03c3efc4cd549c715a493'),
           once, hex(k), ...theirs, agree(alice, theirs[1]), agree(bob, theirs[0]),
         ];",
    );
    let shared = "4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742";
    assert_eq!(
        answered,
        json!([
            "c3da55379de9c6908e94ea4df28d084f32eccf03491c71f754b4075577a28552",
            "95cbde9476e8907d7aade45cb4b873f88b595a68799fa152e6f8f7647aac7957",
            "422c8e7a6227d7bca1350b3e2bb7279f7897b87bb6854b783c60e80311ae3079",
            "684cf59ba83309552800ef566f2f4d3c1c3887c49360e3875f2eb94d99532c51",
            "8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a",
            "de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f",
            shared,
            shared,
        ])
    );
}

/// Each of them gives all zeros with every secret, also with the last bit set,
/// which X25519 ignores.
#[test]
fn a_public_key_that_gives_no_secret_fails() {
    let answered = answers(
        "const ends = (first) => first + 'ff'.repeat(30) + '7f';
         const points = ['00'.repeat(32), '01' + '00'.repeat(31),
           'e0eb7a7c3b41b8ae1656e3faf19fc46ada098deb9c32b1fd866205165f49b800',
           '5f9c95bca3508c24b1d0b1559c83ef5b04445cc4581c8e86d8224eddd09f1157',
           ends('ec'), ends('ed'), ends('ee')];
         const failures = new Set();
         for (const point of points) for (const last of [0, 0x80]) for (let n = 0; n < 4; n++) {
           const theirs = un(point);
           theirs[31] |= last;
           failures.add(failure(() => box.x25519(box.random(32), theirs)));
         }
         return [...failures];",
    );
    assert_eq!(
        answered,
        json!(["Error: This public key gives no shared secret"])
    );
}

#[test]
fn ed25519_is_rfc_8032s_and_strict() {
    let answered = answers(
        "const vectors = [
           ['9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60', ''],
           ['4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb', '72'],
           ['c5aa8df43f9f837bedb7442f31dcb7b166d38535076f094b85ce3a2e0b4458f7', 'af82'],
           ['833fe62409237b9d62ec77587520911e9a759cec1d19755b7da901b96dca3d42', hex(box.sha512(text('abc')))],
         ].map(([seed, bytes]) => {
           const key = box.ed25519Public(un(seed));
           const signature = box.ed25519Sign(un(seed), un(bytes));
           return [hex(key), hex(signature), box.ed25519Verify(key, un(bytes), signature)];
         });
         const seed = box.random(32), key = box.ed25519Public(seed), bytes = text('unlock');
         const signature = box.ed25519Sign(seed, bytes);
         const bent = [];
         for (const which of [key, bytes, signature])
           for (let bit = 0; bit < 8 * which.length; bit++) {
             which[bit >> 3] ^= 1 << (bit & 7);
             if (box.ed25519Verify(key, bytes, signature)) bent.push(bit);
             which[bit >> 3] ^= 1 << (bit & 7);
           }
         // The same signature with its number written another way: plus the order.
         const order = 2n ** 252n + 27742317777372353535851937790883648493n;
         const number = (from) => from.reduceRight((sum, byte) => (sum << 8n) | BigInt(byte), 0n);
         const other = signature.slice();
         let more = number(signature.subarray(32)) + order;
         for (let at = 32; at < 64; at++, more >>= 8n) other[at] = Number(more & 255n);
         // A key that any bytes would seem signed with: the point that adds nothing.
         const nobody = un('01' + '00'.repeat(31));
         const forAll = un('58' + '66'.repeat(31) + '01' + '00'.repeat(31));
         return { vectors, bent, whole: box.ed25519Verify(key, bytes, signature),
           malleable: box.ed25519Verify(key, bytes, other),
           nobodys: box.ed25519Verify(nobody, bytes, forAll),
           noPoint: box.ed25519Verify(un('02' + '00'.repeat(31)), bytes, signature),
           empty: box.ed25519Verify(key, bytes, new Uint8Array(64)) };",
    );
    let vector = |key: &str, signature: &str| json!([key, signature, true]);
    assert_eq!(
        answered,
        json!({
            "vectors": [
                vector("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a",
                    "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b"),
                vector("3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c",
                    "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00"),
                vector("fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025",
                    "6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac18ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a"),
                vector("ec172b93ad5e563bf4932c70e1245034c35467ef2efd4d64ebf819683467e2bf",
                    "dc2a4459e7369633a52b1bf277839a00201009a3efbf3ecb69bea2186c26b58909351fc9ac90b3ecfdfbc7c66431e0303dca179c138ac17ad9bef1177331a704"),
            ],
            "bent": [], "whole": true, "malleable": false, "nobodys": false,
            "noPoint": false, "empty": false,
        })
    );
}

#[test]
fn sealing_is_rfc_8439s_and_one_changed_bit_opens_nothing() {
    let answered = answers(
        "const key = un(Array.from({ length: 32 }, (_, n) => (128 + n).toString(16)).join(''));
         const nonce = un('070000004041424344454647'), extra = un('50515253c0c1c2c3c4c5c6c7');
         const words = \"Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.\";
         const sealed = box.seal(key, nonce, extra, text(words));
         const bent = [];
         for (const [name, which] of Object.entries({ key, nonce, extra, sealed }))
           for (let bit = 0; bit < 8 * which.length; bit++) {
             which[bit >> 3] ^= 1 << (bit & 7);
             const opened = box.open(key, nonce, extra, sealed);
             if (opened !== null) bent.push(`${name} ${bit}`);
             which[bit >> 3] ^= 1 << (bit & 7);
           }
         const none = new Uint8Array();
         const empty = box.seal(key, nonce, none, none);
         const itself = box.seal(key, key.subarray(4, 16), key, key);
         return { sealed: hex(sealed), opened: box.decodeUtf8(box.open(key, nonce, extra, sealed)),
           bent, short: box.open(key, nonce, extra, sealed.subarray(0, -1)),
           empty: [empty.length, box.open(key, nonce, none, empty).length, box.open(key, nonce, extra, empty)],
           itself: hex(box.open(key, key.subarray(4, 16), key, itself)) === hex(key) };",
    );
    assert_eq!(
        answered,
        json!({
            "sealed": "d31a8d34648e60db7b86afbc53ef7ec2a4aded51296e08fea9e2b5a736ee62d63dbea45e8ca9671282fafb69da92728b1a71de0a9e060b2905d6a5b67ecd3b3692ddbd7f2d778b8c9803aee328091b58fab324e4fad675945585808b4831d7bc3ff4def08e4b7a9de576d26586cec64b61161ae10b594f09e26a7e902ecbd0600691",
            "opened": "Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.",
            "bent": [],
            "short": null,
            "empty": [16, 0, null],
            "itself": true,
        })
    );
}

#[test]
fn a_wrong_length_or_type_fails_and_names_no_secret() {
    let answered = answers(
        "let ran = 0;
         const sly = new Proxy(new Uint8Array(32), { get() { ran++; }, getPrototypeOf() { ran++; } });
         const detached = new Uint8Array(32); detached.buffer.transfer();
         const others = [undefined, null, 32, 'x'.repeat(32), [], new ArrayBuffer(32),
           new Uint8ClampedArray(32), new Uint16Array(16), sly, detached];
         const of = (length) => new Uint8Array(length).fill(1);
         const any = null;
         // What each takes: bytes of one length, or of any.
         const takes = { sha512: [any], x25519Public: [32], x25519: [32, 32], ed25519Public: [32],
           ed25519Sign: [32, any], ed25519Verify: [32, any, 64], seal: [32, 12, any, any],
           open: [32, 12, any, any] };
         const wrong = [], said = new Set();
         let tried = 0;
         const fails = (name, given, kinds) => {
           tried++;
           try { box[name](...given); wrong.push(`${name} took ${given.map((each) => each?.length)}`); }
           catch (error) {
             said.add(error.message);
             if (!kinds.includes(error.constructor)) wrong.push(`${name} threw ${error}`);
           }
         };
         for (const [name, lengths] of Object.entries(takes)) {
           const right = lengths.map((length) => of(length ?? 20));
           box[name === 'open' ? 'sha256' : name](...(name === 'open' ? [right[0]] : right.map((each, at) =>
             name === 'x25519' && at === 1 ? box.x25519Public(of(32)) : each)));
           lengths.forEach((length, at) => {
             for (const other of others) fails(name, right.with(at, other), other === detached ? [TypeError, RangeError] : [TypeError]);
             if (length) for (const n of [0, 1, length - 1, length + 1, 2 * length, 65536])
               fails(name, right.with(at, of(n)), [RangeError]);
           });
         }
         for (const hash of ['sha1', 'SHA256', '', 'sha256 ', undefined, 32, {}, null])
           fails('hmac', [hash, of(1), of(1)], [TypeError, RangeError]);
         for (const other of others) {
           fails('hmac', ['sha256', other, of(1)], [TypeError, RangeError]);
           fails('hmac', ['sha256', of(1), other], [TypeError, RangeError]);
         }
         for (const n of [0, 1, 15]) fails('open', [of(32), of(12), of(0), of(n)], [RangeError]);
         return { wrong, ran, tried: tried > 200, said: [...said].sort() };",
    );
    assert_eq!(answered["wrong"], json!([]));
    assert_eq!(
        (&answered["ran"], &answered["tried"]),
        (&json!(0), &json!(true))
    );
    let said = answered["said"].to_string();
    assert!(!said.contains("1,1") && !said.contains("0101"), "{said}");
}

#[test]
fn very_large_inputs_are_taken_up_to_a_limit_and_fail_past_it() {
    let mut program = Program::new();
    let bundle = "const box = sanctumBox; box.listen(() => {});
         const most = new Uint8Array(16 * 1024 * 1024).fill(7), over = new Uint8Array(most.length + 1);
         const key = most.slice(0, 32), nonce = most.slice(0, 12), none = new Uint8Array();
         const sealed = box.seal(key, nonce, none, most);
         const opened = box.open(key, nonce, none, sealed);
         const said = [
           () => box.seal(key, nonce, none, over), () => box.seal(key, nonce, over, none),
           () => box.open(key, nonce, none, new Uint8Array(over.length + 16)),
           () => box.open(key, nonce, over, sealed), () => box.hmac('sha256', over, none),
           () => box.ed25519Sign(key, over), () => box.ed25519Verify(key, over, most.slice(0, 64)),
         ].map((work) => { try { work(); return 'none'; } catch (error) { return `${error}`; } });
         const same = box.sha256(opened).join() === box.sha256(most).join();
         box.log(JSON.stringify([sealed.length, same, [...new Set(said)]]));";
    program.start_with(support::APP, bundle, 256);
    assert_eq!(
        program.answer(),
        json!([
            16 * 1024 * 1024 + 16,
            true,
            ["RangeError: This call takes up to 16 MB"]
        ])
    );
}
