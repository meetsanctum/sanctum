export const en = {
  statusNames: {
    progress: "In progress",
    planning: "In planning",
    backlog: "Backlog",
    done: "Done",
  },
  empty: {
    progress: (product: string | null) =>
      product
        ? `Nothing in progress for ${product} right now.`
        : "Nothing in progress right now.",
    planning: (product: string | null) =>
      product
        ? `Nothing in planning for ${product} right now.`
        : "Nothing in planning right now.",
    backlog: (product: string | null) =>
      product
        ? `Nothing in the backlog for ${product}.`
        : "The backlog is empty.",
  },
};
