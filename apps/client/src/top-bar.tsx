import type { DashboardInfo } from "@meetsanctum/app-sdk";
import { cn } from "cn";
import { Button, Input, Problem, SegmentedControl } from "@meetsanctum/ui-sdk";
import {
  EllipsisVertical,
  LayoutDashboard,
  Pencil,
  Settings,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu";
import type { AppView } from "./app-views";
import { BackButton } from "./components";
import { SidebarToggle } from "./sidebar";
import { problemReason } from "./device-parts";

// The top bar, at the top of the page: the sidebar's toggle, then on a
// dashboard its name and at the right end its ⋮ menu, or while Home is
// edited Edit Home and Done, and elsewhere the place where an app's page
// puts its title and its own buttons (PageBar in @meetsanctum/ui-sdk). On an
// app's main page and its settings, the switch between the two stands in
// the title's place, the same on every app, with the way out of them: Back
// before it to a page of Settings, or Done at the right end. The sidebar
// leads everywhere else, Apps included. Its icon buttons, only for what
// acts on the window, are ghosts in Button's bar size, 36 px with the pins'
// 9 px corners, and its title is 20 / 28 Regular. In the desktop app on
// macOS it moves the window.
export function TopBar(props: {
  sidebarTrigger: RefObject<HTMLButtonElement | null>;
  /** The sidebar is docked, or floats over the page. */
  sidebarShown: boolean;
  /** It is docked: the toggle hides it. */
  sidebarDocked: boolean;
  onSidebar: () => void;
  /** The dashboard on show, if one is. */
  dashboard?: DashboardInfo;
  /** The connection veil covers the screen. */
  isVeiled?: boolean;
  onRename: (id: string, name: string) => Promise<unknown>;
  /** Opens Edit Home, dimmed while the home has no devices; in Home's menu only. */
  onEditHome?: { disabled: boolean; open: () => void };
  /** Home is being edited, until Done. */
  editingHome?: { onDone: () => void };
  /** Where the page on show puts its title and buttons, off a dashboard. */
  pageSlot?: (element: HTMLDivElement | null) => void;
  /** Opens settings from an app page with its own title. */
  appSettings?: { name: string; open: () => void };
  /** The app whose main page or settings are on show, and which. */
  appViews?: {
    name: string;
    view: AppView;
    onView: (view: AppView) => void;
    /** Back to the page of Settings under them, named for it. */
    back?: { to: string; onBack: () => void };
    /** Done, back to the page under them that isn't Settings'. */
    onDone?: () => void;
  };
}) {
  const { appViews } = props;
  return (
    <header className="top-bar">
      <SidebarToggle
        ref={props.sidebarTrigger}
        label={props.sidebarDocked ? "Hide the sidebar" : "Show the sidebar"}
        aria-expanded={props.sidebarShown}
        onClick={props.onSidebar}
      />
      {props.dashboard && props.editingHome && (
        <>
          <p className="m-0 min-w-0 truncate ps-2 text-xl leading-7 font-normal text-white">
            Edit {props.dashboard.name}
          </p>
          <Button
            variant="outline"
            onClick={props.editingHome.onDone}
            className="ms-auto"
          >
            Done
          </Button>
        </>
      )}
      {props.dashboard && !props.editingHome && (
        <>
          <p className="m-0 min-w-0 truncate ps-2 text-xl leading-7 font-normal text-white">
            {props.dashboard.name}
          </p>
          {/* Its menu and dialog float over the page: they close under the
              veil, and when the dashboard they act on is gone. */}
          {!props.isVeiled && (
            <DashboardMenu
              key={props.dashboard.id}
              dashboard={props.dashboard}
              onRename={props.onRename}
              onEditHome={props.onEditHome}
            />
          )}
        </>
      )}
      {!props.dashboard && appViews && (
        <>
          {appViews.back && (
            <BackButton to={appViews.back.to} onBack={appViews.back.onBack} />
          )}
          <SegmentedControl
            label={appViews.name}
            options={[
              { value: "app", label: appViews.name },
              { value: "settings", label: "Settings" },
            ]}
            value={appViews.view}
            onValueChange={appViews.onView}
            truncates
            // 16 px after the toggle, as a title starts; Back keeps its own.
            className={appViews.back ? undefined : "ms-2"}
          />
        </>
      )}
      {!props.dashboard && (
        <div
          ref={props.pageSlot}
          // Beside the switch, the page's buttons keep their size, and the
          // switch's names end in an ellipsis first.
          className={cn("flex flex-1 items-center", !appViews && "min-w-0")}
        />
      )}
      {!props.dashboard && appViews?.onDone && (
        <Button variant="outline" onClick={appViews.onDone} className="ms-2">
          Done
        </Button>
      )}
      {!props.dashboard && props.appSettings && (
        <Button
          variant="ghost"
          size="bar"
          aria-label={`${props.appSettings.name} settings`}
          onClick={props.appSettings.open}
          className="ms-2 -me-2.25"
        >
          <Settings aria-hidden="true" />
        </Button>
      )}
    </header>
  );
}

// The ⋮ menu at the right end of the top bar, on a dashboard: Edit Home on
// Home's, Rename on the others. Home keeps its name. Every client offers it,
// shared tablets included: the dashboards are the household's.
function DashboardMenu(props: {
  dashboard: DashboardInfo;
  onRename: (id: string, name: string) => Promise<unknown>;
  onEditHome?: { disabled: boolean; open: () => void };
}) {
  const isHome = props.dashboard.kind === "home";
  const [renaming, setRenaming] = useState<DashboardInfo>();
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={trigger}
            variant="ghost"
            size="bar"
            aria-label={`${props.dashboard.name}: more`}
            // Its icon, not its square, ends at the page's 24 px edge.
            className="ms-auto -me-2.25"
          >
            <EllipsisVertical aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={8} className="w-44">
          {isHome ? (
            props.onEditHome && (
              <DropdownMenuItem
                disabled={props.onEditHome.disabled}
                onSelect={props.onEditHome.open}
              >
                <LayoutDashboard />
                <span className="truncate">Edit {props.dashboard.name}</span>
              </DropdownMenuItem>
            )
          ) : (
            <DropdownMenuItem onSelect={() => setRenaming(props.dashboard)}>
              <Pencil />
              Rename
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {!isHome && (
        <RenameDashboard
          dashboard={renaming}
          onRename={props.onRename}
          onClose={() => setRenaming(undefined)}
          trigger={trigger}
        />
      )}
    </>
  );
}

// Its name, written through the core, which tells every client.
function RenameDashboard(props: {
  dashboard?: DashboardInfo;
  onRename: (id: string, name: string) => Promise<unknown>;
  onClose: () => void;
  // Where focus returns: the menu that opened it has closed by then.
  trigger: RefObject<HTMLButtonElement | null>;
}) {
  // What the dialog showed stays while it closes.
  const last = useRef<DashboardInfo>(undefined);
  if (props.dashboard) last.current = props.dashboard;
  const dashboard = last.current;
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string>();
  const [working, setWorking] = useState(false);
  // Opening or closing it outdates a rename still out.
  const attempt = useRef(0);

  useEffect(() => {
    attempt.current += 1;
    setName(props.dashboard?.name ?? "");
    setProblem(undefined);
    setWorking(false);
  }, [props.dashboard]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!dashboard) return;
    // The same name again changes nothing.
    if (name.trim() === dashboard.name) {
      props.onClose();
      return;
    }
    const current = ++attempt.current;
    setWorking(true);
    setProblem(undefined);
    try {
      await props.onRename(dashboard.id, name.trim());
      if (current === attempt.current) props.onClose();
    } catch (error) {
      if (current !== attempt.current) return;
      setProblem(problemReason(error));
      setWorking(false);
    }
  };

  return (
    <Dialog
      open={!!props.dashboard}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          props.trigger.current?.focus();
        }}
      >
        <form onSubmit={submit} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>Rename this dashboard</DialogTitle>
            <DialogDescription>
              The name shows on every device in the home.
            </DialogDescription>
          </DialogHeader>
          <Input
            aria-label="Name"
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
            required
            autoFocus
          />
          {problem && (
            <Problem title={`${dashboard?.name} wasn't renamed`}>
              {problem}
            </Problem>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={props.onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={working || !name.trim()}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
