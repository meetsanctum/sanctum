#!/usr/bin/env node
// Records Shelly devices for the app's tests: reads each one once, what it
// is, its status, its configuration and its methods, then keeps what it
// sends for a while. It only reads. What would tell the device or the home
// apart is replaced with example values as it's written: its MAC address,
// serial number and id, its network's names and addresses, and where it is.
//
//   node scripts/record.mjs <seconds> <name>=<address> [<name>=<address> …]
//
// writes test/recordings/<name>.json for each, numbering the example MAC
// addresses in the order given.

import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const [seconds, ...devices] = process.argv.slice(2);
if (!Number(seconds) || devices.length === 0) {
  console.error("node scripts/record.mjs <seconds> <name>=<address> …");
  process.exit(1);
}

const reads = [
  "Shelly.GetDeviceInfo",
  "Shelly.GetStatus",
  "Shelly.GetConfig",
  "Shelly.ListMethods",
];

/** Opens the device's WebSocket and reads it, keeping what it sends after. */
function record(address) {
  return new Promise((done, failed) => {
    const socket = new WebSocket(`ws://${address}/rpc`);
    const started = Date.now();
    const answers = {};
    const updates = [];
    socket.onerror = () => failed(new Error(`${address} didn't answer`));
    socket.onopen = () => {
      reads.forEach((method, index) =>
        socket.send(
          JSON.stringify({ id: index + 1, src: "sanctum-record", method }),
        ),
      );
    };
    socket.onmessage = (message) => {
      const frame = JSON.parse(String(message.data));
      if (typeof frame.id === "number" && reads[frame.id - 1]) {
        answers[reads[frame.id - 1]] = frame.result ?? { error: frame.error };
      } else if (typeof frame.method === "string") {
        const at = Math.round((Date.now() - started) / 100) / 10;
        updates.push({ at, method: frame.method, params: frame.params });
      }
    };
    setTimeout(
      () => {
        socket.close();
        done({ answers, updates });
      },
      Number(seconds) * 1000,
    );
  });
}

// The values that tell a device or the home apart, each with the example
// value that takes its place, found in what the device said of itself.
function replacements(answers, index) {
  const info = answers["Shelly.GetDeviceInfo"];
  const status = answers["Shelly.GetStatus"] ?? {};
  const config = answers["Shelly.GetConfig"] ?? {};
  const mac = String(info.mac).toUpperCase();
  const example = `AABBCC0000${String(index + 1).padStart(2, "0")}`;
  const pairs = new Map();
  const add = (real, fake) => {
    if (typeof real === "string" && real.length > 0) pairs.set(real, fake);
  };
  const colons = (text) => text.match(/../g).join(":");
  add(mac, example);
  add(mac.toLowerCase(), example.toLowerCase());
  add(colons(mac), colons(example));
  add(colons(mac).toLowerCase(), colons(example).toLowerCase());
  // Its Bluetooth address, one below its Wi-Fi's on some models.
  add(
    status.ble?.mac,
    colons(`AABBCC0001${String(index + 1).padStart(2, "0")}`),
  );
  add(info.serial, `EXAMPLE${String(index + 1).padStart(4, "0")}`);
  add(info.batch_id, "00000");
  add(config.sys?.ext_sensor_id, "EXAMPLESENSOR");
  for (const part of Object.values(status)) {
    add(part?.device, "EXAMPLESENSOR");
  }
  for (const key of ["sta", "sta1", "ap"]) {
    add(config.wifi?.[key]?.ssid, key === "ap" ? info.id : "Home");
  }
  add(status.wifi?.ssid, "Home");
  add(status.wifi?.sta_ip, `192.168.1.${20 + index}`);
  add(status.wifi?.gw, "192.168.1.1");
  add(status.wifi?.nameserver, "192.168.1.1");
  add(status.eth?.ip, `192.168.1.${40 + index}`);
  return pairs;
}

// Replaces each value found, inside longer text too, and where the device
// is with an example place.
function anonymised(value, pairs) {
  if (typeof value === "string") {
    let text = value;
    for (const [real, fake] of pairs) text = text.split(real).join(fake);
    return text;
  }
  if (Array.isArray(value)) return value.map((each) => anonymised(each, pairs));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, each]) => {
        if (key === "lat") return [key, 46.95];
        if (key === "lon") return [key, 7.45];
        if (key === "unixtime" || key === "ts") return [key, each];
        return [anonymised(key, pairs), anonymised(each, pairs)];
      }),
    );
  }
  return value;
}

// All at once, so each recording spans the same minutes.
const recorded = await Promise.all(
  devices.map((each) => record(each.split("=")[1]).catch((error) => error)),
);
for (const [index, each] of devices.entries()) {
  const [name, address] = each.split("=");
  const result = recorded[index];
  if (result instanceof Error) {
    console.error(`${name}: ${result.message}`);
    continue;
  }
  const { answers, updates } = result;
  if (!answers["Shelly.GetDeviceInfo"]) {
    console.error(`${name}: no answer from ${address}`);
    continue;
  }
  const pairs = replacements(answers, index);
  const recording = anonymised(
    {
      deviceInfo: answers["Shelly.GetDeviceInfo"],
      status: answers["Shelly.GetStatus"],
      config: answers["Shelly.GetConfig"],
      methods: answers["Shelly.ListMethods"]?.methods ?? [],
      updates,
    },
    pairs,
  );
  const file = resolve(import.meta.dirname, `../test/recordings/${name}.json`);
  await writeFile(file, `${JSON.stringify(recording, null, 2)}\n`);
  console.log(`${name}: ${updates.length} updates in ${seconds} s`);
}
