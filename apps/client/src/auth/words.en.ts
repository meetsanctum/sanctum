import { en as addDevices } from "../add-devices-words.en";
import { productName } from "../brand";
import { en as devicePage } from "../device-page-words.en";
import { en as repair } from "../repair-words.en";
import { en as titles } from "../settings-title-words.en";

/**
 * The name a shared device gives itself where it can't read its own, kept
 * in the home as it is, whatever the screen's language.
 */
export const sharedDeviceName = "Shared device";

// What the screens before the dashboard say in English: choosing a home,
// who uses this device, signing in, setting up a home and saving its
// recovery code, joining with a code, a shared device's code and its
// approval on another device, a changed certificate, and why something
// didn't work.

const peoplePage = `${titles.settings} → ${titles.people}`;
const everyone = "Everyone at home";

export const en = {
  // What the sheets share.
  step: addDevices.step,
  showPassword: "Show password",
  username: "Username",
  password: "Password",
  newPassword: "New password",
  usernameHint: "3 to 30 letters, digits, dots or underscores.",
  passwordHint: "At least 8 characters.",
  continue: repair.continue,
  signIn: "Sign in",
  signingIn: "Signing in…",
  forgotPassword: "Forgot your password?",
  /** Back's name, to the list of homes. */
  homes: "Homes",
  savedUnencrypted:
    "This device can’t store your sign-in securely, so it’s saved unencrypted.",
  // Choosing a home.
  chooseHome: "Choose your home",
  homesHere: "Homes on this network.",
  newHome: "New home",
  readyToSetUp: "Ready to set up",
  /** A new home beside another, by its address. */
  readyToSetUpAt: (address: string) => `Ready to set up · ${address}`,
  notSeen:
    "Don’t see your home? Check that this device is on your home Wi‑Fi, not a guest network.",
  lookingForHomes: "Looking for homes…",
  noHomeYet: "No home found yet",
  showsUpSoon:
    "It shows up here as soon as this device finds it. In the meantime, check these.",
  checks: {
    wifi: "This device is on your home Wi‑Fi, not a guest network.",
    switchedOn: `${productName} is switched on and connected to the same network.`,
    router:
      "Your router lets devices see each other. Some routers call blocking this “client isolation”.",
  },
  stillLooking: "Still looking…",
  // Who uses this device.
  whoUses: "Who uses this device?",
  joins: (home: string) => `This device joins ${home}.`,
  justMe: "Just me",
  justMeAbout: "Sign in, or join with an invite code.",
  everyone,
  everyoneAbout:
    "A shared device, such as a wall display or a kitchen tablet. Someone approves it from another device.",
  // Signing in.
  signInTo: (home: string) => `Sign in to ${home}`,
  haveInvite: "I have an invite code",
  // Setting up a home, then saving a recovery code.
  setUpHome: "Set up your home",
  firstPerson:
    "You’re the first person in this home. Your password never leaves this device.",
  nameAndColour: "Your name and colour",
  knownBy: "People at home know you by your name and colour.",
  yourName: "Your name",
  yourColour: "Your colour",
  setUp: "Set up",
  settingUp: "Setting up…",
  saveRecovery: "Save a recovery code",
  recoveryAbout:
    "If you forget your password, this code lets you choose a new one. It works once.",
  makingCode: "Making a code…",
  codeNotMade: `The code couldn’t be made. You can make one on your page in ${peoplePage}.`,
  /** Before the code's characters, for a screen reader. */
  codeIs: "The code is ",
  saveIt:
    "Save it in a password manager, or print it and keep it with your important papers.",
  copyCode: "Copy code",
  copied: "Copied",
  notCopied: "Couldn’t copy the code. Copy it manually from the text above.",
  print: "Print",
  makeAnother: `You can make a new code any time on your page in ${peoplePage}.`,
  // Joining with an invite code, or a code for a forgotten password.
  joinHome: (home: string) => `Join ${home}`,
  enterRecovery:
    "Enter your recovery code, or a password code someone at home made for you.",
  enterInvite: "Enter the invite code someone at home gave you.",
  recoveryOrPasswordCode: "Recovery code or password code",
  inviteCode: "Invite code",
  codeHint: "The code has 8 letters and digits, such as K7QX-M4PD.",
  checkingCode: "Checking the code…",
  noCode: `No code? Someone at home can make you one on your page in ${peoplePage}.`,
  howToMakeCode: "How to make a password code",
  welcomeBack: (person: string) => `Welcome back, ${person}`,
  welcome: (person: string) => `Welcome, ${person}`,
  chooseNewPassword: "Choose a new password. It never leaves this device.",
  chooseSignIn: (home: string) =>
    `Choose how you’ll sign in to ${home}. Your password never leaves this device.`,
  join: "Join",
  joining: "Joining…",
  dashboardNext: (home: string) => `You’ll see ${home}’s dashboard next.`,
  codeProblems: {
    tookTooLong: "That took too long. Enter the code again.",
    outdated: "Update this app to join this home.",
    doesntWork:
      "This code doesn’t work. Check each character, or try again in a few minutes.",
    ended: "This code has ended. Ask someone at home for a new one.",
    tooMany: "Too many codes were tried. Try again in 15 minutes.",
    usernameTaken: "That username is taken. Try another.",
  },
  // A shared device showing its code.
  addThisDevice: (home: string) => `Add this device to ${home}`,
  steps: {
    /** Where Linked Devices is, in bold in the first step. */
    linkedDevices: `${titles.settings} → ${titles.linkedDevices}`,
    open: (page: string) => `On another device in your home, open ${page}.`,
    /** By Add a shared device's name, in bold. */
    choose: (button: string) => `Choose ${button}.`,
    typeCode: "Type this code, then approve this device.",
  },
  showNewCode: "Show a new code",
  stoppedShowing: "This device stopped showing a code",
  wrongTooOften:
    "A wrong code was entered too many times. Show a new code to add it.",
  noAnswerYet: "No answer about approval yet",
  noCodeYet: "This device has no code yet",
  waiting: "Waiting for approval…",
  gettingCode: "Getting a code…",
  pairing: {
    notSaved: "This device's sign-in isn't saved yet",
    couldntStore: "This device couldn't store it. It keeps trying.",
    noName: "It couldn't read its own name. It keeps trying.",
    anotherHome: "A different home answered",
    chooseAgain: "Choose your home again.",
    unproven: "This home couldn't prove it's yours",
    showsNewCode: "This device shows a new code.",
    outdated: `This app can't pair with ${productName}`,
    busy: `${productName} is busy. It keeps trying.`,
    coreProblem: `${productName} ran into a problem. It keeps trying.`,
    noAnswer: `${productName} didn't answer. Check that this device is on your home Wi-Fi. It keeps trying.`,
  },
  // A changed certificate.
  checkThisIs: (home: string) => `Check that this is ${home}`,
  certificateChanged:
    "This home’s security certificate changed, so this device stopped before sending anything.",
  expectedAfterMove: `That’s expected after ${productName} moves to new hardware. It can also mean another device is pretending to be your home.`,
  signInChecks:
    "Signing in again checks that it’s your home. Your password never leaves this device.",
  approveChecks:
    "Approving a new code from another device checks that it’s your home.",
  signInAgain: "Sign in again",
  checkAgain: "Check again",
  // Why signing in, setting up, joining or changing a password didn't work.
  problems: {
    wrongPassword:
      "That username and password don’t match. Check both and try again.",
    unconfirmed: "This home could not prove it is yours. Nothing was saved.",
    anotherHost:
      "A different home answers where this one was found. Choose your home again.",
    unchecked: "This app can't check this home's security certificate.",
    tookTooLong: "That took too long. Try again.",
    listening: `Something on this network may be listening in, so ${productName} refused. Check that you are on your home Wi-Fi.`,
    tooMany: "Too many attempts from this device. Try again in 15 minutes.",
    busy: `${productName} is busy. Try again in a moment.`,
    claimed: "This home has just been set up. Sign in instead.",
    pairingOutdated: "Update this app to pair it with this home.",
    checkDetails: "Check the details and try again.",
    coreProblem: devicePage.problems.coreProblemNow,
    cantReach: `Can't reach ${productName}. Check that this device is on your home Wi-Fi.`,
    username: "Use 3 to 30 letters, digits, dots or underscores.",
    passwordTooShort: "Use at least 8 characters.",
    passwordTooLong: "That password is too long.",
  },
  // Approving a shared device on another device.
  approve: {
    about: `On the wall display or tablet, choose your home, then “${everyone}”. Enter the code it shows.`,
    codeShown: "Code shown on the device",
    lookAlike:
      "Codes don’t use 0, 1, I, L, O or U. Check the code on the device.",
    notACode:
      "That isn’t a code. Codes have 8 letters and digits, such as K7QX-M4PD.",
    find: "Find the device",
    finding: "Finding the device…",
    title: "Approve this device?",
    seesEverything:
      "Anyone who uses it can see and control everything in the home, without signing in.",
    code: (code: string) => `Code ${code}`,
    /** Under the name a device suggests: "Mac · Code K7QX-M4PD". */
    platformAndCode: (platform: string, code: string) =>
      `${platform} · Code ${code}`,
    namePlaceholder: "Living Room Display",
    approve: "Approve",
    approving: "Approving…",
    approved: (device: string) => `${device} is approved`,
    showsSoon: "It shows the home’s dashboard in a few seconds.",
    notFound: "Couldn't find the device",
    notApproved: (device: string) => `${device} wasn't approved`,
    cantCheckNow: `${productName} can’t check this device right now. Try again in a moment.`,
    wrongCode:
      "That code doesn’t match the one on the device. Check it and try again.",
    noAnswer:
      "The device didn’t answer. Check that it still shows this code, then try again.",
    unchecked: `${productName} couldn’t check this device, so it can’t join. Enter the new code it shows.`,
    notDirect: `This device isn’t connected to ${productName} directly, so it can’t join. Something on your network may be in between.`,
    /** By the code typed, where it is whole. */
    noDeviceShowing: (code: string | undefined) =>
      `No device is showing ${code ?? "this code"}. Its code changes every 10 minutes, so check the one it shows now.`,
    tooMany:
      "Too many codes were tried for this device. Enter the new code it shows.",
    checkName: "Check the name.",
  },
};
