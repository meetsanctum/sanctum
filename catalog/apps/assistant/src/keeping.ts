// How long the Assistant keeps conversations, from its settings as read:
// days without use before a thread moves to Archived, and days there before
// it's deleted, or null to keep them. Its page reads it too, so it imports
// nothing.

export type Keeping = {
  archiveAfter: number | null;
  deleteAfter: number | null;
};

/** A setting's period: 30, 60 or 90 days, or never. */
export const periods = ["30", "60", "90", "never"] as const;

const daysOf = (period: unknown) =>
  period === "30" || period === "60" || period === "90"
    ? Number(period)
    : period === "never"
      ? null
      : 30;

export function keepingOf(settings: Record<string, unknown>): Keeping {
  return {
    archiveAfter: daysOf(settings.archiveAfter),
    deleteAfter: daysOf(settings.deleteAfter),
  };
}
