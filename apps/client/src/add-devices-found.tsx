import type { DeviceInfo, FoundDevice } from "@meetsanctum/app-sdk";
import { Button, Problem, useWords, type LiveFeed } from "@meetsanctum/ui-sdk";
import { cn } from "cn";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type FormEvent,
} from "react";

import {
  CardFoot,
  CardLine,
  CardRound,
  DeviceCard,
  ReadyCardContent,
  TypeIcon,
  type CardWork,
} from "./add-devices-cards";
import { addDevicesWords } from "./add-devices-words";
import { AskingFields, isComplete } from "./device-asking";
import { QuestionField } from "./device-questions";
import { useFoundAdding } from "./found-adding";
import { canAdd, cantAddLabel } from "./found-devices";
import { shellWords } from "./shell-words";

// Add devices' page of what drivers found, as on the home's network: a card
// for each, with Add, which asks in place what its driver needs, such as its
// key, a refused answer saying why under its field. A device added here
// stays, green, to be named and placed. One its app can't add says Not
// supported in Add's place. While nothing is found, it says what to check;
// once something is, the overlay's footer asks after the rest.

export const foundKey = (found: { driver: string; key: string }) =>
  `${found.driver}\u0000${found.key}`;

type AddState = "working" | "stopped" | undefined;

export function FoundPage(props: {
  shown: readonly FoundDevice[];
  // Where an attempt that ends outside a card's requests is told.
  live?: LiveFeed;
  added: Record<string, DeviceInfo>;
  devices: readonly DeviceInfo[];
  appName: (id: string) => string | null;
  isMissingAfterStop: (key: string) => boolean;
  onAddStateChange: (key: string, state: AddState) => void;
  onAdded: (key: string, device: DeviceInfo) => void;
  work: CardWork;
}) {
  const { words } = useWords(addDevicesWords);
  const isEmpty = props.shown.length === 0;
  return (
    // With nothing found, what it says sits in the middle of the window, as
    // a radio's page waits there.
    <div
      className={cn("flex flex-col", isEmpty && "flex-1 justify-center pb-16")}
    >
      {isEmpty ? (
        <p className="m-0 text-center text-sm text-(--silver)">
          {words.nothingFoundYet}
        </p>
      ) : (
        <ul
          aria-label={words.devicesFound}
          // Two a row, three from 640 px and four from 768 px, so that no
          // card is much narrower than a phone's two and its buttons' words
          // fit, as "Lautsprecher" for Show as.
          className="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3 sm:gap-4 md:grid-cols-4"
        >
          {props.shown.map((each, index) => {
            const key = foundKey(each);
            const device = Object.hasOwn(props.added, key)
              ? (props.devices.find(
                  (device) => device.id === props.added[key]!.id,
                ) ?? props.added[key])
              : undefined;
            return device ? (
              <DeviceCard key={key} tone="success" index={index}>
                <ReadyCardContent
                  device={device}
                  line={each.description}
                  done={words.added}
                  isNew
                  work={props.work}
                />
              </DeviceCard>
            ) : !canAdd(each) ? (
              <CantAddCard key={key} found={each} index={index} />
            ) : (
              <FoundCard
                key={key}
                found={each}
                live={props.live}
                index={index}
                appName={props.appName(each.driver)}
                isMissingAfterStop={props.isMissingAfterStop(key)}
                onAddStateChange={(state) => props.onAddStateChange(key, state)}
                onAdded={(device) => props.onAdded(key, device)}
              />
            );
          })}
        </ul>
      )}
    </div>
  );
}

// A device someone could add. Add sends at once what needs nothing asked;
// otherwise the card asks its driver's questions, and the answers go once,
// in the body of one request. Where adding asks once started, as a TV shows
// a code, the card asks each step in place, with Cancel beside its one
// primary action, and names the attempt from the first press, so closing
// the overlay ends it. The fields empty once it's added or the overlay
// closes.
function FoundCard(props: {
  found: FoundDevice;
  live?: LiveFeed;
  index: number;
  appName: string | null;
  isMissingAfterStop: boolean;
  onAddStateChange: (state: AddState) => void;
  onAdded: (device: DeviceInfo) => void;
}) {
  const ids = useId();
  const { words } = useWords(addDevicesWords);
  const shell = useWords(shellWords).words;
  const { found } = props;
  const {
    answers,
    answerTo,
    setAnswer,
    refused,
    failure,
    doing,
    asking,
    now,
    lastsUp,
    lasting,
    complete,
    isWorking,
    add,
    submit: send,
    cancel,
  } = useFoundAdding(found, props.appName, props.onAdded, props.live);
  const card = useRef<HTMLLIElement>(null);
  const outside = failure?.outside === true;
  useLayoutEffect(() => {
    // The code field can disappear while it has focus.
    if (outside && document.activeElement === document.body)
      card.current?.focus();
  }, [outside]);
  const onAddStateChange = useRef(props.onAddStateChange);
  onAddStateChange.current = props.onAddStateChange;
  const state = isWorking
    ? "working"
    : failure?.driverStopped
      ? "stopped"
      : undefined;
  useEffect(() => {
    onAddStateChange.current(state);
    // A card that goes while working, as once added, isn't any more.
    return () => {
      if (state === "working") onAddStateChange.current(undefined);
    };
  }, [state]);

  const asks = found.asks.length > 0;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    send();
  };

  const label = words.addNamed(found.name);
  const start = (
    <Button
      type={asks ? "submit" : "button"}
      className={asks ? "shrink-0" : "w-full"}
      disabled={doing !== null || (asks && !complete)}
      aria-label={label}
      onClick={asks ? undefined : add}
    >
      {doing === "adding" ? words.adding : words.add}
    </Button>
  );
  return (
    <DeviceCard
      ref={card}
      tabIndex={outside ? -1 : undefined}
      index={props.index}
    >
      <CardRound>
        <TypeIcon type={found.type} />
      </CardRound>
      <span className="mt-3.5 text-[15.5px] font-semibold">{found.name}</span>
      {found.description && !asking && <CardLine>{found.description}</CardLine>}
      {props.isMissingAfterStop ? null : asking ? (
        <form
          onSubmit={submit}
          className="mt-auto flex w-full flex-col gap-2 pt-3 text-start"
        >
          <AskingFields
            idPrefix={ids}
            asking={asking}
            answers={answers}
            now={now}
            narrow
            disabled={doing !== null || failure?.stopping}
            onChange={setAnswer}
          />
          {/* Stacked where the card is narrow, the primary action on top. */}
          <div className="mt-1 flex flex-wrap-reverse gap-1.5">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              disabled={doing === "stopping"}
              onClick={cancel}
            >
              {doing === "stopping" ? words.stopping : shell.cancel}
            </Button>
            <Button
              type="submit"
              className="flex-1"
              disabled={
                doing !== null ||
                failure?.stopping ||
                (!lastsUp && !isComplete(asking.asks, answers))
              }
            >
              {doing === "checking"
                ? words.checking
                : doing === "asking"
                  ? words.asking
                  : lastsUp && lasting?.lasts
                    ? lasting.lasts.again
                    : words.continue}
            </Button>
          </div>
        </form>
      ) : asks ? (
        <form
          onSubmit={submit}
          className="mt-auto flex w-full flex-col gap-2 pt-3 text-start"
        >
          {found.asks.map((question, index) => (
            <QuestionField
              key={question.id}
              id={`${ids}-${question.id}`}
              question={question}
              value={answerTo(question.id)}
              refused={refused}
              narrow
              onChange={(value) => setAnswer(question.id, value)}
              beside={index === found.asks.length - 1 && start}
            />
          ))}
        </form>
      ) : (
        <CardFoot>{start}</CardFoot>
      )}
      {failure && (
        <Problem
          title={
            failure.stopping
              ? words.couldntStopAdding(found.name)
              : words.couldntAdd(found.name)
          }
          className="mt-2"
        >
          {failure.reason}
        </Problem>
      )}
    </DeviceCard>
  );
}

// A device its app found but can't add: its card says so where Add would
// be, dimmed but readable, and a screen reader hears its app's reason.
function CantAddCard(props: { found: FoundDevice; index: number }) {
  const { found } = props;
  const { words } = useWords(addDevicesWords);
  return (
    <DeviceCard index={props.index}>
      <CardRound>
        <TypeIcon type={found.type} />
      </CardRound>
      <span className="mt-3.5 text-[15.5px] font-semibold">{found.name}</span>
      {found.description && <CardLine>{found.description}</CardLine>}
      <CardFoot>
        <Button
          type="button"
          variant="unavailable"
          className="w-full"
          aria-disabled="true"
          aria-label={cantAddLabel(found)}
        >
          {words.notSupported}
        </Button>
      </CardFoot>
    </DeviceCard>
  );
}
