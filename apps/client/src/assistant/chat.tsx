import {
  requestTextMaxLength,
  type AppInfo,
  type Language,
  type ModelSourceInfo,
} from "@meetsanctum/app-sdk";
import { Button, useWords, type LiveFeed } from "@meetsanctum/ui-sdk";
import { ArrowUp, LoaderCircle, PanelLeft, Square } from "lucide-react";
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { AppIcon } from "../app-icon";
import { Textarea } from "../components/ui/textarea";
import { Overlay } from "../overlay";
import { useOverlayHost } from "../overlay-host";
import { shellWords } from "../shell-words";
import { ChatApps, showsActions, TurnActions } from "./actions";
import { AskCard } from "./ask-card";
import { Conversations } from "./conversations";
import { Examples } from "./examples";
import {
  conversationSource,
  ModelLine,
  placeOf,
  StaysLocal,
  staysLocalBefore,
  useModelSources,
} from "./model-line";
import { isRunning, type Turn } from "./turns";
import { useChat } from "./use-chat";
import { assistantWords } from "./words";

// The chat with the Assistant: an overlay titled with the Assistant's icon
// and name, with an outlined Done, over the page it opened on. A 640 px
// column holds the conversation, each request in a filled bubble on the
// right and its reply as plain text on the left, and under it one field
// with Send, or Stop while a request runs and the field is empty, inside
// at its right end. Return sends and Shift-Return starts a new line. Under
// the field, Local or Cloud and this conversation's model as a menu
// (model-line.tsx). Each opening starts a new conversation, which shows
// examples from the home (examples.tsx); Conversations, a sidebar its
// toggle opens, reopens a kept one (conversations.tsx). What was typed and
// not sent stays in the field when it closes. A request keeps running when
// it closes, as one on a smart speaker would. Without an AI model it says
// so, with Add an AI model, and fast commands still work. Only what is
// under way moves: its spinner, which stands still under Reduce motion.

export function AssistantChat(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Counts the chat's openings: each starts a new conversation. */
  opening: number;
  /** The Assistant, for its icon and name. */
  app: AppInfo;
  /** The home's apps, for the icons of what the Assistant did. */
  apps: readonly AppInfo[];
  live: LiveFeed;
  /** Opens Settings → AI Models. */
  onAddModel: () => void;
  /** Opens the Assistant's settings. */
  onSettings: () => void;
}) {
  const host = useOverlayHost();
  const { words } = useWords(assistantWords);
  const [draft, setDraft] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const models = useModelSources(props.live);
  const chat = useChat(props.live, models.sources);
  const [showsConversations, setShowsConversations] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const { startNew } = chat;
  useLayoutEffect(() => {
    startNew();
  }, [props.opening, startNew]);
  const leave = (open: () => void) => () => {
    props.onOpenChange(false);
    open();
  };
  const hide = () => {
    setShowsConversations(false);
    // Focus goes back to the toggle that opened it, now in the header.
    requestAnimationFrame(() => toggle.current?.focus());
  };
  return (
    <Overlay
      container={host.container}
      open={props.open}
      onClose={() => props.onOpenChange(false)}
      onCovering={host.onCovering}
      title={props.app.name}
      titleLang={props.app.language ?? "en"}
      titleIcon={
        props.app.icon && (
          <AppIcon
            appId={props.app.id}
            icon={props.app.icon}
            className="size-7"
          />
        )
      }
      leading={
        !showsConversations && (
          <Button
            ref={toggle}
            variant="ghost"
            size="bar"
            aria-label={words.conversations.show}
            title={words.conversations.show}
            aria-expanded="false"
            onClick={() => setShowsConversations(true)}
          >
            <PanelLeft aria-hidden="true" />
          </Button>
        )
      }
      aside={
        showsConversations && (
          <Conversations
            live={props.live}
            thread={chat.thread}
            onPick={chat.open}
            onNew={chat.startNew}
            onHide={hide}
            onSettings={leave(props.onSettings)}
          />
        )
      }
      // With a mouse or a keyboard the cursor goes in the field; on touch
      // it doesn't, so the keyboard doesn't cover the page.
      initialFocus={hasFinePointer() ? field : undefined}
    >
      <ChatApps.Provider value={props.apps}>
        <ChatColumn
          chat={chat}
          sources={models.sources}
          onReadSources={models.read}
          draft={draft}
          onDraft={setDraft}
          field={field}
          onAddModel={leave(props.onAddModel)}
        />
      </ChatApps.Provider>
    </Overlay>
  );
}

const hasFinePointer = () =>
  globalThis.matchMedia?.("(hover: hover) and (pointer: fine)").matches ?? true;

// How close to its end the conversation counts as at its end, so a new
// reply keeps it there.
const nearEnd = 48;

function ChatColumn(props: {
  chat: ReturnType<typeof useChat>;
  sources: ModelSourceInfo[] | undefined;
  onReadSources: () => void;
  draft: string;
  onDraft: (draft: string) => void;
  field: RefObject<HTMLTextAreaElement | null>;
  onAddModel: () => void;
}) {
  const { language, words } = useWords(assistantWords);
  const { chat, sources } = props;
  const hasModel = sources && sources.some((source) => source.inUse);
  const source = conversationSource(sources, chat.source);
  const scroller = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  // Where the conversation ended above what was on show, as earlier
  // exchanges came in above it.
  const fromBottom = useRef<number>(undefined);
  // What comes in shows, unless someone scrolled back to read.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    if (fromBottom.current !== undefined) {
      element.scrollTop = element.scrollHeight - fromBottom.current;
      fromBottom.current = undefined;
    } else if (atEnd.current) element.scrollTop = element.scrollHeight;
  }, [chat.turns]);
  const text = props.draft.trim();
  const send = (words: string) => {
    if (words === "" || chat.isOpening) return false;
    atEnd.current = true;
    return chat.send(words, source && placeOf(source));
  };
  // A question back puts the cursor in the field for the answer.
  const lastReply = chat.turns.at(-1)?.reply;
  useEffect(() => {
    if (lastReply?.ask && hasFinePointer()) props.field.current?.focus();
  }, [lastReply, props.field]);
  const showsNoModel = hasModel === false && chat.turns.length === 0;
  const next = source && placeOf(source);
  return (
    // The column and the room either side of it keep the overlay open; a
    // press on the glass beyond them closes it.
    <div
      data-slot="overlay-content"
      lang={language}
      className="mx-auto flex min-h-0 w-full max-w-208 flex-1 flex-col ps-[calc(24px+env(safe-area-inset-left))] pe-[calc(24px+env(safe-area-inset-right))]"
    >
      <div className="mx-auto flex min-h-0 w-full max-w-160 flex-1 flex-col">
        <div
          ref={scroller}
          onScroll={(event) => {
            const element = event.currentTarget;
            atEnd.current =
              element.scrollHeight - element.scrollTop - element.clientHeight <
              nearEnd;
            // Scrolled back to its start, the page before comes in.
            if (element.scrollTop < nearEnd && chat.hasEarlier) {
              fromBottom.current = element.scrollHeight - element.scrollTop;
              chat.loadEarlier().catch(() => {
                fromBottom.current = undefined;
              });
            }
          }}
          className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain [scrollbar-width:thin] [mask-image:linear-gradient(to_bottom,transparent,black_40px)] reduce-effects:[mask-image:none]"
        >
          {showsNoModel ? (
            <NoModel onAdd={props.onAddModel} />
          ) : (
            <>
              {chat.turns.length === 0 && hasModel && (
                <div className="my-auto py-4">
                  <Examples onSend={send} />
                </div>
              )}
              {/* The log is there from the start, so what comes into it is
                  read out. */}
              <section
                role="log"
                aria-live="polite"
                aria-label={words.conversation}
                className={`flex flex-col gap-5 ${chat.turns.length > 0 ? "mt-auto py-4" : ""}`}
              >
                {chat.turns.map((turn, index) => (
                  <Fragment key={turn.key}>
                    {staysLocalBefore(chat.turns, index, next) && (
                      <StaysLocal />
                    )}
                    <Exchange
                      turn={turn}
                      next={chat.turns[index + 1]}
                      language={language}
                      onTryAgain={() => send(turn.text)}
                      onAnswer={(answer) => {
                        send(answer);
                        // The pressed answer goes, so focus goes on to the
                        // field.
                        if (hasFinePointer()) props.field.current?.focus();
                      }}
                    />
                  </Fragment>
                ))}
                {staysLocalBefore(chat.turns, chat.turns.length, next) && (
                  <StaysLocal />
                )}
              </section>
            </>
          )}
        </div>
        <Composer
          field={props.field}
          draft={props.draft}
          onDraft={props.onDraft}
          isRunning={chat.isRunning}
          isOpening={chat.isOpening}
          onSend={() => {
            if (send(text)) props.onDraft("");
          }}
          onStop={chat.stop}
          foot={
            sources && (
              <ModelLine
                sources={sources}
                chosen={chat.source}
                onChoose={chat.setSource}
                onOpen={props.onReadSources}
                onSettings={props.onAddModel}
              />
            )
          }
        />
      </div>
    </div>
  );
}

// One request and what came back: what it did and its reply, what it's
// doing while it runs, or why it ended without one. A question back is
// its card, answered by what was asked next.
function Exchange(props: {
  turn: Turn;
  next: Turn | undefined;
  language: Language;
  onTryAgain: () => void;
  onAnswer: (answer: string) => void;
}) {
  const { turn } = props;
  const steps = turn.reply?.steps ?? turn.steps ?? [];
  const running = isRunning(turn);
  const listsActions = showsActions(steps, running);
  const { words } = useWords(assistantWords);
  const shell = useWords(shellWords).words;
  // What didn't reach the Assistant, or got nothing back from it, can be
  // sent again; a reply says itself what to do.
  const failed =
    turn.notSent !== undefined ||
    (turn.reply === undefined &&
      (turn.ended === "failed" ||
        turn.ended === "limited" ||
        turn.ended === "unavailable"));
  return (
    <>
      <p className="m-0 max-w-[75%] self-end rounded-md bg-foreground/12 px-3.5 py-2.5 text-[15px] leading-[22px] break-words whitespace-pre-wrap">
        {turn.text}
      </p>
      <div className="flex max-w-[85%] flex-col items-start gap-2 self-start">
        {listsActions && (
          <TurnActions
            steps={steps}
            running={running}
            // Answered without the AI model.
            fast={
              turn.reply !== undefined &&
              turn.model === undefined &&
              !steps.some((step) => step.kind === "thinking")
            }
          />
        )}
        {turn.reply?.ask ? (
          <AskCard
            ask={turn.reply.ask}
            language={props.language}
            answered={props.next?.text}
            onAnswer={props.onAnswer}
          />
        ) : turn.reply ? (
          <p className="m-0 text-[15px] leading-[22px] break-words whitespace-pre-wrap">
            {turn.reply.text}
          </p>
        ) : running ? (
          listsActions ? null : (
            <p className="m-0 flex items-center gap-2 text-[13px] leading-[18px] text-(--silver)">
              <LoaderCircle
                aria-hidden="true"
                className="size-3.5 motion-safe:animate-spin"
              />
              {turn.model ? words.asking(turn.model) : words.working}
            </p>
          )
        ) : (
          <p className="m-0 text-[13px] leading-[18px] text-(--silver)">
            {turn.notSent !== undefined
              ? turn.notSent === "limited" || turn.notSent === "unavailable"
                ? words.ended[turn.notSent]
                : words.notSent
              : words.ended[turn.ended ?? "done"]}
          </p>
        )}
        {failed && !isRunning(turn) && (
          <Button variant="outline" onClick={props.onTryAgain}>
            {shell.tryAgain}
          </Button>
        )}
      </div>
    </>
  );
}

// The one field, its buttons inside at its right end: Send, dimmed until
// there are words, or Stop while a request runs and the field is empty.
// Words typed while one runs send a new request, which takes over.
function Composer(props: {
  field: RefObject<HTMLTextAreaElement | null>;
  draft: string;
  onDraft: (draft: string) => void;
  isRunning: boolean;
  isOpening: boolean;
  onSend: () => void;
  onStop: () => void;
  /** Under the field, such as this conversation's model. */
  foot?: ReactNode;
}) {
  const { words } = useWords(assistantWords);
  const hasWords = props.draft.trim() !== "";
  // Send and Stop give way to each other as they're pressed, so focus goes
  // back to the field rather than to the page: from a keyboard (no clicks
  // counted) or a mouse, never on touch, where it would bring up the
  // keyboard.
  const keepFocus = (clicks: number) => {
    if (clicks === 0 || hasFinePointer()) props.field.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      props.onSend();
    }
  };
  return (
    <div className="shrink-0 pt-2 pb-[calc(24px+env(safe-area-inset-bottom))]">
      <div className="flex items-end gap-1 rounded-lg bg-foreground/8 py-1.5 ps-4 pe-1.5 ring-1 ring-foreground/14 ring-inset focus-within:ring-foreground/32">
        <Textarea
          ref={props.field}
          rows={1}
          value={props.draft}
          aria-label={words.field}
          placeholder={words.field}
          enterKeyHint="send"
          maxLength={requestTextMaxLength}
          onChange={(event) => props.onDraft(event.target.value)}
          onKeyDown={onKeyDown}
          className="max-h-40 min-h-9 flex-1 resize-none rounded-none border-0 bg-transparent px-0 py-1.5 text-[15px] leading-[22px] shadow-none placeholder:text-(--silver) focus-visible:ring-0 md:text-[15px] dark:bg-transparent"
        />
        {props.isRunning && !hasWords ? (
          <Button
            variant="tile"
            size="bar"
            aria-label={words.stop}
            title={words.stop}
            onClick={(event) => {
              props.onStop();
              keepFocus(event.detail);
            }}
          >
            <Square aria-hidden="true" className="size-3.5 fill-current" />
          </Button>
        ) : (
          <Button
            variant={hasWords ? "default" : "tile"}
            size="bar"
            aria-label={words.send}
            title={words.send}
            disabled={!hasWords || props.isOpening}
            onClick={(event) => {
              props.onSend();
              keepFocus(event.detail);
            }}
          >
            <ArrowUp aria-hidden="true" />
          </Button>
        )}
      </div>
      {props.foot}
    </div>
  );
}

function NoModel(props: { onAdd: () => void }) {
  const { words } = useWords(assistantWords);
  return (
    <div className="my-auto flex flex-col items-center gap-4 py-8 text-center">
      <p className="m-0 text-xl leading-7 text-balance">
        {words.noModel.title}
      </p>
      <p className="m-0 max-w-118 text-[15px] leading-[22px] text-pretty text-(--silver)">
        {words.noModel.detail}
      </p>
      <Button onClick={props.onAdd}>{words.noModel.add}</Button>
    </div>
  );
}
