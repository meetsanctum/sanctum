//! The calls for encryption, by RustCrypto's and dalek's libraries. Nothing
//! here is a cipher or a curve of our own.
//!
//! The engine's shim has checked every length and answers a wrong one with an
//! error in the app. What comes here with one all the same didn't come from the
//! shim, and ends the box. No error says anything of a key or a message.

use chacha20poly1305::aead::inout::InOutBuf;
use chacha20poly1305::{AeadInOut, ChaCha20Poly1305, KeyInit, Nonce, Tag};
use ed25519_dalek::{Signature, Signer, SigningKey, VerifyingKey};
use hmac::{Hmac, Mac};
use sha2::{Digest, Sha256, Sha512};
use wasmtime::{Caller, Linker, Result};
use x25519_dalek::{PublicKey, StaticSecret};

use crate::calls::{BOX, HASHED_AT_ONCE, Host, parts, read, room};
use crate::ending::Ending;
use crate::limits;

const TAG: usize = 16;

/// The bytes at `at` of something that has one length.
fn fixed<const N: usize>(memory: &[u8], at: u32) -> Result<&[u8; N], Ending> {
    let bytes = read(memory, at, N as u32)?;
    Ok(bytes.try_into().expect("as many as were read"))
}

/// Bytes of any length that one call may take.
fn message(memory: &[u8], at: u32, length: u32) -> Result<&[u8], Ending> {
    if length as usize > limits::SECRET_BYTES {
        return Err(Ending::failed("Its engine gave too much to encrypt"));
    }
    read(memory, at, length)
}

/// The HMAC of the bytes, looking at the clock between parts of them.
fn hmac<M: Mac + KeyInit>(key: &[u8], bytes: &[u8], host: &Host) -> Result<Vec<u8>, Ending> {
    let mut mac = <M as KeyInit>::new_from_slice(key).expect("HMAC takes a key of any length");
    for part in bytes.chunks(HASHED_AT_ONCE) {
        mac.update(part);
        host.check_time()?;
    }
    Ok(mac.finalize().into_bytes().to_vec())
}

/// Whether this is the key's one signature of the bytes: no other can be made
/// from it, and a key that would take one for any bytes takes none.
fn is_signed(key: &[u8; 32], bytes: &[u8], signature: &[u8; 64]) -> bool {
    VerifyingKey::from_bytes(key).is_ok_and(|key| {
        key.verify_strict(bytes, &Signature::from_bytes(signature))
            .is_ok()
    })
}

/// A cipher with its nonce and the bytes that are signed along, and where in
/// the box's memory it works.
struct Sealing<'a> {
    cipher: ChaCha20Poly1305,
    nonce: Nonce,
    extra: Vec<u8>,
    bytes: &'a mut [u8],
    tag: &'a mut [u8; TAG],
}

impl<'a> Sealing<'a> {
    /// `length` counts the bytes without the tag, which follows them.
    fn at(
        memory: &'a mut [u8],
        [key, nonce, extra, at]: [u32; 4],
        lengths: [u32; 2],
    ) -> Result<Self, Ending> {
        let [extra_length, length] = lengths;
        let cipher = ChaCha20Poly1305::new(fixed::<32>(memory, key)?.into());
        let nonce = Nonce::from(*fixed::<12>(memory, nonce)?);
        let extra = message(memory, extra, extra_length)?.to_vec();
        message(memory, at, length)?;
        let sealed = room(memory, at, length + TAG as u32)?;
        let (bytes, tag) = sealed
            .split_last_chunk_mut::<TAG>()
            .expect("longer than a tag");
        Ok(Self {
            cipher,
            nonce,
            extra,
            bytes,
            tag,
        })
    }

    fn seal(self) {
        let bytes = InOutBuf::from(self.bytes);
        let tag = self
            .cipher
            .encrypt_inout_detached(&self.nonce, &self.extra, bytes)
            .expect("fewer bytes than the cipher's 256 GB");
        *self.tag = tag.into();
    }

    /// Leaves the bytes as they were where the tag doesn't hold.
    fn open(self) -> bool {
        let bytes = InOutBuf::from(self.bytes);
        let tag = Tag::from(*self.tag);
        self.cipher
            .decrypt_inout_detached(&self.nonce, &self.extra, bytes, &tag)
            .is_ok()
    }
}

pub fn add(linker: &mut Linker<Host>) -> Result<()> {
    type Call<'a> = Caller<'a, Host>;
    linker.func_wrap(
        BOX,
        "sha512",
        |mut call: Call, at: u32, length: u32, to: u32| {
            let (memory, host) = parts(&mut call)?;
            let mut hash = Sha512::new();
            for part in read(memory, at, length)?.chunks(HASHED_AT_ONCE) {
                hash.update(part);
                host.check_time()?;
            }
            room(memory, to, 64)?.copy_from_slice(&hash.finalize());
            Ok(())
        },
    )?;
    linker.func_wrap(
        BOX,
        "hmac",
        |mut call: Call, size: u32, key: u32, key_length: u32, at: u32, length: u32, to: u32| {
            let (memory, host) = parts(&mut call)?;
            let key = message(memory, key, key_length)?;
            let bytes = read(memory, at, length)?;
            let mac = match size {
                32 => hmac::<Hmac<Sha256>>(key, bytes, host)?,
                64 => hmac::<Hmac<Sha512>>(key, bytes, host)?,
                _ => return Err(Ending::failed("Its engine named no hash").into()),
            };
            room(memory, to, size)?.copy_from_slice(&mac);
            Ok(())
        },
    )?;
    linker.func_wrap(
        BOX,
        "x25519_public",
        |mut call: Call, secret: u32, to: u32| {
            let (memory, _) = parts(&mut call)?;
            let secret = StaticSecret::from(*fixed(memory, secret)?);
            room(memory, to, 32)?.copy_from_slice(PublicKey::from(&secret).as_bytes());
            Ok(())
        },
    )?;
    linker.func_wrap(
        BOX,
        "x25519",
        |mut call: Call, secret: u32, theirs: u32, to: u32| {
            let (memory, _) = parts(&mut call)?;
            let secret = StaticSecret::from(*fixed(memory, secret)?);
            let theirs = PublicKey::from(*fixed(memory, theirs)?);
            let shared = secret.diffie_hellman(&theirs);
            // All zeros, whatever the secret was, for a few of their keys.
            if !shared.was_contributory() {
                return Ok(0);
            }
            room(memory, to, 32)?.copy_from_slice(shared.as_bytes());
            Ok(1)
        },
    )?;
    linker.func_wrap(
        BOX,
        "ed25519_public",
        |mut call: Call, seed: u32, to: u32| {
            let (memory, _) = parts(&mut call)?;
            let key = SigningKey::from_bytes(fixed(memory, seed)?);
            room(memory, to, 32)?.copy_from_slice(key.verifying_key().as_bytes());
            Ok(())
        },
    )?;
    linker.func_wrap(
        BOX,
        "ed25519_sign",
        |mut call: Call, seed: u32, at: u32, length: u32, to: u32| {
            let (memory, _) = parts(&mut call)?;
            let key = SigningKey::from_bytes(fixed(memory, seed)?);
            let signature = key.sign(message(memory, at, length)?);
            room(memory, to, 64)?.copy_from_slice(&signature.to_bytes());
            Ok(())
        },
    )?;
    linker.func_wrap(
        BOX,
        "ed25519_verify",
        |mut call: Call, key: u32, at: u32, length: u32, signature: u32| {
            let (memory, _) = parts(&mut call)?;
            let bytes = message(memory, at, length)?;
            let signed = is_signed(fixed(memory, key)?, bytes, fixed(memory, signature)?);
            Ok(i32::from(signed))
        },
    )?;
    linker.func_wrap(
        BOX,
        "seal",
        |mut call: Call,
         key: u32,
         nonce: u32,
         extra: u32,
         extra_length: u32,
         at: u32,
         length: u32| {
            let (memory, _) = parts(&mut call)?;
            Sealing::at(memory, [key, nonce, extra, at], [extra_length, length])?.seal();
            Ok(())
        },
    )?;
    linker.func_wrap(
        BOX,
        "open",
        |mut call: Call,
         key: u32,
         nonce: u32,
         extra: u32,
         extra_length: u32,
         at: u32,
         length: u32| {
            let (memory, _) = parts(&mut call)?;
            let sealed = Sealing::at(memory, [key, nonce, extra, at], [extra_length, length])?;
            Ok(i32::from(sealed.open()))
        },
    )?;
    Ok(())
}
