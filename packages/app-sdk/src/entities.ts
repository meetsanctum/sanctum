import { z } from "zod";

import type { AssistantOffer } from "./ai-agents.js";
import type { Localized } from "./localized.js";

import type { WidgetDefinition } from "./widgets.js";

// What an app brings to the home, declared in its manifest under `provides`:
// entities of its declared types, which the app publishes and the core keeps
// and serves, and widgets, whose cards it publishes as entities of the
// widget's own type (widgets.ts).
// Other apps read entities by standard type only, through the core, so they
// depend on a type and never on an app.

export interface EntityTypeDefinition<State extends z.ZodType = z.ZodType> {
  /**
   * A standard type's id, such as weather.forecast, or the app's own,
   * namespaced like its actions, such as naturalLight.target.
   */
  readonly id: string;
  readonly title: Localized;
  /** What an entity of this type holds. The core checks every state an app publishes against it. */
  readonly state: State;
  /** Set on the core's standard types only (weather.ts), which apps read with entities.read:<type>. */
  readonly standard?: boolean;
  /** What it offers AI agents as information; left out, they never see it. */
  readonly assistant?: AssistantOffer;
  /**
   * Set on a standard type whose entities run, such as a mood. Each state
   * holds an `input`, and the app that provides the type says which of its
   * actions runs one (that action's `runs`): it takes the entity's `input`
   * and answers `output`, and needs this type's AI switch. A reader runs
   * an entity through that action without naming the app or the action.
   */
  readonly run?: {
    readonly output: z.ZodType;
    /** What running one does and answers, for AI agents. */
    readonly description: string;
  };
}

export function defineEntityType<State extends z.ZodType>(
  type: EntityTypeDefinition<State>,
): EntityTypeDefinition<State> {
  // An entity that runs carries what its app's action takes.
  if (
    type.run &&
    !(type.state instanceof z.ZodObject && "input" in type.state.shape)
  ) {
    throw new Error(`The entity type ${type.id} runs, so its state has input`);
  }
  return type;
}

/** The permission to read the entities of a standard type, such as entities.read:sun. */
export const entityReadPermission = (type: string) => `entities.read:${type}`;

/** What an app publishes for one of its entities, by its own key. */
export type EntityPublication = {
  /** One of the types the app declares under provides. */
  type: string;
  key: string;
  /**
   * In each language the app has it in. Everyone reads it in the home's
   * language, as they do the home's own names, and it follows that language
   * when it changes.
   */
  name: Localized;
  state: unknown;
};

/** An entity as the core keeps it: what clients and apps read. */
export type EntityInfo<State = unknown> = {
  /** The app that brings it. */
  app: string;
  /** The app's own key for it. */
  key: string;
  type: string;
  name: string;
  state: State;
  updatedAt: string;
};

/** Everything an app brings to the home, declared so the core can list it without running the app. */
export interface Provides {
  readonly entities?: readonly EntityTypeDefinition[];
  readonly widgets?: readonly WidgetDefinition[];
}
