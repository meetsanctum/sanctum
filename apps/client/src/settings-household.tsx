import {
  currencies,
  languageIds,
  languages,
  speechLanguage,
  temperatureUnits,
  type Currency,
  type DeviceInfo,
  type HomeLocation,
  type Language,
  type OutsideSettings,
  type Places,
  type TemperatureUnit,
} from "@meetsanctum/app-sdk";
import type { HourCycle } from "@meetsanctum/app-sdk/clock";
import {
  Button,
  Input,
  NativeSelect,
  NativeSelectOption,
  Problem,
  SegmentedControl,
  Switch,
  useWords,
  type LiveFeed,
} from "@meetsanctum/ui-sdk";
import {
  useEffect,
  useId,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import { Section } from "./components";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { CoreError, coreJson } from "./core-fetch";
import { problemReason } from "./device-parts";
import { outsideWords } from "./outside-words";
import {
  OutsideField,
  outsideChangeOf,
  outsideDraftOf,
  useOutsideSettings,
  type OutsideDraft,
} from "./settings-outside";
import { settingsTitles } from "./settings-title-words";
import { settingsWords } from "./settings-words";

// Settings → Household: the home's name and where the home is: its latitude,
// longitude, elevation and time zone, which Weather and natural light work
// from, for every client. The elevation is optional and goes with the
// coordinates. The time zone stands on its own, so a household that keeps
// its coordinates to itself still has its clock. The suggestion from the
// home's public IP address asks services on the internet, so it comes only
// when someone presses its button, and fills the fields for them to check
// and save. The temperature unit is how the home shows temperatures, in
// rooms, sensors and Weather alike; what sensors and forecasts say stays in
// Celsius. 24-hour time is how the home writes times, 14:30 or 2:30 PM, on
// every screen and device alike. The language is the home's one language,
// which smart speakers hear and speak, or English where Sanctum can't hear
// or speak it; the Assistant's page shows it and links here. The outside
// temperature is the one reading apps, automations and the Assistant use
// (settings-outside.tsx), saved with the rest.

type Coordinates = {
  latitude: number;
  longitude: number;
  elevation: number | null;
};
type HomeInfo = {
  name: string;
  timeZone: string | null;
  coordinates: Coordinates | null;
  temperatureUnit: TemperatureUnit;
  currency: Currency;
  hourCycle: HourCycle;
  language: Language;
};

type Suggestion = HomeLocation & { place: string | null };

// The time zones this device knows, for the field's suggestions.
const timeZones =
  typeof Intl.supportedValuesOf === "function"
    ? Intl.supportedValuesOf("timeZone")
    : [];
const deviceTimeZone = () =>
  Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";

// A currency by its name in the words' language, with its code: "Swiss
// Franc (CHF)"; the code alone where this device can't name it.
function currencyName(currency: Currency, language: string) {
  try {
    const name = new Intl.DisplayNames([language], { type: "currency" }).of(
      currency,
    );
    return name && name !== currency ? `${name} (${currency})` : currency;
  } catch {
    return currency;
  }
}

const label = "text-[13px] leading-[18px] font-medium text-muted-foreground";
const field =
  "h-10 bg-background text-[15px] text-foreground placeholder:text-muted-foreground md:text-[15px]";

export function HouseholdSection(props: {
  // The way back of Settings' Household page, which it is the whole of.
  page?: ReactNode;
  // The shell's live socket, devices and places, for the outside
  // temperature's choices.
  live?: LiveFeed;
  devices?: readonly DeviceInfo[];
  places?: Places;
  // Opens a sensor's detail, for its own history setting.
  onOpenDevice?: (deviceId: string) => void;
}) {
  const { language, words: titles } = useWords(settingsTitles);
  return (
    <Section
      id="settings-household"
      title={titles.household}
      titleLang={language}
      page={props.page ?? null}
    >
      <HomeForm
        live={props.live}
        devices={props.devices ?? []}
        places={props.places}
        onOpenDevice={props.onOpenDevice}
      />
    </Section>
  );
}

// What the fields hold, as typed.
type Draft = {
  name: string;
  latitude: string;
  longitude: string;
  elevation: string;
  timeZone: string;
  temperatureUnit: TemperatureUnit;
  currency: Currency;
  hourCycle: HourCycle;
  language: Language;
};

const numberText = (value: number | null | undefined) =>
  value === null || value === undefined ? "" : String(value);
// A field's number as typed, with a decimal point or comma; NaN when empty.
const numberOf = (text: string) =>
  text.trim() ? Number(text.trim().replace(",", ".")) : NaN;

const draftOf = (home: HomeInfo): Draft => ({
  name: home.name,
  latitude: home.coordinates ? String(home.coordinates.latitude) : "",
  longitude: home.coordinates ? String(home.coordinates.longitude) : "",
  elevation: numberText(home.coordinates?.elevation),
  // Until someone sets one, the host's applies, so none is filled in.
  timeZone: home.timeZone ?? "",
  temperatureUnit: home.temperatureUnit,
  currency: home.currency,
  hourCycle: home.hourCycle,
  language: home.language,
});

// Where the fields put the home: no coordinates, nor elevation, when both
// are left empty, and undefined when they do not make a place, or have no
// time zone. The elevation, in metres, is optional with them.
function whereOf(
  draft: Draft,
): Pick<HomeInfo, "timeZone" | "coordinates"> | undefined {
  const latitude = draft.latitude.trim().replace(",", ".");
  const longitude = draft.longitude.trim().replace(",", ".");
  const elevation = draft.elevation.trim().replace(",", ".");
  const timeZone = draft.timeZone.trim() || null;
  if (!latitude && !longitude) return { timeZone, coordinates: null };
  const coordinates = {
    latitude: Number(latitude),
    longitude: Number(longitude),
    elevation: elevation ? Number(elevation) : null,
  };
  const valid =
    latitude !== "" &&
    longitude !== "" &&
    Math.abs(coordinates.latitude) <= 90 &&
    Math.abs(coordinates.longitude) <= 180 &&
    (coordinates.elevation === null ||
      (coordinates.elevation >= -500 && coordinates.elevation <= 9000)) &&
    timeZone !== null;
  return valid ? { timeZone, coordinates } : undefined;
}

function HomeForm(props: {
  live?: LiveFeed;
  devices: readonly DeviceInfo[];
  places?: Places;
  onOpenDevice?: (deviceId: string) => void;
}) {
  const { language, words: allWords } = useWords(settingsWords);
  const words = allWords.household;
  const outsideSaid = outsideWords[language];
  const ids = useId();
  const unitName = useId();
  const [home, setHome] = useState<HomeInfo>();
  const [draft, setDraft] = useState<Draft>();
  const [note, setNote] = useState<
    { kind: "saved" } | { kind: "found"; place: string | null }
  >();
  const [problem, setProblem] = useState<{ title: string; reason: string }>();
  const [working, setWorking] = useState<"saving" | "suggesting">();

  useEffect(() => {
    let isCurrent = true;
    coreJson<HomeInfo>("/api/places/home")
      .then((answer) => {
        if (!isCurrent) return;
        setHome(answer);
        setDraft(draftOf(answer));
      })
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
  }, []);
  // After the home's details, which the form waits for.
  const {
    settings: outside,
    setSettings: setOutside,
    loadError: outsideLoadError,
    loading: outsideLoading,
    reload: reloadOutside,
  } = useOutsideSettings(props.live);
  // Undefined until someone changes it here, so the core's changes show.
  const [outsideEdit, setOutsideEdit] = useState<OutsideDraft>();
  const [isAsking, setIsAsking] = useState(false);

  if (!home || !draft) return null;

  const outsideDraft = outside && (outsideEdit ?? outsideDraftOf(outside));
  const outsideChange =
    outside && outsideDraft ? outsideChangeOf(outside, outsideDraft) : null;
  const changeOutside = (next: OutsideDraft) => {
    setOutsideEdit(next);
    setNote(undefined);
    setProblem(undefined);
  };

  const change =
    <K extends keyof Draft>(key: K) =>
    (value: Draft[K]) => {
      setDraft((current) => current && { ...current, [key]: value });
      setNote(undefined);
      setProblem(undefined);
    };
  const where = whereOf(draft);
  const name = draft.name.trim();
  const coordinatesChanged =
    where?.coordinates?.latitude !== home.coordinates?.latitude ||
    where?.coordinates?.longitude !== home.coordinates?.longitude ||
    where?.coordinates?.elevation !== home.coordinates?.elevation;
  // Only send fields changed here, since another device may have saved since
  // these settings opened. Coordinates and elevation form one field.
  const changes = {
    ...(name !== home.name && { name }),
    ...(where &&
      where.timeZone !== home.timeZone && { timeZone: where.timeZone }),
    ...(where && coordinatesChanged && { coordinates: where.coordinates }),
    ...(draft.temperatureUnit !== home.temperatureUnit && {
      temperatureUnit: draft.temperatureUnit,
    }),
    ...(draft.currency !== home.currency && { currency: draft.currency }),
    ...(draft.hourCycle !== home.hourCycle && { hourCycle: draft.hourCycle }),
    ...(draft.language !== home.language && { language: draft.language }),
  };
  const unchanged = Object.keys(changes).length === 0 && !outsideChange;
  const hasCoordinates = !!(draft.latitude.trim() || draft.longitude.trim());
  const needsTimeZone = !draft.timeZone.trim() && hasCoordinates;
  const dropsElevation = !!draft.elevation.trim() && !hasCoordinates;

  const suggest = async () => {
    setWorking("suggesting");
    setNote(undefined);
    setProblem(undefined);
    try {
      const found = await coreJson<Suggestion>(
        "/api/places/home/suggest-location",
        { method: "POST", json: {} },
      );
      setDraft((current) => {
        if (!current) return current;
        // The suggested height and time zone belong to its coordinates.
        // Keep the whole location if it was edited while we waited.
        const hasLocationEdits =
          current.latitude !== draft.latitude ||
          current.longitude !== draft.longitude ||
          current.elevation !== draft.elevation ||
          current.timeZone !== draft.timeZone;
        if (hasLocationEdits) return current;
        // Without a height from Open-Meteo, the elevation of the same place
        // stays; another place's goes.
        const isSamePlace =
          numberOf(current.latitude) === found.latitude &&
          numberOf(current.longitude) === found.longitude;
        return {
          ...current,
          latitude: String(found.latitude),
          longitude: String(found.longitude),
          elevation:
            found.elevation === null && isSamePlace
              ? current.elevation
              : numberText(found.elevation),
          timeZone: found.timeZone,
        };
      });
      setNote({ kind: "found", place: found.place });
    } catch {
      setProblem({
        title: words.notFound,
        reason: words.notFoundReason,
      });
    } finally {
      setWorking(undefined);
    }
  };

  const save = async (event?: FormEvent, confirmed = false) => {
    event?.preventDefault();
    if (working || where === undefined || !name || unchanged) return;
    // Not keeping Weather's history deletes it, so it asks first.
    if (outsideChange?.weatherHistoryKept === false && !confirmed) {
      setIsAsking(true);
      return;
    }
    setWorking("saving");
    setNote(undefined);
    setProblem(undefined);
    try {
      if (Object.keys(changes).length > 0) await saveHome();
      if (outsideChange) {
        try {
          const saved = await coreJson<OutsideSettings>("/api/outside/update", {
            method: "POST",
            json: outsideChange,
          });
          setOutside(saved);
          setOutsideEdit((current) => {
            if (!current || current === outsideEdit) return undefined;
            return {
              ...outsideDraftOf(saved),
              ...(current.source !== outsideDraft?.source ||
              current.sourceChosen !== outsideDraft?.sourceChosen
                ? { source: current.source, sourceChosen: current.sourceChosen }
                : {}),
              ...(current.weatherHistoryKept !==
              outsideDraft?.weatherHistoryKept
                ? { weatherHistoryKept: current.weatherHistoryKept }
                : {}),
            };
          });
        } catch (error) {
          setProblem({
            title: outsideSaid.notSaved,
            reason: problemReason(language, error),
          });
          return;
        }
      }
      setNote({ kind: "saved" });
    } catch (error) {
      setProblem({
        title: words.notSaved,
        reason:
          error instanceof CoreError && error.code === "invalid_request"
            ? words.unknownPlace
            : problemReason(language, error),
      });
    } finally {
      setWorking(undefined);
    }
  };

  // The home's own details, rebased on what the core saved, keeping only
  // the edits made while the request was in flight.
  const saveHome = async () => {
    const saved = await coreJson<HomeInfo>("/api/places/home/update", {
      method: "POST",
      json: changes,
    });
    setHome(saved);
    setDraft((current) => {
      const next = draftOf(saved);
      if (!current || current === draft) return next;
      const keys = Object.keys(draft) as (keyof Draft)[];
      return {
        ...next,
        ...Object.fromEntries(
          keys
            .filter((key) => current[key] !== draft[key])
            .map((key) => [key, current[key]]),
        ),
      };
    });
  };

  return (
    <form onSubmit={save} lang={language} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <label htmlFor={`${ids}-name`} className={label}>
          {words.name}
        </label>
        <Input
          id={`${ids}-name`}
          value={draft.name}
          maxLength={60}
          onChange={(event) => change("name")(event.target.value)}
          className={field}
          required
        />
      </div>
      <div className="flex gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <label htmlFor={`${ids}-latitude`} className={label}>
            {words.latitude}
          </label>
          <Input
            id={`${ids}-latitude`}
            inputMode="decimal"
            value={draft.latitude}
            onChange={(event) => change("latitude")(event.target.value)}
            className={field}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <label htmlFor={`${ids}-longitude`} className={label}>
            {words.longitude}
          </label>
          <Input
            id={`${ids}-longitude`}
            inputMode="decimal"
            value={draft.longitude}
            onChange={(event) => change("longitude")(event.target.value)}
            className={field}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <label htmlFor={`${ids}-elevation`} className={label}>
            {words.elevation}
          </label>
          <Input
            id={`${ids}-elevation`}
            inputMode="decimal"
            value={draft.elevation}
            onChange={(event) => change("elevation")(event.target.value)}
            className={field}
          />
        </div>
      </div>
      {dropsElevation && (
        <span className={`-mt-2 ${label}`}>{words.dropsElevation}</span>
      )}
      <div className="flex flex-col gap-2">
        <label htmlFor={`${ids}-time-zone`} className={label}>
          {words.timeZone}
        </label>
        <Input
          id={`${ids}-time-zone`}
          list={`${ids}-time-zones`}
          value={draft.timeZone}
          placeholder={words.forExample(deviceTimeZone() || "Europe/Zurich")}
          onChange={(event) => change("timeZone")(event.target.value)}
          className={field}
        />
        {needsTimeZone && <span className={label}>{words.needsTimeZone}</span>}
        <datalist id={`${ids}-time-zones`}>
          {timeZones.map((zone) => (
            <option key={zone} value={zone} />
          ))}
        </datalist>
      </div>
      <p className={`m-0 ${label}`}>{words.where}</p>
      <div className="flex min-w-0 flex-col gap-2">
        <span id={`${unitName}-label`} className={label}>
          {words.temperatureUnit}
        </span>
        <SegmentedControl
          labelledBy={`${unitName}-label`}
          describedBy={`${unitName}-hint`}
          options={temperatureUnits.map((unit) => ({
            value: unit,
            label: allWords.units[unit],
          }))}
          value={draft.temperatureUnit}
          onValueChange={change("temperatureUnit")}
          className="self-start"
        />
        <span id={`${unitName}-hint`} className={label}>
          {words.temperatureUnitHint}
        </span>
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor={`${ids}-currency`} className={label}>
          {words.currency}
        </label>
        <NativeSelect
          id={`${ids}-currency`}
          aria-describedby={`${ids}-currency-hint`}
          className="w-56"
          value={draft.currency}
          onChange={(event) =>
            change("currency")(event.currentTarget.value as Currency)
          }
        >
          {currencies.map((currency) => (
            <NativeSelectOption key={currency} value={currency}>
              {currencyName(currency, language)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <span id={`${ids}-currency-hint`} className={label}>
          {words.currencyHint}
        </span>
      </div>
      {outsideLoadError && (
        <div className="flex flex-col items-start gap-2">
          <Problem title={outsideSaid.notLoaded}>
            {outsideSaid.loadAgain}
          </Problem>
          <Button
            type="button"
            variant="outline"
            disabled={outsideLoading}
            onClick={reloadOutside}
          >
            {outsideSaid.retry}
          </Button>
        </div>
      )}
      {outside && outsideDraft && (
        <OutsideField
          settings={outside}
          draft={outsideDraft}
          onChange={changeOutside}
          devices={props.devices}
          places={props.places}
          unit={draft.temperatureUnit}
          hasLocation={home.coordinates !== null}
          onOpenDevice={props.onOpenDevice}
          labelClassName={label}
        />
      )}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor={`${ids}-hours`} className="text-sm font-medium">
            {words.hours}
          </label>
          <Switch
            id={`${ids}-hours`}
            aria-describedby={`${ids}-hours-hint`}
            checked={draft.hourCycle === "24h"}
            onCheckedChange={(on) => change("hourCycle")(on ? "24h" : "12h")}
          />
        </div>
        <span id={`${ids}-hours-hint`} className={label}>
          {words.hoursHint}
        </span>
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor={`${ids}-language`} className={label}>
          {words.language}
        </label>
        <NativeSelect
          id={`${ids}-language`}
          aria-describedby={`${ids}-language-hint`}
          className="w-56"
          value={draft.language}
          onChange={(event) =>
            change("language")(event.currentTarget.value as Language)
          }
        >
          {languageIds.map((language) => (
            <NativeSelectOption key={language} value={language} lang={language}>
              {languages[language].name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <span id={`${ids}-language-hint`} className={label}>
          {speechLanguage(draft.language) === draft.language
            ? words.speaks
            : words.speaksEnglish(languages[draft.language].name)}
        </span>
      </div>
      {problem ? (
        <Problem title={problem.title}>{problem.reason}</Problem>
      ) : (
        note && (
          <p role="status" className="m-0 text-sm">
            {note.kind === "saved"
              ? words.saved
              : note.place
                ? words.foundNear(note.place)
                : words.found}
          </p>
        )
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          disabled={!!working || where === undefined || !name || unchanged}
        >
          {words.save}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!!working}
          onClick={() => void suggest()}
        >
          {words.suggest}
        </Button>
      </div>
      <p className={`m-0 ${label}`}>{words.suggestAbout}</p>
      <Dialog open={isAsking} onOpenChange={setIsAsking}>
        <DialogContent lang={language} showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{outsideSaid.forgetTitle}</DialogTitle>
            <DialogDescription>{outsideSaid.forgetAbout}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              autoFocus
              onClick={() => setIsAsking(false)}
            >
              {outsideSaid.cancel}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                setIsAsking(false);
                void save(undefined, true);
              }}
            >
              {outsideSaid.deleteHistory}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}
