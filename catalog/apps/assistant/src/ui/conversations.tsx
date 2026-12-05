import {
  Button,
  PageSection,
  Problem,
  useAppClient,
  useAppSettings,
  useWords,
} from "@meetsanctum/ui-sdk";
import { useRef, useState } from "react";

import { keepingOf } from "../keeping";
import { assistantWords } from "../words";

// How long the household's conversations are kept, as the Assistant's
// settings say, and Delete all conversations, which asks first: deleted,
// they can't be brought back.

const help = "m-0 text-[13px] leading-[18px] text-muted-foreground";

export function ConversationsSection() {
  const { words: said } = useWords(assistantWords);
  const words = said.keeping;
  const client = useAppClient();
  const settings = useAppSettings();
  const [isConfirming, setIsConfirming] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const keeping = settings ? keepingOf(settings) : undefined;

  const deleteAll = async () => {
    setIsBusy(true);
    setHasFailed(false);
    try {
      await client.call("assistant.deleteThreads", {});
      setIsConfirming(false);
    } catch {
      setHasFailed(true);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <PageSection id="assistant-conversations" title={words.title}>
      <div className="flex flex-col gap-3 px-2.5 py-2">
        {keeping && (
          <p className={help}>
            {words.kept(keeping.archiveAfter, keeping.deleteAfter)}
          </p>
        )}
        {hasFailed && <Problem title={words.deleteFailed} />}
        {isConfirming ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-medium text-muted-foreground">
              {words.deleteAllAsk}
            </span>
            <Button
              variant="destructive"
              size="sm"
              disabled={isBusy}
              onClick={() => void deleteAll()}
            >
              {words.delete}
            </Button>
            <Button
              autoFocus
              variant="ghost"
              size="sm"
              disabled={isBusy}
              onClick={() => {
                setIsConfirming(false);
                deleteButton.current?.focus();
              }}
            >
              {words.keep}
            </Button>
          </div>
        ) : (
          <div className="flex">
            <Button
              ref={deleteButton}
              variant="outline"
              onClick={() => setIsConfirming(true)}
            >
              {words.deleteAll}
            </Button>
          </div>
        )}
      </div>
    </PageSection>
  );
}
