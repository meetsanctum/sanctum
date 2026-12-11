import { fileURLToPath } from "node:url";
import { build } from "vite";
import { expect, it } from "vitest";

it("ships Inter's semibold face and the WOFF2 file from the client's entry point", async () => {
  const result = await build({
    root: fileURLToPath(new URL("..", import.meta.url)),
    logLevel: "silent",
    build: { write: false },
  });
  const assets = [result]
    .flat()
    .flatMap((bundle) => ("output" in bundle ? bundle.output : []))
    .filter((file) => file.type === "asset");
  const css = assets
    .filter((file) => file.fileName.endsWith(".css"))
    .map((file) => String(file.source))
    .join("\n");
  const face =
    css.match(/@font-face\{[^{}]*inter-latin-600-normal-[^{}]*\}/)?.[0] ?? "";
  expect(face).toMatch(/font-family:["']?Inter["']?[;}]/);
  expect(face).toMatch(/font-style:normal[;}]/);
  expect(face).toMatch(/font-weight:600[;}]/);
  const name = face.match(/inter-latin-600-normal-[\w-]+\.woff2/)?.[0];
  expect(name).toBeDefined();
  const font = assets.find((file) => file.fileName === `assets/${name}`);
  expect(font).toBeDefined();
  expect(Buffer.from(font!.source).subarray(0, 4).toString()).toBe("wOF2");
}, 120_000);
