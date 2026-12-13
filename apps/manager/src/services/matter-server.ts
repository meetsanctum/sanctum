import { readMacvlan } from "./macvlan.js";
import { stacked } from "../stack.js";
import type { ServiceDefinition } from "./registry.js";

// Open Home Foundation Matter Server 1.6.1, the index for arm64 and amd64.
export const matterImage =
  "ghcr.io/matter-js/matterjs-server@sha256:5591f9f65926ca4b13b34cfd9c9888cb9d9ee9f147fe0b04c8e025cbeeee0eb7";
const name = "matter-server";
const data = stacked("sanctum-matter-server-data");
const socket = {
  volume: stacked("sanctum-matter-server-socket"),
  // The image prepares this directory for the same unprivileged uid as apps.
  directory: "/home/node",
  path: "/run/matter-server",
};
const file = "server.sock";

export function matterServer(setting: string | undefined): ServiceDefinition {
  const macvlan = readMacvlan(setting);
  return {
    name,
    needs: [],
    forApps: true,
    memoryMb: 256,
    readyWhenHealthy: true,
    dataVolumes: [data],
    lan: {
      app: "sanctum.matter",
      scopes: ["udp", "ipv6", "multicast"],
      network: stacked("sanctum-matter-server-lan"),
      prefixes: macvlan
        ? [macvlan.ipv4.subnet, macvlan.ipv6.subnet, "fe80::/10"]
        : [],
      macvlan,
      socket,
    },
    connection: () => ({ unix: { path: `${socket.path}/${file}` } }),
    spec: () => {
      if (!macvlan) return { problem: "Missing or invalid SANCTUM_MATTER_LAN" };
      return {
        image: matterImage,
        env: [
          `LISTEN_ADDRESS=${socket.directory}/${file}`,
          "HOME=/data",
          "STORAGE_PATH=/data",
          "PRIMARY_INTERFACE=eth0",
          "DCL_OFFLINE=true",
          "DISABLE_OTA=true",
          "DISABLE_DASHBOARD=true",
        ],
        volumes: [{ name: data, target: "/data" }],
        preserveIdentity: true,
        // The socket is disposable. Only controller data belongs in a rollback copy.
        socket,
        healthcheck: {
          Test: ["CMD", "/usr/local/bin/healthcheck.sh"],
          Interval: 15_000_000_000,
          Timeout: 6_000_000_000,
          StartPeriod: 60_000_000_000,
          StartInterval: 3_000_000_000,
          Retries: 3,
        },
      };
    },
  };
}
