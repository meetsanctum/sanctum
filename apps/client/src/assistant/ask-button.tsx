import { Button, useWords } from "@meetsanctum/ui-sdk";
import { MessageCircle } from "lucide-react";
import { useEffect, useRef } from "react";

import { getShell } from "../shell";
import { assistantWords } from "./words";

// Ask the Assistant: a plain icon at the right end of the sidebar's foot,
// across from the signed-in person's avatar, or alone there on a shared
// device, named in its tooltip and for screen readers. It opens the chat.
export function AskButton(props: { onAsk: () => void }) {
  const { language, words } = useWords(assistantWords);
  return (
    <Button
      variant="ghost"
      size="icon-lg"
      lang={language}
      aria-label={words.ask}
      title={words.ask}
      onClick={props.onAsk}
      className="ms-auto"
    >
      <MessageCircle aria-hidden="true" className="size-5" />
    </Button>
  );
}

/**
 * The desktop app's View → Ask the Assistant, ⌘K, dimmed while the chat
 * can't open, which opens it.
 */
export function useAskShortcut(canAsk: boolean, onAsk: () => void) {
  const ask = useRef(onAsk);
  ask.current = onAsk;
  useEffect(() => {
    const window = getShell().window;
    void window?.setAssistant?.(canAsk).catch(() => undefined);
  }, [canAsk]);
  useEffect(() => {
    const window = getShell().window;
    const unsubscribe = window?.onAskAssistant?.(() => ask.current());
    return () => {
      unsubscribe?.();
      void window?.setAssistant?.(false).catch(() => undefined);
    };
  }, []);
}
