import {
  Button,
  Problem,
  useHomeClock,
  useWords,
  type LiveFeed,
} from "@meetsanctum/ui-sdk";
import {
  Archive,
  ChevronLeft,
  Ellipsis,
  PanelLeft,
  Settings,
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import {
  archiveThread,
  deleteThread,
  groupThreads,
  listThreads,
  type ListedThread,
} from "./threads";
import { shellWords } from "../shell-words";
import { assistantWords } from "./words";

// Conversations, a sidebar inside the chat: its toggle at the top, then New
// across it, the household's threads newest first under Today, Yesterday
// and Earlier, each named by what was first asked in it, and at its foot
// Archived with its count and Settings, which opens the Assistant's
// settings, where how long conversations are kept is set. The open
// conversation is filled and has its ⋯ menu, which archives it, brings it
// out of Archived or deletes it after asking. Every screen lists the same
// threads, whoever asked. The list is read only while it shows, and again
// as a request starts or ends, so a thread appears and moves up as it's
// used. On a phone it covers the chat.

// How long after a request's start or end the list is read again, so a
// burst of them reads it once.
const settleMs = 400;

/** The household's threads, read while the sidebar shows. */
function useThreadList(live: LiveFeed, archived: boolean) {
  const [threads, setThreads] = useState<ListedThread[]>();
  const [archivedCount, setArchivedCount] = useState(0);
  const [next, setNext] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [reads, setReads] = useState(0);
  const generation = useRef(0);
  const pending = useRef(false);
  const reread = useCallback(() => setReads((count) => count + 1), []);

  useEffect(() => {
    const reading = ++generation.current;
    pending.current = true;
    setFailed(false);
    listThreads(archived).then(
      (page) => {
        if (reading !== generation.current) return;
        pending.current = false;
        setThreads(page.threads);
        setArchivedCount(page.archivedCount);
        setNext(page.next);
        setFailed(false);
      },
      () => {
        if (reading !== generation.current) return;
        pending.current = false;
        setFailed(true);
      },
    );
    return () => {
      generation.current += 1;
    };
  }, [archived, reads]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = live.subscribe({
      message(message) {
        if (
          message.type !== "request" ||
          (message.event.kind !== "taken" && message.event.kind !== "ended")
        )
          return;
        clearTimeout(timer);
        timer = setTimeout(reread, settleMs);
      },
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [live, reread]);

  const more = useCallback(async () => {
    if (!next || pending.current || failed) return;
    const reading = generation.current;
    pending.current = true;
    try {
      const page = await listThreads(archived, next);
      if (reading !== generation.current) return;
      setThreads((shown) => [
        ...(shown ?? []),
        ...page.threads.filter(
          (thread) => !shown?.some((each) => each.id === thread.id),
        ),
      ]);
      setNext(page.next);
    } catch {
      if (reading === generation.current) setFailed(true);
    } finally {
      if (reading === generation.current) pending.current = false;
    }
  }, [archived, next, failed, threads]);

  return {
    threads,
    archivedCount,
    hasMore: next !== null && !failed,
    more,
    failed,
    reread,
  };
}

const isNarrow = () =>
  globalThis.matchMedia?.("(max-width: 639px)").matches ?? false;

export function Conversations(props: {
  live: LiveFeed;
  /** The conversation on show, by its thread, once it has one. */
  thread: string | undefined;
  onPick: (thread: string) => Promise<void>;
  onNew: () => void;
  onHide: () => void;
  /** Opens the Assistant's settings. */
  onSettings: () => void;
}) {
  const { language, words: said } = useWords(assistantWords);
  const words = said.conversations;
  const shell = useWords(shellWords).words;
  const clock = useHomeClock();
  const [archived, setArchived] = useState(false);
  const list = useThreadList(props.live, archived);
  const [deleting, setDeleting] = useState<ListedThread>();
  const [problem, setProblem] = useState<string>();
  const end = useRef<HTMLDivElement>(null);
  const titleId = useId();

  // The last page's end, scrolled to, reads the next.
  const { hasMore, more } = list;
  useEffect(() => {
    const element = end.current;
    if (!element || !hasMore) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void more();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasMore, more]);

  const pick = (thread: string) => {
    setProblem(undefined);
    props.onPick(thread).then(
      () => {
        if (isNarrow()) props.onHide();
      },
      () => setProblem(words.openFailed),
    );
  };

  const change = (run: () => Promise<unknown>) => {
    setProblem(undefined);
    run().then(list.reread, () => setProblem(words.changeFailed));
  };

  const groups = groupThreads(
    list.threads ?? [],
    (at) => clock.date(at),
    clock.date(),
  );

  return (
    <aside
      lang={language}
      aria-labelledby={titleId}
      // A press in it never closes the overlay (overlay.tsx).
      data-slot="overlay-content"
      className="absolute inset-y-2 start-2 z-10 flex w-68 flex-col rounded-lg bg-foreground/6 px-2 pt-1.5 pb-2 max-sm:inset-x-2 max-sm:w-auto max-sm:bg-(--carbon) max-sm:pt-[calc(6px+env(safe-area-inset-top))]"
    >
      <h2 id={titleId} className="sr-only">
        {words.title}
      </h2>
      <div className="flex h-11 shrink-0 items-center">
        <Button
          variant="ghost"
          size="bar"
          aria-label={words.hide}
          title={words.hide}
          aria-expanded="true"
          onClick={props.onHide}
        >
          <PanelLeft aria-hidden="true" />
        </Button>
      </div>
      {archived ? (
        <Button
          variant="ghost"
          size="item"
          className="mt-1 w-full"
          onClick={() => setArchived(false)}
        >
          <ChevronLeft aria-hidden="true" />
          {words.back}
        </Button>
      ) : (
        <Button
          className="mt-1 w-full"
          aria-label={words.newLabel}
          onClick={() => {
            props.onNew();
            if (isNarrow()) props.onHide();
          }}
        >
          {words.new}
        </Button>
      )}
      <nav
        aria-label={archived ? words.archived : words.title}
        className="-mx-2 mt-2 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 [scrollbar-width:thin]"
      >
        {problem && <Problem title={problem} className="mb-2" />}
        {list.failed && (
          <div className="flex flex-col items-start gap-2 px-2.5 py-2">
            <p className="m-0 text-[13px] leading-[18px] text-(--silver)">
              {words.listFailed}
            </p>
            <Button variant="outline" size="sm" onClick={list.reread}>
              {shell.tryAgain}
            </Button>
          </div>
        )}
        {list.threads?.length === 0 ? (
          <p className="m-0 px-2.5 py-2 text-[13px] leading-[18px] text-(--silver)">
            {archived ? words.noneArchived : words.none}
          </p>
        ) : (
          groups.map(({ group, threads }) => (
            <section key={group} className="flex flex-col">
              <h3 className="m-0 mt-3 mb-0.5 px-2.5 text-xs leading-4 font-semibold text-(--silver)">
                {words[group]}
              </h3>
              <ul className="m-0 flex list-none flex-col p-0">
                {threads.map((thread) => (
                  <ThreadRow
                    key={thread.id}
                    thread={thread}
                    isOpen={thread.id === props.thread}
                    onPick={() => pick(thread.id)}
                    onArchive={() =>
                      change(() => archiveThread(thread.id, !thread.archived))
                    }
                    onDelete={() => setDeleting(thread)}
                  />
                ))}
              </ul>
            </section>
          ))
        )}
        <div ref={end} />
      </nav>
      <div className="flex shrink-0 flex-col pt-2">
        {!archived && (
          <Button
            variant="ghost"
            size="item"
            className="w-full"
            onClick={() => setArchived(true)}
          >
            <Archive aria-hidden="true" />
            <span className="flex-1">{words.archived}</span>
            {list.archivedCount > 0 && (
              <span className="min-w-5 rounded-full bg-foreground/10 px-1.5 text-center text-xs leading-5 font-medium text-(--silver)">
                {list.archivedCount}
              </span>
            )}
          </Button>
        )}
        <Button
          variant="ghost"
          size="item"
          className="w-full"
          onClick={props.onSettings}
        >
          <Settings aria-hidden="true" />
          {words.settings}
        </Button>
      </div>
      <DeleteThread
        thread={deleting}
        onClose={() => setDeleting(undefined)}
        onDeleted={(thread) => {
          if (thread === props.thread) props.onNew();
          list.reread();
        }}
      />
    </aside>
  );
}

// A thread by what was first asked in it; the open one filled, with its ⋯
// menu.
function ThreadRow(props: {
  thread: ListedThread;
  isOpen: boolean;
  onPick: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const { language, words: said } = useWords(assistantWords);
  const words = said.conversations;
  const { thread } = props;
  return (
    <li
      className={`flex items-center rounded-md pe-0.5 ${props.isOpen ? "bg-foreground/10" : ""}`}
    >
      <Button
        variant="ghost"
        size="item"
        aria-current={props.isOpen ? "true" : undefined}
        className="min-w-0 flex-1"
        onClick={props.onPick}
      >
        <span className="truncate font-normal">{thread.title}</span>
      </Button>
      {props.isOpen && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={words.more(thread.title)}
              title={words.more(thread.title)}
            >
              <Ellipsis aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent lang={language} align="end" className="w-52">
            <DropdownMenuItem onSelect={props.onArchive}>
              {thread.archived ? words.unarchive : words.archive}
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={props.onDelete}>
              {words.delete}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
}

// Deleting a thread asks first: it goes for everyone and can't be brought
// back. Focus starts on Cancel.
function DeleteThread(props: {
  thread: ListedThread | undefined;
  onClose: () => void;
  onDeleted: (thread: string) => void;
}) {
  const { language, words: said } = useWords(assistantWords);
  const words = said.conversations;
  // What it said stays while it closes.
  const last = useRef<ListedThread>(undefined);
  if (props.thread) last.current = props.thread;
  const thread = last.current;
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);

  const run = async () => {
    if (!thread || working) return;
    setWorking(true);
    setFailed(false);
    try {
      await deleteThread(thread.id);
      props.onDeleted(thread.id);
      props.onClose();
    } catch {
      setFailed(true);
    } finally {
      setWorking(false);
    }
  };

  return (
    <Dialog
      open={!!props.thread}
      onOpenChange={(open) => {
        if (!open && !working) {
          setFailed(false);
          props.onClose();
        }
      }}
    >
      <DialogContent lang={language} showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{words.deleteAsk.title}</DialogTitle>
          <DialogDescription>
            {thread && words.deleteAsk.description(thread.title)}
          </DialogDescription>
        </DialogHeader>
        {failed && <Problem title={words.deleteAsk.failed} />}
        <DialogFooter>
          <Button
            variant="outline"
            autoFocus
            disabled={working}
            onClick={props.onClose}
          >
            {words.cancel}
          </Button>
          <Button
            variant="destructive"
            disabled={working}
            onClick={() => void run()}
          >
            {words.deleteAsk.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
