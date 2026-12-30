/** What the owner of one of a box's connections does with what happens on it. */
export type Link = {
  connected: (address?: string) => void;
  data: (bytes: Uint8Array) => void;
  closed: (error?: string) => void;
};

/** The box's connections, by the ids the box program gave them. */
export const links = new Map<number, Link>();
