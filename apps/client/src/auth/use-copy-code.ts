import { useWords } from "@meetsanctum/ui-sdk";
import { useRef, useState } from "react";

import { authWords } from "./words";

export function useCopyCode() {
  const { words } = useWords(authWords);
  const [status, setStatus] = useState<"copied" | "failed">();
  const codeText = useRef<HTMLSpanElement>(null);

  async function copy(code: string, signal: AbortSignal) {
    try {
      await navigator.clipboard.writeText(code);
      if (!signal.aborted) setStatus("copied");
    } catch {
      if (signal.aborted) return;
      setStatus("failed");
      if (codeText.current)
        window.getSelection()?.selectAllChildren(codeText.current);
    }
  }

  const message =
    status === "failed"
      ? words.notCopied
      : status === "copied"
        ? words.copied
        : "";

  return { codeText, status, message, copy, reset: () => setStatus(undefined) };
}
