import {
  Button,
  Card,
  PageBar,
  defineAppUi,
  useWords,
  type PageProps,
} from "@meetsanctum/ui-sdk";

import { naturalLightWords } from "../words";
import { CurveCard } from "./curve-card";
import { LightList } from "./light-list";
import { useNaturalLight } from "./use-natural-light";
import { version } from "../../sanctum-app.json";

// Natural Light's UI, in a frame the core serves: its main page with today's
// curve and the lights, by room, that follow it. Whether it is on and the
// curve are its preferences, which the top bar's Settings segment opens.
// While it is off, the page says so first, with a link there. Lights are
// household things, so it is the same on every device, in the screen's
// language.

const grid =
  "grid auto-rows-(--cell) grid-cols-[repeat(auto-fill,var(--cell))] gap-(--cell-gap)";

function MainPage(props: PageProps) {
  const view = useNaturalLight();
  const { language, words } = useWords(naturalLightWords);
  return (
    <>
      <PageBar title={words.name} titleLang={language} />
      {view.loaded && !view.isOn && (
        <Card className="max-w-md shrink-0">
          <div lang={language} className="flex flex-col gap-1 px-2.5 py-2">
            <p className="m-0 text-sm font-medium">{words.isOff}</p>
            <p className="m-0 text-[13px] leading-[18px] font-medium text-muted-foreground">
              {words.keepTheirLook}
            </p>
            <div>
              <Button
                variant="link"
                size="label"
                onClick={() => props.openSettings()}
              >
                {words.openSettings}
              </Button>
            </div>
          </div>
        </Card>
      )}
      <div className={`shrink-0 ${grid}`}>
        <CurveCard preview={view.preview} />
      </div>
      <LightList view={view} />
    </>
  );
}

export default defineAppUi({
  id: "sanctum.natural-light",
  version,
  pages: { main: MainPage },
});
