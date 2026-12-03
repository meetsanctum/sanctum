import {
  pickWidgetContent,
  type EntityInfo,
  type Language,
  type WidgetContent,
} from "@meetsanctum/app-sdk";

// Widgets' cards, which the core keeps with their words in every language
// their app gives them in: each client and app's page reads a card in its
// own language, picked as it leaves the core. Only an entity whose type is
// one of its app's widgets holds a card; any other leaves as it is kept.

/** Whether an app's entities of a type are one of its widgets' cards. */
export type IsCard = (app: string, type: string) => boolean;

/** An entity as a reader in a language sees it. */
export function entityIn(
  entity: EntityInfo,
  language: Language,
  isCard: IsCard,
): EntityInfo {
  if (!isCard(entity.app, entity.type)) return entity;
  // A card was checked as the app showed it; anything else stays as kept.
  const state = entity.state as WidgetContent | null;
  if (!Array.isArray(state?.blocks)) return entity;
  return { ...entity, state: pickWidgetContent(state, language) };
}
