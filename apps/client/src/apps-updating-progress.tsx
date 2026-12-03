import { useWords } from "@meetsanctum/ui-sdk";

import { AppIcon, plainIcon } from "./app-icon";
import { appStateWords } from "./app-state-words";
import { AppStatusMark, appStatus } from "./app-status";
import { useAppsUpdating } from "./apps-updating";
import { Row } from "./components";
import { Progress } from "./components/ui/progress";

// System's Updates while apps update together, as after the system's own
// update: how far they've got, and each app in the order it takes its turn,
// with its state as Apps' list says it. Home's Apps tile opens it.

export function AppsUpdatingProgress() {
  const { language, words } = useWords(appStateWords);
  const updating = useAppsUpdating();
  if (!updating) return null;
  const { apps, at, total } = updating;
  const done = at - 1;
  return (
    <div role="status" lang={language} className="flex flex-col gap-3">
      <div className="flex flex-col gap-px">
        <p className="m-0 text-sm font-medium">{words.finishingTitle}</p>
        <p className="m-0 text-[13px] font-medium text-muted-foreground">
          {words.finishingLine}
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Progress
          value={(done / total) * 100}
          aria-label={words.apps}
          aria-valuetext={words.updatingCount(at, total)}
        />
        <p
          aria-hidden="true"
          className="m-0 text-[13px] font-medium text-muted-foreground tabular-nums"
        >
          {words.updatingCount(at, total)}
        </p>
      </div>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {apps.map((app) => {
          const status = appStatus(language, app);
          return (
            <li key={app.id} className="flex items-center gap-3">
              <AppIcon
                appId={app.id}
                icon={app.icon ?? plainIcon}
                className="size-8 [&_svg]:size-4.5"
              />
              <Row
                title={app.name}
                detail={
                  <span className="flex items-center gap-1.5">
                    <AppStatusMark tone={status.tone} />
                    {status.reason && status.tone !== "running"
                      ? `${status.word} · ${status.reason}`
                      : status.word}
                  </span>
                }
                wrapDetail
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}
