import { getShell } from "./shell";

// A shell the core served itself, as on a wall display, is the build that
// came with the core: after the core is updated, the page is out of date.
// The live connection says the core's version each time it connects, so
// the page loads again when that differs from its embedded build version.
// A desktop app carries its own build, and a development server its own,
// so neither reloads.

/** Notes the core's version, and loads the page again once it changes. */
export function noteCoreVersion(
  version: string,
  reload: () => void = () => location.reload(),
) {
  const builtWith = import.meta.env.VITE_SANCTUM_VERSION;
  if (getShell().platform !== "web" || import.meta.env.DEV || !builtWith) {
    return;
  }
  if (version !== builtWith) {
    reload();
  }
}
