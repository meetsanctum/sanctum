// @vitest-environment jsdom
import type { Hearing } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { button, fakeClient, press, show, speaker, text } from "./page-support";

// The page says how long conversations are kept, as the settings say, and
// deletes them all only once asked again.

const ready: Hearing = {
  state: "ready",
  language: "en",
  speechLanguage: "en",
  activeLanguage: "en",
};
const office = speaker("s", "Office Speaker", "office");

describe("the Conversations section", () => {
  it.each([
    [
      { archiveAfter: "30", deleteAfter: "30" },
      "Conversations move to Archived after 30 days without use, and are deleted 30 days later.",
    ],
    [
      { archiveAfter: "90", deleteAfter: "never" },
      "Conversations move to Archived after 90 days without use, and stay there.",
    ],
    [
      { archiveAfter: "never", deleteAfter: "60" },
      "Conversations stay until you delete them. Archived ones are deleted after 60 days.",
    ],
  ])("says how long they're kept with %o", async (settings, line) => {
    const { client } = fakeClient({
      hearing: ready,
      devices: [office],
      settings,
    });
    await show(client);
    expect(text()).toContain(line);
  });

  it("deletes them all once asked again, or keeps them", async () => {
    const { client, call } = fakeClient({ hearing: ready, devices: [office] });
    await show(client);
    await press("Delete all conversations");
    expect(text()).toContain(
      "Delete every conversation, archived ones too? This can't be undone.",
    );
    await press("Keep");
    expect(call).not.toHaveBeenCalledWith("assistant.deleteThreads", {});
    expect(button("Delete all conversations")).toBeDefined();

    await press("Delete all conversations");
    await press("Delete");
    expect(call).toHaveBeenCalledWith("assistant.deleteThreads", {});
    expect(text()).not.toContain("This can't be undone.");
  });

  it("shows on the page before there's a smart speaker", async () => {
    const { client } = fakeClient({
      hearing: { ...ready, state: "no_speaker" },
    });
    await show(client);
    expect(button("Delete all conversations")).toBeDefined();
  });
});
