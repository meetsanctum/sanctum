import { number, plural } from "@meetsanctum/app-sdk/words";

import { productName } from "../brand";
import { en as titles } from "../settings-title-words.en";

// What Settings → AI Models says in English: the sources of the home's AI
// model and where each runs, adding one, a source's check and what it
// found, changing or removing one, choosing a model, and the tokens used
// and the apps that use it. Model, provider and app names are names.

const models = (count: number) =>
  plural("en", count, { one: "# model", other: "# models" });
const seconds = (ms: number) =>
  number("en", ms / 1000, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
const noOtherModels = "This source has no other models to choose from.";

export const en = {
  // Where the home's AI model runs, as Add a source and the empty page offer it.
  places: {
    sanctum: `On ${productName}`,
    computer: "On a computer in your home",
    provider: "With an AI provider",
  },
  sanctumDetail: "With the Ollama app.",
  computerDetail: "A Mac or PC that runs Ollama.",
  /** The providers as one choice: "OpenRouter, Anthropic or OpenAI, with…". */
  providerDetail: (providers: string) => `${providers}, with your own API key.`,
  /** Where a model runs: in the home, or with a provider online. */
  localOrCloud: { local: "Local", cloud: "Cloud" },
  /** A source's line under its name: Local or Cloud, then what reaches it. */
  markLine: (mark: string, detail: string) => `${mark} · ${detail}`,
  // What runs a source or reaches it, under its name.
  ollama: "Ollama",
  ollamaAt: (address: string) => `Ollama at ${address}`,
  keyEnding: (end: string) => `Key ending in ${end}`,
  // Why a source gave no answer, and what to do about it.
  problems: {
    sanctum: {
      unreachable:
        "Ollama isn't answering. Check that the Ollama app is running.",
      timeout: `It took too long to answer. A model that's large for ${productName} can be slow at first: check again in a minute.`,
      model: "That model isn't on Ollama any more. Choose another.",
      remote: `That model now runs on ollama.com, not on ${productName}. Choose one that runs here.`,
    },
    /** Nothing at a computer's address, or at the one typed when it isn't known. */
    nothingAt: (address?: string) =>
      `Nothing answered at ${address ?? "that address"}. Check that Ollama is running there and listens on your network: on that computer, set OLLAMA_HOST to 0.0.0.0 and start Ollama again.`,
    providerDidntAnswer: (provider: string) =>
      `${provider} didn't answer. Check your home's connection to the internet.`,
    computerTimeout:
      "It took too long to answer. A model that's large for that computer can be slow at first: check again in a minute.",
    providerTimeout: (provider: string) =>
      `${provider} took too long to answer.`,
    /** A key refused, by its provider when there is one. */
    key: (provider?: string) =>
      `${provider ?? "The source"} didn't take that key. Check it in your account there.`,
    model: "That model isn't there any more. Choose another.",
    remote:
      "That model now runs on ollama.com, not on that computer. Choose one that runs there.",
    notOnNetwork:
      "That isn't an address on your home's network, such as 192.168.1.40.",
    providerRefused: (provider: string) => `${provider} refused the question.`,
    answer: `Its answer didn't make sense to ${productName}.`,
    /** Ollama on a computer refused a check's request. */
    checkRefused: "Ollama refused the check. The model may not support tools.",
  },
  // What a source's row says of its check.
  checking: "Checking: asking it a short question",
  /** A source that stopped answering at a time of day, and what to look at. */
  downSince: {
    sanctum: (time: string) =>
      `Not answering since ${time}. Check that the Ollama app is running.`,
    computer: (time: string, computer?: string) =>
      `Not answering since ${time}. Check that ${computer ?? "the computer"} is awake and Ollama is running there.`,
    provider: (time: string) =>
      `Not answering since ${time}. Check your home's connection to the internet.`,
  },
  noTool:
    "Answered, but may not use your home's AI tools well or act on your devices",
  /** What a check uses at a provider, as a ceiling. */
  checkCost: `The check uses up to about ${number("en", 1000)} tokens.`,
  // The page.
  addSource: "Add a source",
  notRead: "Couldn't read your AI models. It checks again by itself.",
  noneInUseChoose: "No source is in use. Choose Use beside one below.",
  otherSources: "Other Sources",
  neverSwitches: `${productName} never switches on its own`,
  use: "Use",
  checkAgain: "Check again",
  renameComputer: "Rename computer",
  changeModel: "Change model",
  replaceKey: "Replace key",
  remove: "Remove",
  keepsLoaded:
    "Ollama keeps this model loaded, so the first question after a restart doesn't wait for it.",
  manageOnOllama: "Manage models on Ollama's page",
  // Changing or removing a source.
  renameThis: "Rename this computer",
  removeSource: (source: string) => `Remove ${source}?`,
  didntStart: "The check didn't start",
  modelsDidntLoad: "Models didn't load",
  keyNotReplaced: "The key wasn't replaced",
  modelNotChanged: "The model wasn't changed",
  notRemoved: (source: string) => `${source} wasn't removed`,
  keyReplaced: "Key replaced",
  modelChanged: "Model changed",
  nameShows: "The name shows here and in the activity log.",
  modelsIn: {
    sanctum:
      "The models in the Ollama app. For another, download it on Ollama's page.",
    computer:
      "The models on that computer. For another, run ollama pull there.",
    provider: "The models your key can use.",
  },
  newKey: `${productName} checks the new key, then stores it encrypted and never shows it again.`,
  removeInUse:
    "It's the source in use. Its key and tokens go with it. You can choose another source after removing it.",
  removeOther: "Its key and the tokens it counted go with it.",
  computer: "Computer",
  apiKey: "API key",
  model: "Model",
  noModels: "This source has no models to choose from.",
  // Adding a source.
  chooseWhere:
    "Choose where your home's AI model runs. If you add more than one, you choose which one is in use.",
  whereItRuns: "Where it runs",
  continue: "Continue",
  noLocalModels:
    "Ollama answered, but has no local models. Run ollama pull on that computer, then check again.",
  noModelsForKey: (provider: string) =>
    `${provider} lists no models for this key.`,
  couldntCheckAddress: "Couldn't check the address",
  couldntCheckKey: "Couldn't check the key",
  couldntAdd: (name: string) => `Couldn't add ${name}`,
  foundOllama: (address: string, count: number) =>
    `Found Ollama at ${address}, with ${models(count)}.`,
  keyWorks: (count: number) => `The key works. It can use ${models(count)}.`,
  pullAnother:
    "For another model, run ollama pull on that computer, then check again.",
  runsACheck: "Adding it runs a check",
  asksOneQuestion: `${productName} asks the model one short question to see that it answers and can use your home's tools.`,
  openRouterPasses:
    "OpenRouter passes the question to the company behind the model.",
  anthropicKeeps:
    "Anthropic keeps the start of a conversation for a few minutes to answer faster.",
  addedToSources: "Added to your sources",
  addComputer: "Add a computer in your home",
  installOllama:
    "Install Ollama on that computer and let it listen on your network, then enter its address.",
  address: "Address",
  check: "Check",
  addressHelp:
    "An address on your network, such as 192.168.1.40. Port 11434, unless you changed it there: add it as 192.168.1.40:11500.",
  /** A computer's name, as an example in its empty field. */
  computerExample: "Office Mac",
  addAndCheck: "Add and check",
  addProvider: "Add an AI provider",
  atProvider:
    "Your home's AI model runs at the provider, with your own API key.",
  provider: "Provider",
  checkKey: "Check key",
  keyHelp: (provider: string) =>
    `Create one in your ${provider} account, where you can also set a spending limit. ${productName} stores it encrypted and never shows it again.`,
  // Adding Ollama on Sanctum.
  lookingForOllama: "Looking for Ollama",
  addOllamaFirst: "Add the Ollama app, then download a model on its page.",
  cantAddOllama: `${productName} can't add Ollama now. Close this and look again.`,
  addOllama: "Add Ollama",
  ollamaIsAdded: `Ollama is added to ${productName}.`,
  ollamaAdded: `Ollama is added to ${productName}`,
  goToOllama: "Go to the Ollama app to download a model.",
  ollamaDidntLoad: "Ollama's models didn't load",
  openOllama: "Open Ollama",
  chooseAModel: "Choose a model.",
  /** A sentence around a link to Ollama's page. */
  downloadOn: {
    before: "For another model, download it on ",
    link: "Ollama's page",
    after: ".",
  },
  // A source's check.
  /** What a check found, in one line. */
  facts: {
    answered: (ms: number) => `Answered in ${seconds(ms)} s`,
    used: (tokens: number) =>
      plural("en", tokens, { one: "Used # token", other: "Used # tokens" }),
    both: (ms: number, tokens: number) =>
      `Answered in ${seconds(ms)} s · ${plural("en", tokens, { one: "used # token", other: "used # tokens" })}`,
  },
  nowInUse: "Now your home's AI model",
  sourceRemoved: "This source was removed",
  checkingSource: (source: string) => `Checking ${source}`,
  steps: "Steps",
  asked: "Asked it one short question",
  asking: "Asking it one short question",
  seeing: "Seeing whether it uses the tool",
  /** While a check runs, by where the source runs. */
  carriesOn: {
    home: `This can take a minute while the model loads. If you close this, the check carries on. ${titles.models} shows any problems it finds.`,
    provider: `This takes a few seconds. If you close this, the check carries on. ${titles.models} shows any problems it finds.`,
  },
  didntAnswer: (source: string) => `${source} didn't answer`,
  didntFinish: "The check didn't finish",
  newCheck: "You can start a new check.",
  mayNotAct: (source: string) => `${source} may not act on your devices`,
  noToolLine:
    "It answered but didn't use the tool. A model that supports tools works better.",
  keepIt: "Keep it",
  chooseAnother: "Choose another model",
  ready: (source: string) => `${source} is ready`,
  nowYours: "It's now your home's AI model.",
  stillUses: (source: string) => `Your home still uses ${source}.`,
  noneInUse: "No source is in use.",
  didntSwitch: (source: string) => `Your home didn't switch to ${source}`,
  switchTo: (source: string) => `Switch to ${source}`,
  chooseToolModel:
    "Choose one that can use tools, so it can act on your devices.",
  /** No other model to choose, and where another comes from. */
  noOther: {
    sanctum: `${noOtherModels} For another, download it on Ollama's page.`,
    computer: `${noOtherModels} For another, run ollama pull on that computer.`,
    provider: noOtherModels,
  },
  changeAndCheck: "Change and check",
  // Choosing a model from a source's list.
  chooseModel: "Choose a model",
  search: (count: number) => `Search ${models(count)}`,
  searchModels: "Search models",
  noMatch: (query: string) => `No models match “${query}”.`,
  checkSpellingOrMaker: "Check the spelling, or search for the maker.",
  checkSpelling: "Check the spelling.",
  showingOf: (shown: number, count: number) =>
    `Showing ${number("en", shown)} of ${models(count)}. Narrow your search to see more.`,
  matchesOf: (matches: number, count: number) =>
    `${number("en", matches)} of ${models(count)}`,
  // Tokens used, and the apps that use the home's AI model.
  tokensUsed: "Tokens Used",
  /** The chart, for a screen reader. */
  tokensChart: "Tokens used",
  shown: { models: "Models", apps: "Apps" },
  aSource: "A source",
  /** A source's model before its models were kept, in its line's name. */
  earlierModel: "Earlier model",
  otherModelsLine: "Other models",
  checksInSettings: "Checks in Settings",
  otherApps: "Other apps",
  tokensInMonth: (tokens: number) =>
    `${plural("en", tokens, { one: "# token", other: "# tokens" })} in the last 30 days`,
  show: "Show",
  /** A source's tokens, from a home that sends only totals. */
  todayAndMonth: (today: number, month: number) =>
    `Today ${number("en", today)} · last 30 days ${number("en", month)}`,
  noTokens:
    "None in the last 30 days. Tokens show here once an app asks your home's AI model something, or Settings checks a source.",
  chartLabel: {
    models:
      "Tokens used each day of the last 30, by model. The arrow keys read each day.",
    apps: "Tokens used each day of the last 30, by app. The arrow keys read each day.",
  },
  providerCharges:
    "What a provider charges, and any limit on it, is set with that provider.",
  appsThatUseIt: "Apps That Use It",
  noAppUses:
    "No app uses your home's AI model yet. Apps that need it ask for permission when you add them.",
  usesModel: "Uses your home's AI model",
  hasntAsked: "Hasn't asked in the last 30 days",
  open: "Open",
  /** By the permission's name, as an app's settings show it. */
  withPermission: (permission: string) =>
    `An app uses your home's AI model with the permission ${permission}, which you can turn off in its settings.`,
  // The page before the home has a source.
  noModelYet: "No AI model yet",
  brain:
    "It's the brain of your home. Choose where it runs. You can add more later.",
};
