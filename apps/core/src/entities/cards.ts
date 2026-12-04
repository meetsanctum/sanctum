import {
  moodType,
  picked,
  pickWidgetContent,
  roomSectionTile,
  type EntityInfo,
  type Language,
  type WidgetContent,
} from "@meetsanctum/app-sdk";

// Widgets' cards and room sections' tiles, which the core keeps with their
// words in every language their app gives them in: each client and app's
// page reads one in its own language, picked as it leaves the core. Only an
// entity whose type is one of its app's widgets holds a card, and only one
// whose type a room section of its app shows a tile. A mood's name also
// appears in Automations, whether or not the app shows its moods as tiles.

/** What an app's entities of a type are shown as, if they carry words. */
export type ShownAs = (app: string, type: string) => "card" | "tile" | null;

/** An entity as a reader in a language sees it. */
export function entityIn(
  entity: EntityInfo,
  language: Language,
  shown: ReturnType<ShownAs>,
): EntityInfo {
  const isMood = entity.type === moodType.id;
  if (!shown && !isMood) return entity;
  // Each was checked as the app published it; anything else stays as kept.
  if (shown === "card") {
    const state = entity.state as WidgetContent | null;
    if (!Array.isArray(state?.blocks)) return entity;
    return { ...entity, state: pickWidgetContent(state, language) };
  }
  const state = entity.state as { name?: unknown } | null;
  if (typeof state?.name === "string") return entity;
  const name = roomSectionTile.shape.name.safeParse(state?.name);
  if (!name.success) return entity;
  const localized = picked(name.data, language);
  return {
    ...entity,
    name: isMood ? localized : entity.name,
    state: { ...state, name: localized },
  };
}
