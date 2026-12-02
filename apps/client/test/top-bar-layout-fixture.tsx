import { PageBar, PageBarSlot, PageBarTitleHidden } from "@meetsanctum/ui-sdk";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import type { AppView } from "../src/app-views";
import { TopBar } from "../src/top-bar";
import "../src/styles.css";

function AppPage() {
  const sidebarTrigger = useRef<HTMLButtonElement>(null);
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [view, setView] = useState<AppView>("app");
  return (
    <>
      <TopBar
        sidebarTrigger={sidebarTrigger}
        sidebarShown={false}
        sidebarDocked={false}
        onSidebar={() => {}}
        onRename={async () => {}}
        pageSlot={setSlot}
        appViews={{
          name: "An app with a name too long for a phone",
          view,
          onView: setView,
          back: { to: "Apps", onBack: () => {} },
        }}
      />
      <PageBarSlot.Provider value={slot}>
        <PageBarTitleHidden.Provider value={true}>
          <PageBar
            title="App page"
            actions={[
              {
                id: "edit",
                label: "Edit",
                onPress: () => (document.body.dataset.edited = "true"),
              },
            ]}
          />
        </PageBarTitleHidden.Provider>
      </PageBarSlot.Provider>
    </>
  );
}

function reachable(button: HTMLButtonElement) {
  const { left, right, top, width, height } = button.getBoundingClientRect();
  return (
    width > 0 &&
    height > 0 &&
    left >= 0 &&
    right <= window.innerWidth &&
    button.contains(
      document.elementFromPoint(left + width / 2, top + height / 2),
    )
  );
}

const root = createRoot(document.getElementById("root")!);
flushSync(() => root.render(<AppPage />));

const [app, settings] =
  document.querySelectorAll<HTMLButtonElement>('[role="radio"]');
const edit = [
  ...document.querySelectorAll<HTMLButtonElement>(".top-bar button"),
].find((button) => button.textContent === "Edit")!;
const name = app!.querySelector("span")!;
const settingsLabel = settings!.querySelector("span")!;

flushSync(() => settings!.click());
const selectedSettings = settings!.getAttribute("aria-checked") === "true";
flushSync(() => app!.click());
edit.click();

document.querySelector("pre")!.textContent = JSON.stringify({
  viewport: window.innerWidth,
  appNameTruncates:
    name.scrollWidth > name.clientWidth &&
    name.clientWidth > 0 &&
    getComputedStyle(name).textOverflow === "ellipsis",
  settingsLabelFits:
    settingsLabel.clientWidth > 0 &&
    settingsLabel.scrollWidth <= settingsLabel.clientWidth,
  switchReachable: reachable(app!) && reachable(settings!),
  editReachable: reachable(edit),
  bothViewsSelectable:
    selectedSettings && app!.getAttribute("aria-checked") === "true",
  editPressed: document.body.dataset.edited === "true",
});
