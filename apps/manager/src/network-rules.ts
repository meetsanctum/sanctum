import { assertManaged, managedLabels } from "./docker-resources.js";
import {
  inspectContainer,
  type DockerClientLike,
  type WaitableContainerLike,
} from "./docker.js";

// Docker's answer for a container's logs, as text: dockerode hands over one
// that reads as JSON, as nft -j's does, already parsed.
function textOf(logs: unknown) {
  if (Buffer.isBuffer(logs)) return logs.toString("utf8");
  if (typeof logs === "string") return logs;
  return JSON.stringify(logs) ?? "";
}

// Only this short-lived helper has NET_ADMIN, inside the holder's network.
export async function networkRules(
  docker: DockerClientLike,
  image: () => Promise<string>,
  name: string,
  role: string,
  labels: Record<string, string>,
  holder: string,
  script: string,
  rules = "",
) {
  const stale = await inspectContainer(docker, name);
  if (stale) {
    assertManaged({ labels: stale.Config.Labels, name }, role);
    await docker.getContainer(stale.Id).remove({ force: true });
  }
  const { id } = await docker.createContainer({
    name,
    Image: await image(),
    Cmd: ["sh", "-c", script],
    Env: [`SANCTUM_RULES=${rules}`],
    // Its output, unframed, as its logs.
    Tty: true,
    Labels: { ...managedLabels(role), ...labels },
    HostConfig: {
      NetworkMode: `container:${holder}`,
      CapDrop: ["ALL"],
      CapAdd: ["NET_ADMIN"],
      SecurityOpt: ["no-new-privileges"],
      ReadonlyRootfs: true,
      RestartPolicy: { Name: "no" },
    },
  });
  const container = docker.getContainer(id) as WaitableContainerLike & {
    logs: (options: { stdout: boolean; stderr: boolean }) => Promise<unknown>;
  };
  try {
    await container.start();
    const { StatusCode } = await container.wait();
    const output = textOf(await container.logs({ stdout: true, stderr: true }));
    return { code: StatusCode, output };
  } finally {
    await container.remove({ force: true }).catch(() => undefined);
  }
}
