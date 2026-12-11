import { deviceTypeTraits, type DeviceType } from "@meetsanctum/app-sdk";
import {
  Button,
  PowerButton,
  SwipePages,
  useShowFailed,
  useWords,
  type SwipePage,
} from "@meetsanctum/ui-sdk";
import { Power } from "lucide-react";
import { useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { devicePageWords } from "./device-page-words";
import { deviceTypeIcon } from "./device-type-icons";

// The page of what must stay on, as a fridge, a freezer or a router: no
// round to press, since a tap must not turn it off, but its icon, whether it
// is on, and an outlined Turn off… that asks first, saying what turning it
// off does and that it stays off. Turn on, while it is off, asks nothing.
// Pages of the shell's own, such as its History, follow, as a switch's do.

// Both kinds of switch keep the same pages mounted when Show as changes
// whether it must stay on, including Settings and the dialog it opened.
export function SwitchControls(props: {
  name: string;
  type: DeviceType;
  on: boolean;
  /** What it says after On, such as what it draws: "On · Using 85 W". */
  detail?: string;
  /** Offline: shown, with nothing to press. */
  disabled: boolean;
  /** How many commands to it have failed here, so each shows. */
  failures?: number;
  onSwitch: (on: boolean) => void;
  pages: readonly SwipePage[];
  initial?: string;
  onPageChange?: (id: string) => void;
  /** A page to show, as a link on another page asks (SwipePages). */
  show?: { id: string };
}) {
  const { language, words } = useWords(devicePageWords);
  const alwaysOn = deviceTypeTraits(props.type).alwaysOn;
  const { surface } = useShowFailed<HTMLDivElement>(props.failures);
  return (
    <div
      ref={alwaysOn ? undefined : surface}
      className="flex min-h-0 flex-1 flex-col"
    >
      <SwipePages
        label={props.name}
        pages={[
          {
            id: "power",
            label: words.alwaysOn.power,
            labelLang: language,
            icon: Power,
            muted: props.disabled,
            content: alwaysOn ? (
              <AlwaysOnPower {...props} />
            ) : (
              <PowerButton
                name={props.name}
                on={props.on}
                disabled={props.disabled}
                detail={props.detail}
                onToggle={() => props.onSwitch(!props.on)}
              />
            ),
          },
          ...props.pages,
        ]}
        initial={props.initial}
        onPageChange={props.onPageChange}
        show={props.show}
      />
    </div>
  );
}

function AlwaysOnPower(props: {
  name: string;
  type: DeviceType;
  on: boolean;
  detail?: string;
  disabled: boolean;
  failures?: number;
  onSwitch: (on: boolean) => void;
}) {
  const { language, words: all } = useWords(devicePageWords);
  const words = all.alwaysOn;
  const [isAsking, setIsAsking] = useState(false);
  const { surface } = useShowFailed<HTMLDivElement>(props.failures);
  const Icon = deviceTypeIcon(props.type);
  const on = props.on && !props.disabled;
  // What turning it off does, by what it is: what is in a fridge warms, and
  // a router's network goes, which may be the way to reach it again.
  const effect =
    props.type === "fridge" || props.type === "freezer"
      ? words.warms
      : props.type === "router"
        ? words.network
        : null;
  return (
    <div
      ref={surface}
      lang={language}
      className="flex flex-col items-center gap-4 text-white"
    >
      <Icon aria-hidden="true" className="size-11" strokeWidth={1.6} />
      <span className="text-[17px] leading-[22px] font-semibold">
        {props.disabled
          ? all.offline
          : on
            ? props.detail
              ? `${words.on} · ${props.detail}`
              : words.on
            : words.off}
      </span>
      {on || props.disabled ? (
        <Button
          variant="ring"
          disabled={props.disabled}
          aria-haspopup="dialog"
          onClick={() => setIsAsking(true)}
        >
          {words.turnOff}
        </Button>
      ) : (
        <Button variant="ring" onClick={() => props.onSwitch(true)}>
          {words.turnOn}
        </Button>
      )}
      <Dialog open={isAsking} onOpenChange={setIsAsking}>
        <DialogContent lang={language} showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{words.question(props.name)}</DialogTitle>
            <DialogDescription>
              {effect ? `${effect} ${words.staysOff}` : words.staysOff}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              autoFocus
              onClick={() => setIsAsking(false)}
            >
              {words.cancel}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setIsAsking(false);
                props.onSwitch(false);
              }}
            >
              {words.confirm}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
