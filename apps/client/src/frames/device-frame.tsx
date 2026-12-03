import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { Button, useWords } from "@meetsanctum/ui-sdk";
import { cn } from "cn";
import { CircleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { NoticeCard } from "../app-state";
import type { HostedApp } from "../apps";
import { devicePageWords } from "../device-page-words";
import { KnotLoader } from "../knot-loader";
import { PageDoesntMatch } from "../page-mismatch";
import { useFrame, type FrameHousehold } from "./use-frame";

// An app's page for a device, in the device's detail, in a frame of its own
// (use-frame.ts). It lies over the detail in Evening, transparent, as tall
// as the page says it is, so the detail scrolls it with everything else; a
// swipe that starts in it stays in it. The page gets the device as its app
// may see it, again as it changes, and an Escape it doesn't use closes the
// detail, as one pressed anywhere else in it does.

export function DeviceFrame(props: {
  app: HostedApp;
  page: string;
  title: string;
  device: DeviceInfo;
  /** How the household reads things: its unit, its zone and its hours. */
  household: FrameHousehold | undefined;
  isAway: boolean;
  onEscape: () => void;
}) {
  const { app, household } = props;
  const { name } = app.info;
  const [height, setHeight] = useState<number>();
  const { language, words: allWords } = useWords(devicePageWords);
  const words = allWords.frame;
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });

  const shown = useFrame({
    app,
    mode: "evening",
    household,
    isAway: props.isAway,
    setup: () => ({
      page: latest.current.page,
      params: {},
      device: latest.current.device,
    }),
    on(event) {
      if (event.type === "size") setHeight(event.height);
      else if (event.type === "key") latest.current.onEscape();
    },
  });
  const { phase, failed } = shown;

  useEffect(() => {
    shown.send({ type: "device", device: props.device });
    // Only a change of the device itself is news to the page.
  }, [props.device]);

  if (shown.mismatch) {
    return (
      <PageDoesntMatch app={app.info} mismatch={shown.mismatch} isDevicePage />
    );
  }
  return (
    <>
      {failed ? (
        <div lang={language} className="contents">
          <NoticeCard
            Icon={CircleAlert}
            isWrong
            title={
              phase === "stopped"
                ? words.stopped(name, props.title)
                : words.didntOpen(name, props.title)
            }
            line={words.keepsWorking(name)}
            action={
              <Button variant="outline" onClick={shown.tryAgain}>
                {words.tryAgain}
              </Button>
            }
          />
        </div>
      ) : (
        shown.showsLoader && (
          <div
            role="status"
            lang={language}
            className="flex items-center gap-3"
          >
            <KnotLoader className="size-7 shrink-0 text-(--secondary)" />
            <p className="m-0 text-muted-foreground">
              {words.opening(props.title)}
            </p>
          </div>
        )
      )}
      <iframe
        key={shown.frameKey}
        {...shown.frameProps}
        title={words.title(name, props.title)}
        style={{ height: phase === "ready" ? height : 0 }}
        // 4 px past the column on every side, which the page keeps clear
        // (kit.css), so rings outside a control's edge show whole.
        className={cn(
          "-mx-[4px] w-[calc(100%+8px)] max-w-none border-0 bg-transparent",
          phase === "ready" && "-my-[4px]",
          (failed || phase !== "ready") && "invisible",
        )}
      />
    </>
  );
}
