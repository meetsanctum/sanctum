import type { Language } from "@meetsanctum/app-sdk";
import { icons, useLanguage } from "@meetsanctum/ui-sdk";

import { appStateWords } from "./app-state-words";
import { useAppsUpdating, type AppsUpdating } from "./apps-updating";
import { statusRow, StatusTileButton, type StatusTile } from "./status-tile";

export function appsStatusTile(
  language: Language,
  updating: AppsUpdating,
  open: () => void,
): StatusTile {
  const words = appStateWords[language];
  return {
    key: "apps-updating",
    title: words.apps,
    value: words.updatingCount(updating.at, updating.total),
    label: words.appsUpdating(updating.at, updating.total),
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
      aria-label={appStateWords[language].homeStatus}
      className={statusRow}
      lang={language}
    >
      <StatusTileButton tile={appsStatusTile(language, updating, open)} />
    </section>
  );
}
