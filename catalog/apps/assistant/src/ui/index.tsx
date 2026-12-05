import type {
  DeviceInfo,
  Hearing,
  Language,
  SpeechLanguage,
} from "@meetsanctum/app-sdk";
import {
  Button,
  PageBar,
  PageSection,
  Problem,
  defineAppUi,
  icons,
  languages,
  useHomeClock,
  useReducedMotion,
  useWords,
  type PageProps,
} from "@meetsanctum/ui-sdk";
import { useEffect, useId, useRef, type ReactNode } from "react";

import { version } from "../../sanctum-app.json";
import type { AssistantModel } from "../index";
import { assistantWords } from "../words";
import type { SpokenLine } from "../words.en";
import { ConversationsSection } from "./conversations";
import { useAssistant } from "./use-assistant";
import {
  examples,
  firstTry,
  hearingWords,
  leavesRoomOut,
  listeningAudio,
  modelLine,
  modelTry,
  oneMomentSaid,
  speakerLine,
  undoSaid,
} from "./words";

// The Assistant's page: how speech recognition is getting on, or what to
// try once it listens; Setup, with a first command to try; the smart
// speakers, each opening its own detail, with Add a smart speaker; the AI
// model that answers what the sentences don't, which AI Models chooses; the
// language they hear and speak, with a link to Household, which sets it;
// what you can say; and how long conversations are kept, with Delete all
// conversations.
// Devices stay the shell's: the page lists them and opens them there. It's
// the household's, the same on every device, in the screen's language, while
// what to say is in the language speech uses.

const help = "m-0 text-[13px] leading-[18px] text-muted-foreground";
const card = "flex flex-col gap-3 rounded-xl bg-foreground/5 p-4";

// A bar for a step whose length nobody knows: a segment that slides across
// and starts again, moved by its transform alone, and held still in the
// middle under Reduce motion.
function StepBar(props: { label: string }) {
  const segment = useRef<HTMLSpanElement>(null);
  const isStill = useReducedMotion();
  useEffect(() => {
    if (isStill || !segment.current?.animate) return;
    // The segment is 30% of the track: from wholly before it to wholly past.
    const sliding = segment.current.animate(
      [{ transform: "translateX(-100%)" }, { transform: "translateX(334%)" }],
      { duration: 1600, easing: "ease-in-out", iterations: Infinity },
    );
    return () => sliding.cancel();
  }, [isStill]);
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{props.label}</span>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-foreground/10"
        role="progressbar"
        aria-label={props.label}
      >
        <span
          ref={segment}
          className={`block h-full w-[30%] rounded-full bg-foreground ${isStill ? "ml-[35%]" : ""}`}
        />
      </div>
    </div>
  );
}

function Ready(props: { language: SpeechLanguage; leftOut?: string[] }) {
  const { words } = useWords(assistantWords);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <icons.Check aria-hidden="true" className="size-4 shrink-0" />
        <span className="text-sm font-medium">
          {words.ready(words.languageNames[props.language])}
        </span>
      </div>
      {props.leftOut?.includes("mood") && (
        <p className={help}>{words.moodsLeftOut}</p>
      )}
    </div>
  );
}

/** How hearing is doing, as a step with a bar, or ready. */
function HearingLine(props: { hearing: Hearing }) {
  const { words: said } = useWords(assistantWords);
  const words = hearingWords(said, props.hearing);
  if (props.hearing.state === "ready") {
    return (
      <Ready
        language={props.hearing.speechLanguage}
        leftOut={props.hearing.leftOut}
      />
    );
  }
  return words?.step ? <StepBar label={words.step} /> : null;
}

function HearingCard(props: {
  hearing: Hearing;
  room: string | null;
  /** Whether at least one speaker is online and every online speaker is muted. */
  allMuted: boolean;
  page: PageProps;
}) {
  const { hearing, page, room } = props;
  const id = useId();
  const { words: said } = useWords(assistantWords);
  if (props.allMuted && hearing.state === "ready") {
    return <MutedCard />;
  }
  const words = hearingWords(said, hearing);
  // The shell's own notice says it's off and opens its settings.
  if (!words) return null;
  return (
    <section
      aria-labelledby={id}
      aria-live="polite"
      className={`${card} gap-2.5 p-5`}
    >
      <h2 id={id} className="m-0 text-xl leading-7 font-semibold">
        {words.title}
      </h2>
      <p className="m-0 text-sm leading-5 text-muted-foreground">
        {words.help}
        {hearing.state === "ready" &&
          (room ? (
            <>
              {` ${said.try} ${said.quote.open}`}
              <span lang={hearing.speechLanguage}>
                {firstTry(hearing.speechLanguage, room)}
              </span>
              {said.quote.close}
              {leavesRoomOut(hearing.speechLanguage) && said.atSpeakerIn(room)}.
            </>
          ) : (
            ` ${said.assignSpeakerRoom}`
          ))}
      </p>
      <HearingLine hearing={hearing} />
      {words.action === "addDevices" && (
        <div className="flex">
          <Button onClick={() => page.addDevices()}>{said.addSpeaker}</Button>
        </div>
      )}
    </section>
  );
}

function MutedCard() {
  const id = useId();
  const { words } = useWords(assistantWords);
  return (
    <section
      aria-labelledby={id}
      aria-live="polite"
      className={`${card} gap-2.5 p-5`}
    >
      <h2 id={id} className="m-0 text-xl leading-7 font-semibold">
        {words.muted.title}
      </h2>
      <p className="m-0 text-sm leading-5 text-muted-foreground">
        {words.muted.help}
      </p>
    </section>
  );
}

function Row(props: {
  icon: ReactNode;
  title: string;
  line: ReactNode;
  onPress: () => void;
}) {
  return (
    <Button variant="row" size="row" type="button" onClick={props.onPress}>
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-foreground/8">
        {props.icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
        <span className="truncate text-[15px] leading-5 font-medium">
          {props.title}
        </span>
        <span className="text-[13px] leading-[18px] text-muted-foreground">
          {props.line}
        </span>
      </span>
      <icons.ChevronRight
        aria-hidden="true"
        className="size-4 shrink-0 text-muted-foreground"
      />
    </Button>
  );
}

function speakerIcon(device: DeviceInfo) {
  const Icon =
    device.availability === "offline"
      ? icons.CircleMinus
      : listeningAudio(device)?.state?.muted
        ? icons.MicOff
        : icons.Speaker;
  return <Icon aria-hidden="true" className="size-4" />;
}

function Speakers(props: {
  speakers: DeviceInfo[];
  roomName: (id: string | null) => string | null;
  page: PageProps;
}) {
  const { words } = useWords(assistantWords);
  return (
    <PageSection
      id="assistant-speakers"
      title={words.smartSpeakers}
      action={
        <Button
          variant="outline"
          size="sm"
          onClick={() => props.page.addDevices()}
        >
          {words.addSpeaker}
        </Button>
      }
    >
      <div className="flex flex-col">
        {props.speakers.map((device) => (
          <Row
            key={device.id}
            icon={speakerIcon(device)}
            title={device.name}
            line={speakerLine(words, device, props.roomName(device.roomId))}
            onPress={() => props.page.openDevice(device.id)}
          />
        ))}
      </div>
    </PageSection>
  );
}

function markSpeech(line: SpokenLine, language: SpeechLanguage) {
  return line.map((part, index) =>
    typeof part === "string" ? (
      part
    ) : (
      <span key={index} lang={language}>
        {part.speech}
      </span>
    ),
  );
}

function Examples(props: {
  language: SpeechLanguage;
  room: string | null;
  modelState: ReturnType<typeof useAssistant>["modelState"];
}) {
  const { words } = useWords(assistantWords);
  const phrases = examples(words, props.language, props.room);
  if (props.modelState !== "unknown") {
    phrases.push({
      say: modelTry(props.language, null),
      what:
        props.modelState === "ready"
          ? words.model.example
          : props.modelState === "down"
            ? words.model.exampleDown
            : words.model.exampleWithout,
    });
  }
  return (
    <>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {phrases.map(({ say, what }) => (
          <li key={say} className="flex flex-col gap-0.5">
            <span className="text-sm font-medium">
              {words.quote.open}
              <span lang={props.language}>{say}</span>
              {words.quote.close}
            </span>
            <span className="text-[13px] leading-[18px] text-muted-foreground">
              {typeof what === "string"
                ? what
                : markSpeech(what, props.language)}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

// Which model answers what the sentences don't, and where, or that none
// does yet, with AI Models a press away; Settings there adds and changes it.
function ModelSection(props: {
  source: AssistantModel["source"];
  page: PageProps;
  /** What the model does, which the page says but Setup doesn't. */
  help?: ReactNode;
}) {
  const id = useId();
  const clock = useHomeClock();
  const { words } = useWords(assistantWords);
  const model = words.model;
  const { source } = props;
  let content: ReactNode;
  if (!source) {
    content = (
      <div className={card}>
        <div className="flex flex-col gap-0.5">
          <p className="m-0 text-sm font-medium">{model.none}</p>
          <p className={help}>{model.noneHelp}</p>
        </div>
        <div className="flex">
          <Button variant="outline" onClick={props.page.openAiModels}>
            {model.choose}
          </Button>
        </div>
      </div>
    );
  } else {
    const down = source.downSince ? Date.parse(source.downSince) : null;
    const since =
      down === null
        ? null
        : clock.date(down) === clock.date()
          ? clock.timeText(down)
          : `${clock.dayText(down)}, ${clock.timeText(down)}`;
    const Icon = since ? icons.CircleAlert : icons.Sparkles;
    content = (
      <div className={`${card} gap-1 p-1.5`}>
        <Row
          icon={<Icon aria-hidden="true" className="size-4" />}
          title={source.model}
          line={<ModelPlaceLine source={source} />}
          onPress={props.page.openAiModels}
        />
        {(props.help || since) && (
          <p className={`${help} px-2.5 pb-2`}>
            {since ? model.downHelp(since) : props.help}
          </p>
        )}
      </div>
    );
  }
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="m-0 text-[15px] leading-[22px] font-medium">
        {model.title}
      </h2>
      {content}
    </section>
  );
}

// Local with a house, or Cloud with a cloud, as AI Models in Settings and
// the chat say it, then where the model runs: in words beside the icon,
// never by colour.
function ModelPlaceLine(props: { source: { name: string; inHome: boolean } }) {
  const { words } = useWords(assistantWords);
  const Icon = props.source.inHome ? icons.House : icons.Cloud;
  return (
    <>
      <Icon
        aria-hidden="true"
        className="mr-1.5 inline size-3.5 shrink-0 align-[-3px]"
      />
      {modelLine(words, props.source)}
    </>
  );
}

const firstRoom = (
  speakers: DeviceInfo[] | undefined,
  roomName: (id: string | null) => string | null,
) =>
  (speakers ?? [])
    .map((speaker) => roomName(speaker.roomId))
    .find((name) => name !== null) ?? null;

function LoadFailed(props: { onRetry: () => void }) {
  const { words } = useWords(assistantWords);
  return (
    <section className={card}>
      <Problem title={words.loadFailed.title}>{words.loadFailed.help}</Problem>
      <div className="flex">
        <Button variant="outline" onClick={props.onRetry}>
          {words.loadFailed.retry}
        </Button>
      </div>
    </section>
  );
}

// The language smart speakers hear and speak, which Household sets: the
// home's, or English where Sanctum can't hear or speak the home's.
function LanguageCard(props: {
  language: Language;
  speechLanguage: SpeechLanguage;
  page: PageProps;
}) {
  const { words } = useWords(assistantWords);
  const fallback = props.speechLanguage !== props.language;
  return (
    <div className={card}>
      <p className="m-0 text-sm font-medium" lang={props.speechLanguage}>
        {languages[props.speechLanguage].name}
      </p>
      <p className={help}>
        {fallback
          ? words.speech.fallback(words.languageNames[props.language])
          : words.speech.follows}
      </p>
      <div className="flex">
        <Button variant="link" onClick={props.page.openHousehold}>
          {words.speech.change}
        </Button>
      </div>
    </div>
  );
}

function MainPage(page: PageProps) {
  const { language: screen, words } = useWords(assistantWords);
  const assistant = useAssistant(screen);
  const { hearing, speakers, roomName, model } = assistant;
  const languageId = useId();
  const room = firstRoom(speakers, roomName);
  const title = <PageBar title={words.name} titleLang={screen} />;

  if (!hearing || !speakers) {
    return (
      <div lang={screen} className="contents">
        {title}
        {assistant.hasFailed && (
          <LoadFailed onRetry={() => void assistant.reload()} />
        )}
      </div>
    );
  }
  const { language, speechLanguage, activeLanguage } = hearing;
  const tryLanguage = activeLanguage ?? speechLanguage;
  const onlineSpeakers = speakers.filter(
    (speaker) => speaker.availability === "online",
  );
  const allMuted =
    onlineSpeakers.length > 0 &&
    onlineSpeakers.every((speaker) => listeningAudio(speaker)?.state?.muted);
  const hearingCard = (
    <HearingCard
      hearing={hearing}
      room={room}
      allMuted={allMuted}
      page={page}
    />
  );
  // Without a smart speaker there is one thing to do: add one.
  if (hearing.state === "no_speaker") {
    return (
      <div lang={screen} className="contents">
        {title}
        {hearingCard}
        <ConversationsSection />
      </div>
    );
  }
  return (
    <div lang={screen} className="contents">
      {title}
      {hearingCard}
      <PageSection id="assistant-setup" title={words.setup}>
        <Row
          icon={<icons.ListChecks aria-hidden="true" className="size-4" />}
          title={words.setUp}
          line={words.tryFirst}
          onPress={() => page.open("setup")}
        />
      </PageSection>
      {speakers.length > 0 && (
        <Speakers speakers={speakers} roomName={roomName} page={page} />
      )}
      {model && (
        <ModelSection
          source={model.source}
          page={page}
          help={markSpeech(
            words.model.help(undoSaid(tryLanguage)),
            tryLanguage,
          )}
        />
      )}
      <section aria-labelledby={languageId} className="flex flex-col gap-2">
        <h2
          id={languageId}
          className="m-0 text-[15px] leading-[22px] font-medium"
        >
          {words.language}
        </h2>
        <LanguageCard
          language={language}
          speechLanguage={speechLanguage}
          page={page}
        />
      </section>
      <PageSection id="assistant-say" title={words.whatToSay}>
        <div className="flex flex-col gap-3 px-2.5 py-2">
          <Examples
            language={tryLanguage}
            room={room}
            modelState={assistant.modelState}
          />
        </div>
      </PageSection>
      <ConversationsSection />
    </div>
  );
}

// Setup, opened from the page whenever someone wants it: the language it
// hears, which Household sets, a first command to try and, with a model
// and speakers that hear more than its sentences, something only the model
// answers. Done goes back to the page.
function SetupPage(page: PageProps) {
  const { language: screen, words } = useWords(assistantWords);
  const assistant = useAssistant(screen);
  const { hearing, speakers, roomName, model } = assistant;
  const titleId = useId();
  const room = firstRoom(speakers, roomName);
  const tryLanguage = hearing?.activeLanguage ?? hearing?.speechLanguage;
  const quoted = (said: string, language: SpeechLanguage) => (
    <>
      {words.quote.open}
      <span lang={language}>{said}</span>
      {words.quote.close}
    </>
  );

  return (
    <div lang={screen} className="contents">
      <PageBar
        title={words.setup}
        titleLang={screen}
        actions={[
          { id: "done", label: words.done, primary: true, onPress: page.back },
        ]}
      />
      <section aria-labelledby={titleId} className="flex flex-col gap-4">
        <h2 id={titleId} className="m-0 text-[17px] leading-6 font-semibold">
          {words.tryIt}
        </h2>
        {hearing && (
          <LanguageCard
            language={hearing.language}
            speechLanguage={hearing.speechLanguage}
            page={page}
          />
        )}
        {tryLanguage && room && (
          <>
            <p className="m-0 text-xl leading-7 font-semibold">
              {quoted(firstTry(tryLanguage, room), tryLanguage)}
            </p>
            <p className="m-0 text-sm leading-5 text-muted-foreground">
              {leavesRoomOut(tryLanguage)
                ? words.wakeWordIn(room)
                : words.wakeWord}{" "}
              {words.model.firstTryHelp}
            </p>
            {assistant.modelState === "ready" && hearing?.openSpeech && (
              <>
                <p className="m-0 text-xl leading-7 font-semibold">
                  {quoted(modelTry(tryLanguage, room), tryLanguage)}
                </p>
                <p className="m-0 text-sm leading-5 text-muted-foreground">
                  {markSpeech(
                    words.model.secondTry(oneMomentSaid(tryLanguage)),
                    tryLanguage,
                  )}
                </p>
              </>
            )}
          </>
        )}
        {speakers && speakers.length > 0 && !room && (
          <p className="m-0 text-sm leading-5 text-muted-foreground">
            {words.assignSpeakerRoom}
          </p>
        )}
        {hearing && (
          <div aria-live="polite">
            <HearingLine hearing={hearing} />
          </div>
        )}
        {model && <ModelSection source={model.source} page={page} />}
        {speakers && speakers.length > 0 ? (
          <PageSection id="assistant-setup-speakers" title={words.yourSpeakers}>
            <div className="flex flex-col">
              {speakers.map((device) => (
                <Row
                  key={device.id}
                  icon={speakerIcon(device)}
                  title={device.name}
                  line={speakerLine(words, device, roomName(device.roomId))}
                  onPress={() => page.openDevice(device.id)}
                />
              ))}
            </div>
          </PageSection>
        ) : (
          <div className={card}>
            <p className="m-0 text-sm font-medium">{words.noSpeaker}</p>
            <div className="flex">
              <Button variant="outline" onClick={() => page.addDevices()}>
                {words.addSpeaker}
              </Button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

export default defineAppUi({
  id: "sanctum.assistant",
  version,
  pages: { main: MainPage, setup: SetupPage },
});
