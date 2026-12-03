import { mediaCommand } from "@meetsanctum/app-sdk";
import { z } from "zod";

// Agents can play or pause and change volume or mute. Power, skipping,
// stopping and seeking stay with people.
const agentMediaKeys = new Set(["activity", "volume", "volumeStep", "muted"]);
export const agentMediaCommand = z.union(
  mediaCommand.options.filter((option) =>
    Object.keys(option.shape).every((key) => agentMediaKeys.has(key)),
  ),
);
