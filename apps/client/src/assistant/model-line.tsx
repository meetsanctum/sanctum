import type {
  ModelPlace,
  ModelSourceInfo,
  ModelsInfo,
} from "@meetsanctum/app-sdk";
import { Button, useWords, type LiveFeed } from "@meetsanctum/ui-sdk";
import { ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";

import { productName } from "../brand";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import { coreJson } from "../core-fetch";
import { LocalOrCloudLine } from "../models/local-or-cloud";
import {
  ownName,
  providerNames,
  sourceLocalOrCloud,
} from "../models/sentences";
import type { Turn } from "./turns";
import { assistantWords } from "./words";

// The line under the chat's field: Local with a house or Cloud with a
// cloud, then this conversation's model as a menu. The menu lists the
// home's models, each with Local or Cloud and where it runs, the home's own
// marked in words, and picks one for this conversation alone: the home's
// model changes only in Settings → AI Models, which its last item opens.
// Picking the home's model follows it again. Where a conversation went from
// a Local model to a Cloud one, a quiet line says earlier messages stay
// local, since the Assistant sends a Cloud model only what was answered in
// the cloud.

/**
 * The home's model sources: read as the chat opens, again when the core
 * says the one in use changed, and as the menu opens. Unknown until then.
 */
export function useModelSources(live: LiveFeed) {
  const [sources, setSources] = useState<ModelSourceInfo[]>();
  const [reads, setReads] = useState(0);
  useEffect(() => {
    let isOpen = true;
    void coreJson<Pick<ModelsInfo, "sources">>("/api/models").then(
      (info) => {
        if (isOpen) setSources(info.sources);
      },
      () => undefined,
    );
    return () => {
      isOpen = false;
    };
  }, [reads]);
  useEffect(
    () =>
      live.subscribe({
        message(message) {
          if (message.type === "models.source") setReads((count) => count + 1);
        },
      }),
    [live],
  );
  return { sources, read: () => setReads((count) => count + 1) };
}

/**
 * The model a conversation asks: the one it chose while the home still has
 * it, else the home's, or none.
 */
export function conversationSource(
  sources: readonly ModelSourceInfo[] | undefined,
  chosen: string | undefined,
) {
  return (
    sources?.find((source) => source.id === chosen) ??
    sources?.find((source) => source.inUse)
  );
}

export function placeOf(source: ModelSourceInfo | undefined): ModelPlace {
  return source ? sourceLocalOrCloud(source) : "local";
}

/** Where a source runs, as its line says it after Local or Cloud. */
function whereItRuns(source: ModelSourceInfo, words: typeof assistantWords.en) {
  if (source.kind === "sanctum" || source.kind === "computer") {
    const where =
      source.kind === "sanctum"
        ? productName
        : (source.computer ?? source.address ?? "");
    return sourceLocalOrCloud(source) === "cloud"
      ? words.model.ollamaOn(where)
      : where;
  }
  return providerNames[source.kind];
}

export function ModelLine(props: {
  sources: readonly ModelSourceInfo[];
  /** The source this conversation chose, by its id, if it did. */
  chosen: string | undefined;
  onChoose: (source: string | undefined) => void;
  onOpen: () => void;
  /** Opens Settings → AI Models. */
  onSettings: () => void;
}) {
  const { language, words } = useWords(assistantWords);
  const source = conversationSource(props.sources, props.chosen);
  if (!source) return null;
  const name = ownName(source);
  return (
    <div
      lang={language}
      className="mt-0.5 flex flex-wrap items-center justify-end gap-2 text-[13px] leading-[18px] text-(--silver)"
    >
      <span>
        <LocalOrCloudLine is={sourceLocalOrCloud(source)} />
      </span>
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) props.onOpen();
        }}
      >
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="chip"
            aria-label={words.model.button(name)}
            className="-me-1 max-w-64"
          >
            <span className="truncate">{name}</span>
            <ChevronDown data-icon="inline-end" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          lang={language}
          align="end"
          aria-label={words.model.menu}
          className="w-auto max-w-80 min-w-64"
        >
          <DropdownMenuRadioGroup
            value={source.id}
            onValueChange={(id) => {
              const picked = props.sources.find((each) => each.id === id);
              props.onChoose(picked?.inUse ? undefined : id);
            }}
          >
            {props.sources.map((each) => (
              <DropdownMenuRadioItem
                key={each.id}
                value={each.id}
                className="items-start py-2"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-sm font-medium">
                    {ownName(each)}
                  </span>
                  <span className="text-[13px] leading-[18px] text-(--silver)">
                    <LocalOrCloudLine
                      is={sourceLocalOrCloud(each)}
                      detail={
                        each.inUse
                          ? `${whereItRuns(each, words)} · ${words.model.home}`
                          : whereItRuns(each, words)
                      }
                    />
                  </span>
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuItem className="mt-1 py-2" onSelect={props.onSettings}>
            {words.model.settings}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/**
 * Whether the line that earlier messages stay local goes before a turn:
 * where the conversation went from Local to Cloud. At the end, `next` is
 * where the next request goes.
 */
export function staysLocalBefore(
  turns: readonly Turn[],
  index: number,
  next: ModelPlace | undefined,
) {
  const place = index < turns.length ? turns[index]?.place : next;
  return place === "cloud" && index > 0 && turns[index - 1]?.place === "local";
}

export function StaysLocal() {
  const { words } = useWords(assistantWords);
  return (
    <p className="m-0 self-center text-[13px] leading-[18px] text-(--silver)">
      {words.model.staysLocal}
    </p>
  );
}
