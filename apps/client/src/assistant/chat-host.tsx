import { assistantAppId, type AppInfo } from "@meetsanctum/app-sdk";
import type { LiveFeed } from "@meetsanctum/ui-sdk";
import { Suspense, useCallback, useEffect, useState } from "react";

import { lazyPage } from "../lazy-page";
import { useAskShortcut } from "./ask-button";

// Where the signed-in screen keeps the chat with the Assistant: it can open
// while the Assistant is on and the screen isn't veiled, from the sidebar's
// foot or, in the desktop app, ⌘K. Its code loads the first time it opens,
// and it stays drawn after, closed, so a draft keeps.

const { Page: Chat } = lazyPage(() =>
  import("./chat").then((module) => module.AssistantChat),
);

export function useAssistantChat(
  installed: readonly AppInfo[],
  isVeiled: boolean,
) {
  const app = installed.find(
    (each) => each.id === assistantAppId && each.state !== "off",
  );
  const canAsk = app !== undefined && !isVeiled;
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const ask = useCallback(() => {
    setOpened(true);
    setOpen(true);
  }, []);
  useAskShortcut(canAsk, ask);
  useEffect(() => {
    if (!canAsk) setOpen(false);
  }, [canAsk]);
  return {
    app,
    apps: installed,
    open,
    setOpen,
    opened,
    onAsk: canAsk ? ask : undefined,
  };
}

export function AssistantChatHost(props: {
  chat: ReturnType<typeof useAssistantChat>;
  live: LiveFeed;
  onAddModel: () => void;
}) {
  const { chat } = props;
  if (!chat.app || !chat.opened) return null;
  return (
    <Suspense fallback={null}>
      <Chat
        open={chat.open}
        onOpenChange={chat.setOpen}
        app={chat.app}
        apps={chat.apps}
        live={props.live}
        onAddModel={props.onAddModel}
      />
    </Suspense>
  );
}
