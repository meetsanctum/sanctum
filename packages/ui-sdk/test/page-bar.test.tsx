// @vitest-environment jsdom
import { Pencil } from "lucide-react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Button } from "../src/components/ui/button";
import {
  PageBar,
  PageBarButton,
  PageBarSink,
  PageBarSlot,
  PageBarTitleHidden,
} from "../src/page-bar";

let container: HTMLDivElement;
let slot: HTMLDivElement;
let root: Root;

// A device as wide as `width`, as matchMedia answers for it.
function screenWidth(width: number) {
  const listeners = new Set<() => void>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(width < 40rem)" && width < 640,
    addEventListener: (_event: string, listener: () => void) =>
      listeners.add(listener),
    removeEventListener: (_event: string, listener: () => void) =>
      listeners.delete(listener),
  }));
  return (nextWidth: number) => {
    width = nextWidth;
    for (const listener of [...listeners]) listener();
  };
}

async function render(inShell: boolean) {
  await act(async () => {
    root.render(
      <PageBarSlot.Provider value={inShell ? slot : null}>
        <PageBar title="New automation">
          <Button variant="outline">Cancel</Button>
          <PageBarButton icon={Pencil} label="Edit" />
          <PageBarButton primary icon={Pencil} label="Save" />
        </PageBar>
      </PageBarSlot.Provider>,
    );
  });
}

const titleIn = (element: HTMLElement) =>
  element.querySelector("h1")?.textContent;
const buttonsIn = (element: HTMLElement) =>
  [...element.querySelectorAll("button")].map((button) => [
    button.textContent,
    button.getAttribute("aria-label"),
  ]);

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  slot = document.createElement("div");
  document.body.append(container, slot);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  slot.remove();
  vi.unstubAllGlobals();
});

describe("in the shell", () => {
  it.each([800, 390])(
    "keeps the title for screen readers alone where the bar says what the page is, %i px wide",
    async (width) => {
      screenWidth(width);
      await act(async () => {
        root.render(
          <PageBarSlot.Provider value={slot}>
            <PageBarTitleHidden.Provider value>
              <PageBar title="Weather Settings">
                <Button variant="outline">Refresh</Button>
              </PageBar>
            </PageBarTitleHidden.Provider>
          </PageBarSlot.Provider>,
        );
      });
      expect(slot.querySelector("h1")?.className).toBe("sr-only");
      expect(titleIn(slot)).toBe("Weather Settings");
      expect(container.querySelector("h1")).toBeNull();
      expect(buttonsIn(slot)).toEqual([["Refresh", null]]);
    },
  );

  it.each([0, 1, 2])(
    "keeps button %i focused when crossing the phone breakpoint",
    async (index) => {
      const resize = screenWidth(640);
      await render(true);
      const button = slot.querySelectorAll("button")[index]!;
      button.focus();

      for (const width of [639, 640]) {
        await act(async () => resize(width));
        expect(titleIn(width < 640 ? container : slot)).toBe("New automation");
        expect(titleIn(width < 640 ? slot : container)).toBeUndefined();
        expect(slot.querySelectorAll("button")[index]).toBe(button);
        expect(document.activeElement).toBe(button);
      }
    },
  );

  it("puts the title and the buttons in the top bar", async () => {
    screenWidth(1280);
    await render(true);
    expect(titleIn(slot)).toBe("New automation");
    expect(titleIn(container)).toBeUndefined();
    expect(buttonsIn(slot)).toEqual([
      ["Cancel", null],
      ["Edit", null],
      ["Save", null],
    ]);
  });

  it("opens the page with the title on a phone, its icons alone in the bar", async () => {
    screenWidth(390);
    await render(true);
    expect(titleIn(container)).toBe("New automation");
    expect(titleIn(slot)).toBeUndefined();
    expect(buttonsIn(slot)).toEqual([
      ["Cancel", null],
      ["", "Edit"],
      ["", "Save"],
    ]);
  });
});

it("leads with what comes before the title, such as Back, in the bar and outside the shell", async () => {
  screenWidth(1280);
  const bar = (
    <PageBar title="Status" leading={<Button variant="outline">System</Button>}>
      <Button variant="outline">Done</Button>
    </PageBar>
  );
  await act(async () => {
    root.render(
      <PageBarSlot.Provider value={slot}>{bar}</PageBarSlot.Provider>,
    );
  });
  expect(
    [...slot.children].map((child) => [child.tagName, child.textContent]),
  ).toEqual([
    ["BUTTON", "System"],
    ["H1", "Status"],
    ["DIV", "Done"],
  ]);

  await act(async () => root.render(bar));
  expect(
    [...container.querySelector("header")!.children].map(
      (child) => child.textContent,
    ),
  ).toEqual(["System", "Status", "Done"]);
});

it("makes a header of its own outside the shell", async () => {
  screenWidth(390);
  await render(false);
  expect(container.querySelector("header h1")?.textContent).toBe(
    "New automation",
  );
  expect(buttonsIn(container)).toEqual([
    ["Cancel", null],
    ["", "Edit"],
    ["", "Save"],
  ]);
  expect(slot.childElementCount).toBe(0);
});

it.each([
  { width: 800, inShell: true, hidden: false },
  { width: 390, inShell: true, hidden: false },
  { width: 800, inShell: true, hidden: true },
  { width: 800, inShell: false, hidden: false },
])(
  "keeps the heading language at $width px with shell=$inShell and hidden=$hidden",
  async ({ width, inShell, hidden }) => {
    screenWidth(width);
    await act(async () => {
      root.render(
        <PageBarSlot.Provider value={inShell ? slot : null}>
          <PageBarTitleHidden.Provider value={hidden}>
            <PageBar title="Einstellungen" titleLang="de" />
          </PageBarTitleHidden.Provider>
        </PageBarSlot.Provider>,
      );
    });
    const location = inShell && (hidden || width >= 640) ? slot : container;
    expect(location.querySelector("h1")?.lang).toBe("de");
  },
);

describe("its actions", () => {
  const actions = (pressed: string[], disabled = false) => [
    { id: "cancel", label: "Cancel", onPress: () => pressed.push("cancel") },
    {
      id: "save",
      label: "Save",
      primary: true,
      disabled,
      onPress: () => pressed.push("save"),
    },
  ];

  it("are buttons in the top bar, the primary filled, as the page's own", async () => {
    screenWidth(1280);
    const pressed: string[] = [];
    await act(async () => {
      root.render(
        <PageBarSlot.Provider value={slot}>
          <PageBar title="Edit mood" actions={actions(pressed, true)} />
        </PageBarSlot.Provider>,
      );
    });
    const [cancel, save] = slot.querySelectorAll("button");
    expect(buttonsIn(slot)).toEqual([
      ["Cancel", null],
      ["Save", null],
    ]);
    expect(save!.disabled).toBe(true);
    expect(save!.className).not.toBe(cancel!.className);
    await act(async () => cancel!.click());
    expect(pressed).toEqual(["cancel"]);
  });

  it("go to the shell from a page in a frame, which draws none of them", async () => {
    screenWidth(1280);
    const said = vi.fn();
    await act(async () => {
      root.render(
        <PageBarSink.Provider value={said}>
          <PageBar
            title="Edit mood"
            titleLang="en-GB"
            actions={actions([])}
            leading={false}
          />
        </PageBarSink.Provider>,
      );
    });
    expect(container.querySelectorAll("button")).toHaveLength(0);
    expect(container.querySelector("header")).toBeNull();
    expect(said).toHaveBeenLastCalledWith(
      "Edit mood",
      expect.arrayContaining([
        expect.objectContaining({ id: "save", label: "Save", primary: true }),
      ]),
      "en-GB",
    );
  });

  it("keeps a frame's leading control usable inside its page", async () => {
    const said = vi.fn();
    const back = vi.fn();
    await act(async () => {
      root.render(
        <PageBarSink.Provider value={said}>
          <PageBar
            title="Edit mood"
            leading={<Button onClick={back}>Back</Button>}
          >
            <Button>Preview</Button>
          </PageBar>
        </PageBarSink.Provider>,
      );
    });
    expect(buttonsIn(container)).toEqual([
      ["Back", null],
      ["Preview", null],
    ]);
    await act(async () => container.querySelector("button")!.click());
    expect(back).toHaveBeenCalledOnce();
    expect(said).toHaveBeenLastCalledWith("Edit mood", [], undefined);
  });
});
