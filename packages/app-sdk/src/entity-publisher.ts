import type { AppContext } from "./context.js";
import type { EntityPublication } from "./entities.js";

// An app's own entities, each sent to the core only when it changed since
// this process last published it. What went out lives in memory, never in
// the app's database: each write there waits for the disk, and on a slow
// one a tile that wrote around each publication went out seconds after its
// lights changed. Which entities are in the home the core keeps, and
// ctx.entities.own lists them, after a restart too, so an app needs no table
// of its own to take them out by.

type Entities = Pick<AppContext, "entities">;

export interface EntityPublisher {
  /**
   * Publishes it unless what this process last published under its key is
   * the same. `again` sends it whatever went out before: a start publishes
   * each entity again, since after an update the core keeps only those
   * published once more. Answers whether it went out.
   */
  publish(
    ctx: Entities,
    entity: EntityPublication,
    options?: { again?: boolean },
  ): Promise<boolean>;
  /** Takes it out of the home and forgets it. */
  remove(ctx: Entities, key: string): Promise<void>;
  /**
   * The state this process last published under the key, or undefined
   * where none went out: never, since forget, or one the core refused.
   */
  last<State = unknown>(key: string): State | undefined;
  /** Forgets every publication, so each next one goes out. */
  forget(): void;
}

export function createEntityPublisher(): EntityPublisher {
  const sent = new Map<string, { entity: EntityPublication; seen: string }>();
  // Compared as JSON, as the core compares them: one the app builds in
  // another order goes out once more, which changes nothing.
  const seenOf = ({ type, name, state }: EntityPublication) =>
    JSON.stringify({ type, name, state });
  return {
    async publish(ctx, entity, options) {
      const seen = seenOf(entity);
      if (!options?.again && sent.get(entity.key)?.seen === seen) {
        return false;
      }
      // One that fails may or may not have reached the core, so it goes
      // again with its next publication.
      sent.delete(entity.key);
      await ctx.entities.publish(entity);
      sent.set(entity.key, { entity, seen });
      return true;
    },
    async remove(ctx, key) {
      sent.delete(key);
      await ctx.entities.remove(key);
    },
    last<State>(key: string) {
      return sent.get(key)?.entity.state as State | undefined;
    },
    forget() {
      sent.clear();
    },
  };
}
