import type { Language } from "@meetsanctum/app-sdk";
import { icons, useLanguage } from "@meetsanctum/ui-sdk";

import { useAppsUpdating, type AppsUpdating } from "./apps-updating";
import { appsUpdatingWords } from "./apps-updating-words";
import { statusRow, StatusTileButton, type StatusTile } from "./status-tile";

export function appsStatusTile(
  language: Language,
  updating: AppsUpdating,
  open: () => void,
): StatusTile {
  const words = appsUpdatingWords[language];
  return {
    key: "apps-updating",
    title: words.progressLabel,
    value: words.updatingCount(updating.at, updating.total),
    label: words.appsStatusLabel(updating.at, updating.total),
    icon: icons.LayoutGrid,
    colour: "var(--graphite-text)",
    open,
  };
}

export function HomeAppsStatus({ open }: { open: () => void }) {
  const language = useLanguage();
  const updating = useAppsUpdating();
  if (!updating) return null;
  return (
    <section
      aria-label={appsUpdatingWords[language].homeStatusLabel}
      className={statusRow}
      lang={language}
    >
      <StatusTileButton tile={appsStatusTile(language, updating, open)} />
    </section>
  );
}
