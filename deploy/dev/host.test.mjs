import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const builder = "sanctum-host-15000";
const registryConfig =
  '[registry."host.docker.internal:15000"]\n  http = true\n';
const cappedConfig =
  registryConfig + '\n[worker.oci]\n  maxUsedSpace = "10GB"\n';
const inspection = `Name:          ${builder}
Driver:        docker-container

Nodes:
Name:           ${builder}0
Endpoint:       desktop-linux
Status:         running`;

function publish(
  t,
  { config = cappedConfig, current = inspection, ...env } = {},
  flag,
) {
  const root = mkdtempSync(join(tmpdir(), "sanctum-host-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, "bin");
  mkdirSync(bin);
  mkdirSync(join(root, "deploy/dev"), { recursive: true });
  copyFileSync(
    new URL("./host.sh", import.meta.url),
    join(root, "deploy/dev/host.sh"),
  );
  writeFileSync(join(root, "buildkitd.toml"), config);
  writeFileSync(join(root, "commands"), "");

  function stub(name, script) {
    writeFileSync(
      join(bin, name),
      `#!/usr/bin/env bash\nset -eu\n${script}\n`,
      {
        mode: 0o755,
      },
    );
  }

  stub(
    "docker",
    `
printf 'docker %s\n' "$*" >>"$TEST_DIR/commands"
case "$1 $2" in
  "buildx inspect")
    if [[ "$TEST_INSPECT_ERROR" ]]; then
      echo "$TEST_INSPECT_ERROR" >&2
      exit 1
    fi
    printf '%s\n' "$TEST_INSPECTION"
    ;;
  "context show") echo desktop-linux ;;
  "cp buildx_buildkit_${builder}0:/etc/buildkit/buildkitd.toml")
    [[ "$3" == - ]] || exit 1
    tar -cf - -C "$TEST_DIR" buildkitd.toml
    ;;
  "buildx create")
    [[ "$3 $4 $5 $6 $7" == "--name ${builder} --driver docker-container --buildkitd-config" ]] || exit 1
    cp "$8" "$TEST_DIR/created.toml"
    ;;
  "buildx rm"|"buildx build") ;;
  *) exit 1 ;;
esac`,
  );
  stub(
    "ssh",
    `
if [[ "$1" == -S && "$3 $4" == "-O exit" ]]; then
  echo "close tunnel" >>"$TEST_DIR/commands"
elif [[ " $* " == *" -N "* ]]; then
  [[ " $* " == *" ExitOnForwardFailure=yes "* && " $* " == *" -f "* ]] || exit 1
  [[ -z "$TEST_TUNNEL_ERROR" ]] || exit 1
  echo "open tunnel" >>"$TEST_DIR/commands"
else
  echo SANCTUM_CHANNEL=dev
fi`,
  );
  stub("nc", '[[ "$TEST_PORT_BUSY" ]]');
  stub("git", 'if [[ "$1" == rev-parse ]]; then echo 123abcd; fi');

  const result = spawnSync(
    "bash",
    ["deploy/dev/host.sh", "publish", ...(flag ? [flag] : [])],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 10_000,
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        SANCTUM_HOST: "pi@example.test",
        SANCTUM_HOST_TUNNEL_PORT: "15000",
        TEST_DIR: root,
        TEST_INSPECTION: current,
        TEST_INSPECT_ERROR: "",
        TEST_PORT_BUSY: "",
        TEST_TUNNEL_ERROR: "",
        ...env,
      },
    },
  );
  assert.ifError(result.error);
  const commands = readFileSync(join(root, "commands"), "utf8");
  return {
    status: result.status,
    stderr: result.stderr,
    commands,
    createdConfig: () => readFileSync(join(root, "created.toml"), "utf8"),
  };
}

test("reuses a capped builder even when Buildx omits the configuration", (t) => {
  const result = publish(t);

  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.commands, /docker buildx (rm|create)/);
  assert.match(
    result.commands,
    /docker buildx build --builder sanctum-host-15000/,
  );
});

test("creates a missing builder with the cache limit and HTTP registry", (t) => {
  const result = publish(t, {
    TEST_INSPECT_ERROR: `ERROR: no builder "${builder}" found`,
  });

  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.commands, /docker buildx rm/);
  assert.equal(result.createdConfig(), cappedConfig);
});

test("requires consent before replacing an uncapped builder", (t) => {
  const result = publish(t, { config: registryConfig });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /--replace-builder/);
  assert.doesNotMatch(result.commands, /docker buildx (rm|create|build)/);
  assert.match(result.commands, /close tunnel/);
});

test("replaces an uncapped builder after opening the tunnel and keeps its cache", (t) => {
  const result = publish(t, { config: registryConfig }, "--replace-builder");

  assert.equal(result.status, 0, result.stderr);
  assert.match(
    result.commands,
    /open tunnel\n[\s\S]*docker buildx rm --keep-state sanctum-host-15000\ndocker buildx create/,
  );
  assert.equal(result.createdConfig(), cappedConfig);
});

test("reads the saved configuration of a builder that has never started", (t) => {
  const savedConfig = cappedConfig
    .trimEnd()
    .split("\n")
    .map((line) => ` > ${line}`)
    .join("\n");
  const current = `${inspection.replace("running", "inactive")}\nFile#buildkitd.toml:\n${savedConfig}`;
  const result = publish(t, { current });

  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.commands, /docker (cp|buildx (rm|create))/);
});

for (const [description, options, message] of [
  [
    "Buildx reports a worker error",
    {
      current: inspection.replace(
        "Status:         running",
        "Error:          worker query timed out",
      ),
    },
    /worker query timed out/,
  ],
  [
    "Buildx inspection fails",
    { TEST_INSPECT_ERROR: "ERROR: context unavailable" },
    /context unavailable/,
  ],
  [
    "the configuration is unavailable",
    { current: inspection.replace("running", "inactive") },
    /Could not read the BuildKit configuration/,
  ],
  [
    "the driver differs",
    { current: inspection.replace("docker-container", "kubernetes") },
    /Builder name collision/,
  ],
  [
    "the endpoint differs",
    { current: inspection.replace("desktop-linux", "another-context") },
    /Builder name collision/,
  ],
  [
    "the builder has two nodes",
    {
      current: `${inspection}\nName:           other\nEndpoint:       another-context\nStatus:         running`,
    },
    /Builder name collision/,
  ],
  [
    "the registry differs",
    { config: cappedConfig.replace(":15000", ":15001") },
    /Builder name collision/,
  ],
]) {
  test(`leaves the builder alone when ${description}`, (t) => {
    const result = publish(t, options, "--replace-builder");

    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
    assert.doesNotMatch(result.commands, /docker buildx (rm|create|build)/);
  });
}

for (const options of [{ TEST_PORT_BUSY: "1" }, { TEST_TUNNEL_ERROR: "1" }]) {
  test(`leaves the builder alone when ${options.TEST_PORT_BUSY ? "the port is busy" : "SSH fails to open the tunnel"}`, (t) => {
    const result = publish(
      t,
      { config: registryConfig, ...options },
      "--replace-builder",
    );

    assert.equal(result.status, 1);
    assert.doesNotMatch(result.commands, /docker /);
  });
}
