import { productName } from "./brand";
import { en as titles } from "./settings-title-words.en";

/** The name a web browser gives itself as it signs in. */
export const webBrowserName = "Web browser";

// What the shell around pages says in English: the top bar and a
// dashboard's menu, the user menu, the sidebar's name, the buttons of
// overlays, dialogs and pages' bars, and the notices that take the place
// of an app's page that doesn't match.

export const en = {
  done: "Done",
  close: "Close",
  cancel: "Cancel",
  save: "Save",
  back: "Back",
  tryAgain: "Try again",
  /** A page's way back, named for the page it returns to: "Back to Devices". */
  backTo: (page: string) => `Back to ${page}`,
  sidebar: "Sidebar",
  hideSidebar: "Hide the sidebar",
  showSidebar: "Show the sidebar",
  /** The switch between an app's page and its settings. */
  settings: titles.settings,
  // A dashboard in the top bar, and its ⋮ menu.
  /** Edit Home, by the dashboard's name. */
  edit: (dashboard: string) => `Edit ${dashboard}`,
  /** Its ⋮ menu, for a screen reader: "Kitchen: more". */
  more: (dashboard: string) => `${dashboard}: more`,
  rename: "Rename",
  renameDashboard: "Rename this dashboard",
  nameShows: "The name shows on every device in the home.",
  name: "Name",
  notRenamed: (dashboard: string) => `${dashboard} wasn't renamed`,
  // The signed-in person's menu at the foot of the sidebar.
  /** The avatar, for a screen reader: "Maya's menu". */
  menuOf: (person: string) => `${person}'s menu`,
  profile: "Profile",
  signOut: "Sign out",
  /** On the list of homes, once the home removed this device. */
  removed: "This device was removed.",
  // An app's page that doesn't match the home or this client.
  mismatch: {
    /** The page needs a newer home. */
    needsSanctum: `This page needs a newer ${productName}`,
    updateSanctum: (app: string) =>
      `Update ${productName} to open it. What ${app} adds to the home keeps working.`,
    /** The page was built for an older home, and needs a new build of its app. */
    needsPages: (app: string) => `This page needs an update of ${app}`,
    madeForOlder: (app: string) =>
      `It was made for an older ${productName}. What ${app} adds to the home keeps working.`,
    /** The home's pages are newer than this client. */
    needsClient: "To open this page, update this app",
    tooOld: (app: string, version: string) =>
      `It's too old for the pages of ${app} ${version}. What ${app} adds to the home keeps working.`,
  },
};
