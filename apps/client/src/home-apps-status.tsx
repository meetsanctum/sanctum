import { icons } from "@meetsanctum/ui-sdk";

import { useAppsUpdating, type AppsUpdating } from "./apps-updating";
import {
  appsStatusLabel,
  homeStatusLabel,
  progressLabel,
  updatingCount,
} from "./apps-updating-words";
import { statusRow, StatusTileButton, type StatusTile } from "./status-tile";

export function appsStatusTile(
  updating: AppsUpdating,
  open: () => void,
): StatusTile {
  return {
    key: "apps-updating",
    title: progressLabel,
    value: updatingCount(updating.at, updating.total),
    label: appsStatusLabel(updating.at, updating.total),
    icon: icons.LayoutGrid,
    colour: "var(--graphite-text)",
    open,
  };
}

export function HomeAppsStatus({ open }: { open: () => void }) {
  const updating = useAppsUpdating();
  if (!updating) return null;
  return (
    <section aria-label={homeStatusLabel} className={statusRow}>
      <StatusTileButton tile={appsStatusTile(updating, open)} />
    </section>
  );
}
