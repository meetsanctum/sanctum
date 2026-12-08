import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, it } from "vitest";
import AppAnswer from "../src/components/AppAnswer.astro";
import type { Answer } from "../src/components/devices-by-app";

async function spokenAnswer(answer: NonNullable<Answer>) {
  const container = await AstroContainer.create();
  const element = document.createElement("div");
  element.innerHTML = await container.renderToString(AppAnswer, {
    props: { answer },
  });

  expect(element.querySelector("svg")?.getAttribute("aria-hidden")).toBe(
    "true",
  );
  element
    .querySelectorAll('[aria-hidden="true"], [hidden], [inert]')
    .forEach((hidden) => hidden.remove());
  return element.textContent?.replace(/\s+/g, " ").trim();
}

describe("an app's answer", () => {
  it.each([
    ["yes", "Yes"],
    ["partly", "Partly"],
    ["no", "No"],
    ["none", "Doesn't apply"],
  ] as const)(
    "keeps the %s status alongside a note for screen readers",
    async (mark, status) => {
      expect(await spokenAnswer({ mark, note: "Some devices only" })).toBe(
        `${status}: Some devices only`,
      );
    },
  );

  it("gives screen readers text when only the doesn't apply mark is visible", async () => {
    expect(await spokenAnswer({ mark: "none" })).toBe("Doesn't apply");
  });
});
