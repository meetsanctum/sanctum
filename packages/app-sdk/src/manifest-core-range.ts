import subset from "semver/ranges/subset.js";
import validRange from "semver/ranges/valid.js";

import type { StaticManifest } from "./index.js";
import { hasLocalizedManifestWords } from "./manifest-words.js";

/** Translation objects require the app API that reads them. */
export function assertManifestWordsFit(manifest: StaticManifest) {
  const minimum = "2.1.0";
  if (
    hasLocalizedManifestWords(manifest) &&
    (!validRange(manifest.core) ||
      !subset(manifest.core, `>=${minimum}`, { includePrerelease: true }))
  ) {
    throw new Error(
      `An app with localized words needs a core range from ${minimum} or newer`,
    );
  }
}
