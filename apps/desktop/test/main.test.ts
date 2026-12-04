import {
  app,
  dialog,
  Menu,
  shell,
  type MenuItemConstructorOptions,
} from "electron";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

vi.mock("electron", async () => {
  const { EventEmitter } = await import("node:events");
  const session = {
    setCertificateVerifyProc: vi.fn(),
    setPermissionRequestHandler: vi.fn(),
    setPermissionCheckHandler: vi.fn(),
  };
  return {
    app: Object.assign(new EventEmitter(), {
      name: "Sanctum",
      isPackaged: false,
      whenReady: async () => {},
      getPath: vi.fn(),
      getPreferredSystemLanguages: () => ["de-CH", "en-GB"],
      setAboutPanelOptions: vi.fn(),
    }),
    dialog: { showErrorBox: vi.fn() },
    ipcMain: { handle: vi.fn(), on: vi.fn() },
    Menu: {
      buildFromTemplate: (items: MenuItemConstructorOptions[]) => ({ items }),
      setApplicationMenu: vi.fn(),
    },
    protocol: { registerSchemesAsPrivileged: vi.fn() },
    safeStorage: {},
    session: { fromPartition: () => session, defaultSession: session },
    shell: { openExternal: vi.fn() },
  };
});

vi.mock("../src/pages.js", () => ({ createPages: () => ({ open: vi.fn() }) }));

const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
let userData: string | undefined;

beforeAll(async () => {
  userData = await mkdtemp(join(tmpdir(), "sanctum-desktop-"));
  vi.mocked(app.getPath).mockReturnValue(userData);
  Object.defineProperty(process, "platform", { ...platform, value: "darwin" });
  await import("../src/main.js");
  await vi.waitFor(() => expect(app.listenerCount("activate")).toBe(1));
});

afterAll(async () => {
  Object.defineProperty(process, "platform", platform);
  app.removeAllListeners();
  if (userData) await rm(userData, { recursive: true, force: true });
});

it("installs German menu headings at startup when de-CH is preferred", () => {
  expect(Menu.setApplicationMenu).toHaveBeenCalledExactlyOnceWith({
    items: [
      expect.objectContaining({ role: "appMenu" }),
      expect.objectContaining({ label: "Bearbeiten" }),
      expect.objectContaining({ label: "Darstellung" }),
      expect.objectContaining({ label: "Fenster" }),
    ],
  });
});

it("shows the German error dialog when the docs link fails to open", async () => {
  const url = "https://docs.meetsanctum.com/";
  vi.mocked(shell.openExternal).mockRejectedValueOnce(new Error("No browser"));
  const setWindowOpenHandler =
    vi.fn<(handler: (details: { url: string }) => unknown) => void>();
  app.emit("web-contents-created", {}, { setWindowOpenHandler, on: vi.fn() });

  expect(setWindowOpenHandler).toHaveBeenCalledOnce();
  const [open] = setWindowOpenHandler.mock.calls[0]!;
  open({ url });
  expect(shell.openExternal).toHaveBeenCalledWith(url);
  await vi.waitFor(() =>
    expect(dialog.showErrorBox).toHaveBeenCalledExactlyOnceWith(
      "Der Link wurde nicht geöffnet",
      "Öffne docs.meetsanctum.com in deinem Browser.",
    ),
  );
});
