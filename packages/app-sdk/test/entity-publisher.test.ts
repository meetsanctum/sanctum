import { describe, expect, it, vi } from "vitest";

import {
  createEntityPublisher,
  type AppContext,
  type EntityPublication,
} from "../src/index.js";

// An app's own entities go to the core only when they changed since this
// process last published them, and one the core refused goes again.

function fakeEntities() {
  const published: EntityPublication[] = [];
  const removed: string[] = [];
  const ctx = {
    entities: {
      publish: vi.fn(async (entity: EntityPublication) => {
        published.push(entity);
      }),
      remove: vi.fn(async (key: string) => {
        removed.push(key);
      }),
      list: vi.fn(),
      own: vi.fn(),
    },
  } satisfies Pick<AppContext, "entities">;
  return { ctx, published, removed };
}

const lamp = (on: boolean): EntityPublication => ({
  type: "example.lamp",
  key: "lamp",
  name: "Lamp",
  state: { on },
});

describe("an entity publisher", () => {
  it("publishes an entity only when it changed", async () => {
    const out = createEntityPublisher();
    const { ctx, published } = fakeEntities();

    expect(await out.publish(ctx, lamp(true))).toBe(true);
    expect(await out.publish(ctx, lamp(true))).toBe(false);
    expect(await out.publish(ctx, lamp(false))).toBe(true);
    expect(await out.publish(ctx, { ...lamp(false), name: "Desk" })).toBe(true);

    expect(published).toHaveLength(3);
    expect(out.last("lamp")).toEqual({ on: false });
  });

  it("publishes again when asked, as a start does", async () => {
    const out = createEntityPublisher();
    const { ctx, published } = fakeEntities();
    await out.publish(ctx, lamp(true));

    expect(await out.publish(ctx, lamp(true), { again: true })).toBe(true);
    out.forget();
    expect(out.last("lamp")).toBeUndefined();
    expect(await out.publish(ctx, lamp(true))).toBe(true);

    expect(published).toHaveLength(3);
  });

  it("publishes one the core refused again", async () => {
    const out = createEntityPublisher();
    const { ctx, published } = fakeEntities();
    await out.publish(ctx, lamp(true));
    ctx.entities.publish.mockRejectedValueOnce(new Error("refused"));

    await expect(out.publish(ctx, lamp(false))).rejects.toThrow("refused");
    expect(out.last("lamp")).toBeUndefined();
    expect(await out.publish(ctx, lamp(false))).toBe(true);

    expect(published).toEqual([lamp(true), lamp(false)]);
  });

  it("forgets one it takes out, so it goes out again", async () => {
    const out = createEntityPublisher();
    const { ctx, published, removed } = fakeEntities();
    await out.publish(ctx, lamp(true));

    await out.remove(ctx, "lamp");
    expect(await out.publish(ctx, lamp(true))).toBe(true);

    expect(removed).toEqual(["lamp"]);
    expect(published).toHaveLength(2);
  });
});
