import type { AppInfo, AvailableApp, DeviceOffer } from "@meetsanctum/app-sdk";
import { useWords } from "@meetsanctum/ui-sdk";
import { useEffect, useState } from "react";

import { AddAppSheet } from "./add-app-sheet";
import { addDevicesWords } from "./add-devices-words";
import { coreJson } from "./core-fetch";
import { problemReason } from "./device-parts";

// An app the home could add that finds its devices on the home's network is
// offered in Add devices once some of them announce themselves: its card
// says how many were found, and pressing it opens the app's add sheet, read
// then, since it needs the local network and so asks rather than adding
// itself. Added, it finds them, and they're added from Devices found.

export function OfferedAppSheet(props: {
  offer: DeviceOffer;
  apps: readonly AppInfo[];
  onAdded: () => void;
  onClose: () => void;
  restoreFocus: () => void;
  /** Its sheet couldn't be read. */
  onProblem: (problem: { title: string; reason: string }) => void;
}) {
  const { offer, onClose, onProblem } = props;
  const { language, words } = useWords(addDevicesWords);
  const appId = offer.app;
  const [app, setApp] = useState<AvailableApp>();

  useEffect(() => {
    let isCurrent = true;
    void coreJson<AvailableApp[]>("/api/apps/available")
      .then((list) => {
        if (!isCurrent) return;
        const found = list.find((each) => each.id === appId);
        // Added meanwhile, as on another device: nothing is left to add.
        if (found) setApp(found);
        else onClose();
      })
      .catch((error: unknown) => {
        if (!isCurrent) return;
        onProblem({
          title: words.offer.detailsDidntLoad(offer.name),
          reason: problemReason(language, error),
        });
        onClose();
      });
    return () => {
      isCurrent = false;
    };
  }, [appId, offer.name, onClose, onProblem, language, words]);

  return (
    <AddAppSheet
      app={app}
      apps={props.apps}
      lead={words.offer.lead(offer.name, offer.found)}
      onAdded={props.onAdded}
      onClose={onClose}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        props.restoreFocus();
      }}
    />
  );
}
