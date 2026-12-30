//! The calls for devices: opening a connection to one, and the hash that the
//! handshake of a WebSocket needs.

use sha1::{Digest, Sha1};
use wasmtime::{Caller, Linker, Result};

use crate::calls::{BOX, HASHED_AT_ONCE, Host, parts, read, room};

pub fn add(linker: &mut Linker<Host>) -> Result<()> {
    type Call<'a> = Caller<'a, Host>;
    linker.func_wrap(
        BOX,
        "connect",
        |mut call: Call, at: u32, length: u32, port: f64| {
            let (memory, host) = parts(&mut call)?;
            let id = host.next_link();
            let address = read(memory, at, length)?;
            host.devices.connect(id, address, port)?;
            Ok(id as f64)
        },
    )?;
    linker.func_wrap(
        BOX,
        "sha1",
        |mut call: Call, at: u32, length: u32, to: u32| {
            let (memory, host) = parts(&mut call)?;
            let mut hash = Sha1::new();
            for part in read(memory, at, length)?.chunks(HASHED_AT_ONCE) {
                hash.update(part);
                host.check_time()?;
            }
            room(memory, to, 20)?.copy_from_slice(&hash.finalize());
            Ok(())
        },
    )?;
    Ok(())
}
