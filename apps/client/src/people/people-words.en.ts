import { number } from "@meetsanctum/app-sdk/words";

import { de as germanAuth } from "../auth/words.de";
import { en as auth } from "../auth/words.en";
import { productName } from "../brand";
import { en as titles } from "../settings-title-words.en";

// What Settings → People says in English: the household's list, adding a
// person, a person's page with its Sign-In card and alerts, changing your
// password, invite and recovery codes, and the printed recovery code. A
// person in it is named as typed, by their first name after the first time.
// Words the sign-in screens share with it, such as Username and Copy code,
// are theirs.

const addPerson = "Add a person";

export const en = {
  // The household's list.
  addPerson,
  notLoaded: "People didn't load",
  addThePeople: "Add the people who live here.",
  everyoneHere: `Everyone who lives here. People who sign in can use ${productName} on their own phone or computer.`,
  you: "You",
  /** A person's row, for a screen reader: "Maya Keller: Signs in". */
  row: (person: string, line: string) => `${person}: ${line}`,
  rowYou: (person: string, line: string) => `${person}, you: ${line}`,
  /** Settings' row past three people: "Alex and 3 more". */
  andMore: (first: string, more: number) =>
    `${first} and ${number("en", more)} more`,
  // How a person stands with signing in.
  signsIn: "Signs in",
  inviteWorksUntil: (until: string) => `Invite works until ${until}`,
  inviteEnded: "Invite ended",
  doesntSignIn: "Doesn't sign in",
  /** When a code ends, as the sentences with "until" take it. */
  until: {
    today: (time: string) => `today at ${time}`,
    tomorrow: (time: string) => `tomorrow at ${time}`,
    on: (day: string, time: string) => `on ${day} at ${time}`,
  },
  /** When a recovery code was made. */
  made: {
    today: "Made today",
    yesterday: "Made yesterday",
    on: (day: string) => `Made on ${day}`,
  },
  // Adding a person, and their name and colour on their page.
  addAbout:
    "Someone who lives here. Their name and colour show who did what at home.",
  colour: "Colour",
  add: "Add",
  adding: "Adding…",
  notAdded: (person: string) => `Couldn't add ${person}`,
  nameAndColour: "Name and Colour",
  changesNotSaved: (person: string) => `${person}'s changes weren't saved`,
  notRenamed: (person: string) => `${person} wasn't renamed`,
  colourNotChanged: (person: string) => `${person}'s colour wasn't changed`,
  mayBeOutOfDate: (person: string) => `${person}'s details may be out of date`,
  personNotLoaded: "This person's details didn't load",
  /** The language a person's own devices show. */
  language: {
    title: "Language",
    sameAsHome: "Same as the home",
    /** The choice that follows the home's language, which it names. */
    sameAsHomeIn: (language: string) => `Same as the home (${language})`,
    where: (person: string) =>
      `Used on ${person}’s own devices. Shared screens and smart speakers keep the home’s language.`,
    notChanged: (person: string) => `${person}’s language wasn’t changed`,
  },
  // The Sign-In card.
  signIn: "Sign-In",
  changedJustNow: "Changed just now",
  changePassword: "Change password",
  resetPassword: "Reset password",
  recoveryCode: "Recovery code",
  recoveryLetsBackIn: "Lets you back in if you forget your password",
  makeNewCode: "Make a new code",
  makeCode: "Make a code",
  passwordCode: "Password code",
  worksUntil: (until: string) => `Works until ${until}`,
  cancelCode: "Cancel code",
  invite: "Invite",
  newInviteCode: "New invite code",
  cancelInvite: "Cancel invite",
  codeCancelled: "The code was cancelled.",
  codeRanOut: "The code ran out.",
  inviteToSignIn: "Invite to sign in",
  // Cancelling a code.
  cancelPasswordCodeTitle: "Cancel password code?",
  cancelInviteTitle: "Cancel invite?",
  passwordCodeStops: "The password code stops working.",
  inviteCodeStops: "The invite code stops working.",
  passwordCodeNotCancelled: (person: string) =>
    `${person}'s password code wasn't cancelled`,
  inviteNotCancelled: (person: string) => `${person}'s invite wasn't cancelled`,
  codeNoLongerActive:
    "This code is no longer active. Close this to see the current details.",
  // Removing a sign-in or a person, at the page's foot and in its alerts.
  remove: "Remove",
  removeSignIn: "Remove sign-in",
  removePerson: (person: string) => `Remove ${person}`,
  removePersonTitle: (person: string) => `Remove ${person}?`,
  removeSignInTitle: (person: string) => `Remove ${person}’s sign-in?`,
  signInEnds: (person: string) => `${person}’s sign-in ends.`,
  staysInPeople: (person: string) => `${person} stays in People.`,
  addAgain: (person: string) => `To add ${person} again, use ${addPerson}.`,
  personNotRemoved: (person: string) => `${person} wasn't removed`,
  signInNotRemoved: (person: string) => `${person}'s sign-in wasn't removed`,
  onlySignIn: (person: string) =>
    `${person} is the only person who signs in, so this sign-in stays.`,
  staysButCantSignIn: (person: string) =>
    `${person} stays in People but can’t sign in.`,
  youStayButCantSignIn: "You stay in People but can’t sign in.",
  devicesSignOut: (person: string) => `${person}’s devices sign out at once.`,
  yourDevicesSignOut: "Your devices sign out at once.",
  leaves: (person: string) => `${person} leaves People.`,
  youLeave: "You leave People.",
  leavesAndSignOut: (person: string) =>
    `${person} leaves People, and ${person}’s devices sign out at once.`,
  youLeaveAndSignOut: "You leave People, and your devices sign out at once.",
  /** The devices that sign out, listed: "Maya's iPhone and MacBook Air". */
  signOutNow: (devices: string, count: number) =>
    count === 1 ? `${devices} signs out now.` : `${devices} sign out now.`,
  thisDeviceSignsOut: "This device signs out now.",
  agentRemoved: (person: string, agent: string) =>
    `${person}’s AI agent ${agent} is removed.`,
  /** The agents, listed: "Claude and Codex". */
  agentsRemoved: (person: string, agents: string) =>
    `${person}’s AI agents ${agents} are removed.`,
  // The devices signed in as a person.
  noDevice: (person: string) => `No device is signed in as ${person}.`,
  /** A device's line: "macOS · Used today". */
  deviceLine: (platform: string, used: string) => `${platform} · ${used}`,
  signOutDevice: (device: string) => `Sign out ${device}`,
  // Changing your own password.
  changing: {
    title: "Change your password",
    about: `Your password never leaves this device. Your other devices stay signed in. To sign one out, use Sign out under ${titles.linkedDevices}.`,
    forgotTitle: "Choose a new password",
    forgotAbout:
      "This device is signed in as you, so you don’t need your old password. Your new one never leaves this device. Your other devices stay signed in.",
    current: "Current password",
    working: "Changing…",
    wrongPassword: "That password doesn’t match. Check it and try again.",
    unconfirmed:
      "Couldn’t confirm the password change. Check whether your new password works before trying again.",
  },
  // Inviting a person, a code for a new password, or your recovery code.
  inviting: {
    activeCodeChanged:
      "The active code has changed. Close this to see the current details.",
    signInChanged: (person: string) =>
      `${person}’s sign-in has changed. Close this to see the current details.`,
    noLongerInPeople: (person: string) => `${person} is no longer in People.`,
    willSignIn: (person: string) => `Will ${person} sign in?`,
    signingInLets: (person: string) =>
      `Signing in lets ${person} use ${productName} on their own Mac, with a password only ${person} knows. Anyone can use the home’s shared devices without signing in.`,
    notNow: "Not now",
    replaceRecovery: "Replace your recovery code?",
    replaceInvite: (person: string) => `Replace ${person}’s invite code?`,
    previousStops:
      "The previous code will stop working as soon as the new one is made.",
    makeNewCode: "Make new code",
    newRecoveryCode: "Your new recovery code",
    yourRecoveryCode: "Your recovery code",
    resetTitle: (person: string) => `Reset ${person}’s password`,
    inviteTitle: (person: string) => `Invite ${person} to sign in`,
    earlierCodeEnded: "Your earlier code no longer works.",
    recoveryLets:
      "If you forget your password, this code lets you choose a new one.",
    worksOnceWithout: "It works once, even with no device signed in as you.",
    cantSeeAgain: "You can’t see it again after you close this.",
    recoveryAbout:
      "A recovery code lets you choose a new password if you forget it.",
    giveReset: (person: string) =>
      `Give ${person} this code to choose a new password. ${person}’s current password works until then.`,
    give: (person: string) => `Give ${person} this code.`,
    worksOnceUntil: (until: string) => `It works once, until ${until}.`,
    resetLets: (person: string) =>
      `A code lets ${person} choose a new password.`,
    joinLets: (person: string) =>
      `A code lets ${person} join from the ${productName} Mac app.`,
    passwordCodeFailed: "Couldn't make a password code",
    inviteCodeFailed: "Couldn't make an invite code",
  },
  /** What to do on a person's own Mac with a code. */
  steps: {
    open: (person: string) =>
      `On ${person}’s Mac, open ${productName} and choose your home.`,
    openYours: `Open ${productName} on your Mac and choose your home.`,
    forgot: `Choose “${auth.justMe}” (“${germanAuth.justMe}”), then “${auth.forgotPassword}” (“${germanAuth.forgotPassword}”).`,
    invited: `Choose “${auth.justMe}” (“${germanAuth.justMe}”), then “${auth.haveInvite}” (“${germanAuth.haveInvite}”).`,
    newPassword: "Enter this code, then choose a new password.",
    join: "Enter this code, then choose a username and password.",
  },
  // The printed recovery code.
  printed: {
    title: `${productName} recovery code`,
    person: "Person",
    made: "Made",
    ifYouForget: "If you forget your password",
    worksOnce: `The code works once. Making a new code on your page in ${titles.settings} → ${titles.people} ends this one. Restoring a backup also invalidates this code.`,
    keep: "Keep this page with your important papers. Anyone with it can choose a new password for you.",
  },
};
