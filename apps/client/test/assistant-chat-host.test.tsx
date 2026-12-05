// @vitest-environment jsdom
import type { AppInfo } from "@meetsanctum/app-sdk";
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

import { useAssistantChat } from "../src/assistant/chat-host";

vi.mock("../src/assistant/ask-button", () => ({
  useAskShortcut: () => {},
}));

const installed: AppInfo[] = [
  {
    id: "sanctum.assistant",
    name: "Assistant",
    version: "0.9.0",
    icon: { glyph: "message-circle-more", color: "iris" },
    pages: ["main"],
    permissions: [],
    requests: [],
    state: "running",
    settings: null,
    provides: { entities: [], widgets: [], roomSections: [], devicePages: [] },
  },
];

it("counts each opening once in StrictMode, including after a veil closes it", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  let chat!: ReturnType<typeof useAssistantChat>;
  function Harness(props: { veiled: boolean }) {
    chat = useAssistantChat(installed, props.veiled);
    return null;
  }
  async function render(veiled: boolean) {
    await act(async () => {
      root.render(
        <StrictMode>
          <Harness veiled={veiled} />
        </StrictMode>,
      );
    });
  }
  try {
    await render(false);
    await act(async () => chat.onAsk!());
    expect(chat.open).toBe(true);
    expect(chat.opening).toBe(1);
    await act(async () => {
      chat.onAsk!();
      chat.onAsk!();
    });
    expect(chat.opening).toBe(1);
    await act(async () => {
      chat.setOpen(false);
      chat.onAsk!();
      chat.onAsk!();
    });
    expect(chat.open).toBe(true);
    expect(chat.opening).toBe(2);
    await render(true);
    expect(chat.open).toBe(false);
    await render(false);
    await act(async () => chat.onAsk!());
    expect(chat.open).toBe(true);
    expect(chat.opening).toBe(3);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
