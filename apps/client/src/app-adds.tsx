import {
  deviceCategories,
  entityReadPermission,
  type AppInfo,
  type CapabilityKind,
  type DeviceInfo,
  type EntityInfo,
  type PieceWords,
  type Room,
  type Picked,
  type SampleTile,
  type ManifestInfo,
  type WorkflowInfo,
} from "@meetsanctum/app-sdk";
import {
  SectionButton,
  SectionTile,
  tileIconOf,
  useWords,
  WidgetCard,
} from "@meetsanctum/ui-sdk";
import {
  ChevronRight,
  FileText,
  LayoutDashboard,
  LayoutGrid,
  Share2,
  SquarePlus,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { list } from "@meetsanctum/app-sdk/words";

import { appsWords } from "./apps-words";
import { Sentence } from "./automations/parts";
import type { Part } from "./automations/sentences";
import { categoryOrder } from "./category-looks";
import { Section } from "./components";
import { settingsWords } from "./settings-words";

// What an app adds to the home, on its settings page: a driver's devices,
// its widgets and room section, each drawn by the shell from the manifest's
// samples as a slice of Home, on Home's background, its device pages, its
// workflow pieces as sentences with sample values, and the information it
// shares with other apps. Every count is the home's own, as the page opened;
// a part an app has nothing for is left out.

/** What the home has now, for the counts. */
export type HomeNow = {
  apps: readonly AppInfo[];
  devices: readonly DeviceInfo[];
  rooms: readonly Room[];
  /** The app's own entities, its tiles and cards among them. */
  entities: readonly EntityInfo[];
  workflows: readonly WorkflowInfo[];
};

// The kinds of devices it names, in the order the sidebar lists them.
const kindOrder = categoryOrder.flatMap((id) =>
  deviceCategories
    .find((category) => category.id === id)!
    .holds.map(({ kind }) => kind),
);

function Line(props: { icon: LucideIcon; title: ReactNode; detail: string }) {
  const Icon = props.icon;
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span
        aria-hidden="true"
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground/8"
      >
        <Icon className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-px leading-tight">
        <span className="truncate text-sm font-medium">{props.title}</span>
        <span className="truncate text-[13px] font-medium text-muted-foreground">
          {props.detail}
        </span>
      </span>
    </div>
  );
}

// A slice of Home on its own background, which a screen reader hears as
// one picture of what it shows; nothing in it can be pressed.
function HomeSlice(props: {
  background: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <div
      role="img"
      aria-label={props.label}
      className="home-slice rounded-md p-4"
      style={{ background: props.background }}
    >
      <div inert className="flex flex-col gap-3">
        {props.children}
      </div>
    </div>
  );
}

// A section's samples as its tiles or chips, which press nothing.
function samplesOf(tiles: readonly Picked<SampleTile>[], isChip: boolean) {
  // A manifest gives each preview a fixed order, and names can repeat.
  return tiles.map((tile, index) => {
    const shared = {
      icon: tileIconOf[tile.icon],
      name: tile.name,
      active: tile.active,
      onClick: () => undefined,
    };
    return isChip ? (
      <SectionButton key={index} {...shared} />
    ) : (
      <SectionTile
        key={index}
        {...shared}
        colours={tile.colours}
        dim={tile.dim}
      />
    );
  });
}

export function AppAdds(props: {
  app: AppInfo;
  manifest: ManifestInfo;
  now: HomeNow;
  /** Home's background, which the previews stand on. */
  background: string;
}) {
  const { app, manifest, now } = props;
  const { language, words: all } = useWords(appsWords);
  const words = all.adds;
  const settings = useWords(settingsWords).words;
  const { provides } = manifest;
  const own = now.devices.filter((device) => device.driver === app.id);
  // A kind this build has no words for is left out, and so is a page
  // whose kinds are all unfamiliar; a driver's page on its own devices
  // names none.
  const devicePages = app.provides.devicePages
    .map((page) => ({
      ...page,
      kinds: page.kinds.filter((kind) => kindOrder.includes(kind)),
    }))
    .filter((page) => page.devices === "own" || page.kinds.length > 0);
  return (
    <div lang={language} className="contents">
      {manifest.driver && (
        <Section id="settings-app-devices" title={words.devicesItBrings}>
          <Line
            icon={SquarePlus}
            title={
              own.length === 0
                ? settings.overview.noneYet
                : settings.devices(own.length)
            }
            detail={
              own.length === 0
                ? words.addThem
                : list(
                    language,
                    // The first in the list starts the line.
                    capabilityKinds(own).map((kind, at) =>
                      at === 0
                        ? words.kinds[kind].first
                        : words.kinds[kind].other,
                    ),
                  )
            }
          />
        </Section>
      )}
      {provides.widgets.length > 0 && (
        <Section
          id="settings-app-widgets"
          title={provides.widgets.length === 1 ? words.widget : words.widgets}
          hint={words.drawnFromSample}
        >
          {provides.widgets.map((widget) => {
            const shown = now.entities.some(
              (entity) => entity.type === widget.id,
            );
            return (
              <div key={widget.id} className="flex flex-col gap-3">
                <Line
                  icon={LayoutDashboard}
                  title={widget.title}
                  detail={`${shown ? words.onHome : words.onHomeOnce(app.name)} · ${words.cells(widget.size.columns, widget.size.rows)}`}
                />
                <HomeSlice
                  background={props.background}
                  label={words.widgetPreview(widget.title)}
                >
                  <div className="tile-grid auto-rows-(--cell)">
                    <WidgetCard
                      title={widget.title}
                      color={app.icon?.color ?? null}
                      size={widget.size}
                      content={widget.preview}
                    />
                  </div>
                </HomeSlice>
              </div>
            );
          })}
        </Section>
      )}
      {provides.roomSections.map((section) => {
        const placeIds = new Set(
          now.entities.flatMap((entity) =>
            entity.type === section.entityType &&
            typeof (entity.state as { placeId?: unknown })?.placeId === "string"
              ? [(entity.state as { placeId: string }).placeId]
              : [],
          ),
        );
        const rooms = now.rooms.filter((room) => placeIds.has(room.id));
        const room = rooms[0] ?? now.rooms[0];
        const tiles = section.preview ?? [];
        const isButtonSection = section.kind === "buttons";
        const samples = list(
          language,
          tiles.map((tile) =>
            tile.active ? words.sampleOn(tile.name) : tile.name,
          ),
        );
        return (
          <Section
            key={section.id}
            id="settings-app-section"
            title={words.roomSection}
            hint={words.drawnFromSamples}
          >
            <Line
              icon={LayoutGrid}
              title={section.title}
              detail={
                rooms.length === 0
                  ? words.inNoRoom
                  : words.inRooms(rooms.length)
              }
            />
            {tiles.length > 0 && (
              <HomeSlice
                background={props.background}
                label={
                  isButtonSection
                    ? words.buttonsPreview(app.name, samples)
                    : words.tilesPreview(app.name, samples)
                }
              >
                <span className="inline-flex items-center gap-0.5 text-[15px] leading-5 font-medium text-white">
                  {room?.name ?? words.livingRoom}
                  <ChevronRight
                    aria-hidden="true"
                    className="size-4 text-white/65"
                  />
                </span>
                <div
                  className={
                    isButtonSection
                      ? "flex flex-wrap gap-2"
                      : "tile-grid auto-rows-(--cell)"
                  }
                >
                  {samplesOf(tiles, isButtonSection)}
                </div>
              </HomeSlice>
            )}
          </Section>
        );
      })}
      {devicePages.length > 0 && (
        <Section id="settings-app-device-pages" title={words.devicePages}>
          {devicePages.map((page) => {
            if (page.devices === "own") {
              return (
                <Line
                  key={page.id}
                  icon={FileText}
                  title={page.title}
                  detail={words.inOwnDetail(own.length)}
                />
              );
            }
            const kinds = new Set<string>(page.kinds);
            const devices = now.devices.filter((device) =>
              device.capabilities.some((each) => kinds.has(each.kind)),
            );
            const nouns = list(
              language,
              page.kinds.map(
                (kind) =>
                  words.kinds[kind][devices.length === 1 ? "one" : "other"],
              ),
            );
            return (
              <Line
                key={page.id}
                icon={FileText}
                title={page.title}
                detail={
                  devices.length === 0
                    ? words.inKindsDetail(nouns)
                    : words.inYourDetail(devices.length, nouns)
                }
              />
            );
          })}
        </Section>
      )}
      <PiecesSection app={app} manifest={manifest} now={now} />
      <SharesSection app={app} manifest={manifest} now={now} />
    </div>
  );
}

// The kinds of devices among some, in the order the sidebar lists them.
function capabilityKinds(devices: readonly DeviceInfo[]): CapabilityKind[] {
  const kinds = new Set(
    devices.flatMap((device) => device.capabilities.map((each) => each.kind)),
  );
  return kindOrder.filter((kind) => kinds.has(kind));
}

// A sentence with its sample values in place of its {field} tokens.
function sampleParts(
  sentence: string,
  preview: Record<string, string> | undefined,
): Part[] {
  const parts: Part[] = [];
  let at = 0;
  for (const match of sentence.matchAll(/\{(\w+)\}/g)) {
    if (match.index > at) parts.push(sentence.slice(at, match.index));
    const field = match[1]!;
    parts.push({ field, text: preview?.[field] ?? field, missing: false });
    at = match.index + match[0].length;
  }
  if (at < sentence.length) parts.push(sentence.slice(at));
  return parts;
}

// What a piece says: its sentence, or each of its presets', or its title.
function sentencesOf(words: PieceWords | null, title: string) {
  if (words?.sentence) return [words.sentence];
  const presets = (words?.presets ?? []).flatMap((preset) =>
    preset.sentence ? [preset.sentence] : [],
  );
  return presets.length > 0 ? presets : [title];
}

function PiecesSection(props: {
  app: AppInfo;
  manifest: ManifestInfo;
  now: HomeNow;
}) {
  const { app, manifest, now } = props;
  const words = useWords(appsWords).words.adds;
  const actionTitle = (id: string) =>
    manifest.actions.find((action) => action.id === id)?.title ?? id;
  const pieces = (["triggers", "conditions", "steps"] as const).flatMap(
    (kind) =>
      manifest.provides[kind].map((piece) => ({
        kind,
        id: piece.id,
        words: piece.words,
        title: "title" in piece ? piece.title : actionTitle(piece.id),
      })),
  );
  if (pieces.length === 0) return null;
  return (
    <Section
      id="settings-app-pieces"
      title={words.workflowPieces}
      hint={words.withSampleValues}
    >
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {pieces.map((piece) => {
          const used = now.workflows.filter((workflow) =>
            workflow.graph.nodes.some(
              (node) =>
                node.app === app.id &&
                node.piece === piece.id &&
                `${node.kind}s` === piece.kind,
            ),
          ).length;
          return (
            <li key={`${piece.kind}:${piece.id}`}>
              <Line
                icon={Workflow}
                title={sentencesOf(piece.words, piece.title).map(
                  (sentence, index) => (
                    <span key={index} className="block">
                      <Sentence
                        parts={sampleParts(sentence, piece.words?.preview)}
                        className="text-sm leading-tight"
                      />
                    </span>
                  ),
                )}
                detail={`${words.pieceKinds[piece.kind]} · ${words.usedBy(used)}`}
              />
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function SharesSection(props: {
  app: AppInfo;
  manifest: ManifestInfo;
  now: HomeNow;
}) {
  const { app, manifest, now } = props;
  const { language, words: all } = useWords(appsWords);
  const words = all.adds;
  const shared = manifest.provides.entities.filter((type) => type.standard);
  if (shared.length === 0) return null;
  return (
    <Section
      id="settings-app-shares"
      title={words.shares}
      hint={words.sharesHint}
    >
      {shared.map((type) => {
        const readers = now.apps.filter(
          (other) =>
            other.id !== app.id &&
            other.permissions.includes(entityReadPermission(type.id)),
        );
        return (
          <Line
            key={type.id}
            icon={Share2}
            title={type.title}
            detail={
              readers.length === 0
                ? words.readByNone
                : words.readBy(
                    list(
                      language,
                      readers.map((reader) => reader.name),
                    ),
                  )
            }
          />
        );
      })}
    </Section>
  );
}
