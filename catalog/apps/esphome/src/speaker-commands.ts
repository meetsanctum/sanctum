import { ActionError, type DriverCommand } from "@meetsanctum/app-sdk";
import { ConnectionError, entityId, type Entity } from "esphome-client";

import type { Session } from "./connection.js";
import { startsConversation } from "./registration.js";
import { describeSession } from "./session-details.js";
import { muteCommand } from "./speaker.js";
import { mediaCommandOf } from "./states.js";

// How long an announcement that listens again may take to play, before
// the driver stops waiting to hear it finished.
const announcingMs = 5 * 60_000;

export async function sendSpeakerCommand(
  session: Session,
  entity: Entity,
  command: DriverCommand,
  reports: {
    announced(session: Session, playerKey: number, url: string): void;
    announcementFetched(session: Session, url: string): void;
  },
  log: (message: string) => void = () => {},
) {
  if (command.kind === "media" && entity.type === "media_player") {
    const sent = mediaCommandOf(command.command);
    if (!sent) {
      throw new ActionError(
        "not_found",
        `${command.capability} takes no such command`,
      );
    }
    session.client.command(entityId("media_player", entity.objectId), sent);
  } else if (command.kind === "audio" && "announce" in command.command) {
    const { announcementPlayer } = describeSession(session);
    if (!announcementPlayer) {
      throw new ActionError("not_found", `${command.key} doesn't announce`);
    }
    const { url, listensAgain } = command.command.announce;
    reports.announced(session, announcementPlayer.key, url);
    const play = () =>
      session.client.command(
        entityId("media_player", announcementPlayer.objectId),
        { mediaUrl: url, announcement: true },
      );
    if (listensAgain && startsConversation(session.info)) {
      // Its voice assistant plays it, then listens without its wake word.
      // While it's still playing another such announcement, this one plays
      // as any announcement does.
      void session.client.voiceAssistant
        .announce(
          { mediaId: url, startConversation: true },
          { timeoutMs: announcingMs },
        )
        .catch((error: unknown) => {
          if (
            error instanceof ConnectionError &&
            error.code === "ANNOUNCE_IN_FLIGHT"
          ) {
            play();
          } else {
            log(`an announcement that listens again ended (${String(error)})`);
          }
        });
    } else {
      play();
    }
  } else if (
    command.kind === "audio" &&
    "announcementFetched" in command.command
  ) {
    reports.announcementFetched(
      session,
      command.command.announcementFetched.url,
    );
  } else if (
    command.kind === "audio" &&
    "muted" in command.command &&
    entity.type === "switch"
  ) {
    await muteCommand(session, entity, command.command.muted);
  } else {
    return false;
  }
  return true;
}
