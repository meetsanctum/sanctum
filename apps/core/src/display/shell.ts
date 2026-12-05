import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { readdir, readFile } from "node:fs/promises";
import { extname, join, relative, sep } from "node:path";

// The shell a wall display loads from the display port: the client built
// into the core's image. A request is answered only by a file the index
// found there, so no part of an address becomes a path on disk. Files under
// assets/ carry their content's hash in their names and are kept a year;
// everything else is asked for again, so a display gets a new build after
// an update. A file's gzip copy beside it, made with the image, goes to a
// display that takes gzip, so a slow one loads less.

const types: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

type ShellFile = { path: string; type: string; gzip: string | null };

async function indexShell(dir: string) {
  const files = new Map<string, ShellFile>();
  let entries;
  try {
    entries = await readdir(dir, { recursive: true, withFileTypes: true });
  } catch {
    // An image without the client, as a test's core: nothing to serve.
    return files;
  }
  const names = new Set(
    entries
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name)),
  );
  for (const path of names) {
    const type = types[extname(path)];
    if (!type) continue;
    const name = relative(dir, path).split(sep).join("/");
    const gzip = names.has(`${path}.gz`) ? `${path}.gz` : null;
    files.set(name, { path, type, gzip });
  }
  return files;
}

const takesGzip = (request: FastifyRequest) =>
  /\bgzip\b/.test(String(request.headers["accept-encoding"] ?? ""));

export function registerShell(app: FastifyInstance, options: { dir: string }) {
  let index: Promise<Map<string, ShellFile>> | undefined;
  const files = () => (index ??= indexShell(options.dir));

  async function send(
    request: FastifyRequest,
    reply: FastifyReply,
    name: string,
    file: ShellFile,
  ) {
    const gzip = file.gzip && takesGzip(request);
    const body = await readFile(gzip ? file.gzip! : file.path);
    reply
      .header("content-type", file.type)
      .header("x-content-type-options", "nosniff")
      .header("vary", "accept-encoding")
      .header(
        "cache-control",
        name.startsWith("assets/")
          ? "public, max-age=31536000, immutable"
          : "no-cache",
      );
    if (gzip) reply.header("content-encoding", "gzip");
    if (file.type.startsWith("text/html")) {
      reply
        .header("content-security-policy", "frame-ancestors 'none'")
        .header("x-frame-options", "DENY");
    }
    return reply.send(body);
  }

  const shell = async (request: FastifyRequest, reply: FastifyReply) => {
    const path = request.url.split("?")[0]!;
    const notFound = () =>
      reply
        .code(404)
        .header("cache-control", "no-store")
        .send({ error: "not_found" });
    // The API's and app pages' own addresses never fall back to the shell.
    if (path.startsWith("/api/") || path.startsWith("/pages/")) {
      return notFound();
    }
    const all = await files();
    let name: string;
    try {
      name = decodeURIComponent(path.slice(1));
    } catch {
      return notFound();
    }
    const file = all.get(name);
    if (file) return send(request, reply, name, file);
    // A page of the shell's own, such as a room's, loads the shell; a file
    // that isn't there stays missing.
    const entry = all.get("index.html");
    if (!entry || extname(name) !== "") return notFound();
    return send(request, reply, "index.html", entry);
  };

  const open = { config: { public: true } };
  app.get("/", open, shell);
  app.get("/*", open, shell);
}

// Shelly displays check this form before opening the shell in their browser.
export function registerDisplayHandshake(app: FastifyInstance) {
  app.post(
    "/auth/login_flow",
    { config: { public: true } },
    async (_request, reply) =>
      reply.header("cache-control", "no-store").send({
        type: "form",
        flow_id: "0".repeat(32),
        handler: ["homeassistant", null],
        step_id: "init",
        data_schema: [
          { type: "string", name: "username", required: true },
          { type: "string", name: "password", required: true },
        ],
        errors: {},
        description_placeholders: null,
        last_step: null,
        preview: null,
      }),
  );
}
