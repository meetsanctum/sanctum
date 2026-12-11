import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { followStoredDrawing } from "./drawing";
import { followEffects } from "./effects";
import {
  followLanguage,
  followStoredLanguage,
  ScreenLanguage,
} from "./language";
import { reloadOnFailedImports } from "./module-reload";
// Inter ships with the client, so the page reaches nothing but its home.
import "@fontsource/inter/300.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "./styles.css";

reloadOnFailedImports();
const checksLooks = import.meta.env.DEV || import.meta.env.MODE === "display";
followEffects(window, checksLooks);
followLanguage(window, checksLooks);
void followStoredDrawing();

function render() {
  const root = document.getElementById("root");
  if (!root) {
    throw new Error("Missing #root element");
  }

  createRoot(root).render(
    <StrictMode>
      <ScreenLanguage>
        <App />
      </ScreenLanguage>
    </StrictMode>,
  );
}

if (window.sanctumShell) {
  // Give the saved language a chance to load before rendering, then start
  // with the device's language if the desktop preference is still pending.
  let timeout: number | undefined;
  const deadline = new Promise<void>((resolve) => {
    timeout = window.setTimeout(resolve, 150);
  });
  void Promise.race([followStoredLanguage(), deadline]).then(() => {
    window.clearTimeout(timeout);
    render();
  });
} else {
  render();
}
