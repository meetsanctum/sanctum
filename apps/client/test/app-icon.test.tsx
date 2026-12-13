import { readFileSync } from "node:fs";

import { appIconSchema } from "@meetsanctum/app-sdk";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { AppIcon } from "../src/app-icon";

it.each(["unknown-glyph", "constructor"])(
  "uses the default icon for an unknown glyph: %s",
  (glyph) => {
    expect(
      renderToStaticMarkup(<AppIcon icon={{ glyph, color: "ember" }} />),
    ).toContain("lucide-app-window");
  },
);

describe("approved app artwork", () => {
  it.each([
    ["apple-home-devices.webp", "apple-home-devices"],
    ["energy.webp", "energy"],
    ["esphome.webp", "esphome"],
    ["ollama.webp", "ollama"],
    ["shelly.webp", "shelly"],
  ])("renders %s for its catalog manifest", (asset, catalogApp) => {
    const manifest = JSON.parse(
      readFileSync(
        new URL(
          `../../../catalog/apps/${catalogApp}/sanctum-app.json`,
          import.meta.url,
        ),
        "utf8",
      ),
    );
    const icon = appIconSchema.parse(manifest.icon);
    const markup = renderToStaticMarkup(
      <AppIcon appId={manifest.id} icon={icon} />,
    );
    expect(markup).toContain(`/app-icons/${asset}`);

    const fallback = renderToStaticMarkup(
      <AppIcon appId="sanctum.example" icon={icon} />,
    );
    expect(fallback).toContain(`lucide-${icon.glyph}`);
    expect(fallback).toContain(`background:var(--${icon.color})`);
    expect(fallback).not.toContain("<img");
  });

  it.each([
    ["settings", "graphite", "settings"],
    ["swatch-book", "ember", "moods"],
    ["sparkles", "blossom", "automations"],
    ["cloud-sun", "sky", "weather"],
    ["sun", "sun", "natural-light"],
    ["radio-tower", "graphite", "zigbee"],
    ["message-circle-more", "iris", "assistant"],
  ] as const)("renders %s/%s as %s artwork", (glyph, color, asset) => {
    const markup = renderToStaticMarkup(<AppIcon icon={{ glyph, color }} />);
    expect(markup).toContain(`/app-icons/${asset}.webp`);
    expect(markup).toContain('alt=""');
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).not.toContain("<svg");
    expect(markup).not.toContain("background:");
  });

  it("keeps the requested size when rendering artwork", () => {
    const markup = renderToStaticMarkup(
      <AppIcon
        icon={{ glyph: "settings", color: "graphite" }}
        className="size-6"
      />,
    );
    expect(markup).toContain("size-6");
    expect(markup).toContain("size-full");
    expect(markup).toContain('width="256" height="256"');
  });

  it("keeps a known glyph on its requested colour without borrowing another app's artwork", () => {
    const markup = renderToStaticMarkup(
      <AppIcon icon={{ glyph: "sparkles", color: "iris" }} />,
    );
    expect(markup).toContain("lucide-sparkles");
    expect(markup).toContain("background:var(--iris)");
    expect(markup).not.toContain("<img");
  });
});
