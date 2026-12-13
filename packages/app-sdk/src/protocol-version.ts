// The versions of the protocol between an app's runner and the core
// (protocol.ts), apart from it, since every app's manifest says which it
// speaks (toStaticManifest in index.ts), and protocol.ts reads index.ts.

/**
 * The runner speaks the version its app's SDK was built for; the core refuses
 * one it doesn't support. A version that only adds calls keeps what the one
 * before says, and the core goes on speaking that one too, so an app that
 * kept running through a core's update goes on with the new core. A version
 * that changes what an earlier one says, as 6 renamed the core's events,
 * raises `oldestProtocolVersion` with it: an app built before is refused and
 * runs again once it's rebuilt.
 */
// 7 lets a driver refuse adding a device whatever it asked (driver.refusals).
// 8 takes a floor wherever a place is taken: a lights place, a workflow's
// motion and light level, and a field declared with names("floor").
// 9 calls an app's uninstall hook as someone removes it.
// 10 lets a driver have a device show itself (driver.identify), and register
// whether it can.
// 11 has a driver say every device's type as it registers it, and the core
// takes it, so a driver built before is refused.
// 12 tells an app when an AI agent's device command is held back by its
// limit a minute, as `limited`.
// 13 brings media players: a driver may register the `media` kind.
// 14 brings the home's AI model: ctx.models, an answer read by its handle,
// and `no_turn` for a call outside a turn.
// 15 lets a driver hand the core a picture (ctx.blobs.put).
// 16 tells an app what the host has (ctx.host.resources).
// 17 lets adding and repairing ask once they have started (driver.addLater,
// a repair's later questions), and ends them with driver.cancelAdd and
// driver.cancelRepair.
// 18 lets an app ask for a range of ports (lan:tcp:<from>-<to>), which a core
// before would read as no port at all.
// 19 brings smart speakers' microphones: a driver may register the `audio`
// kind.
// 20 lets an app act as the household's AI assistant: ctx.ai lists the
// tools AI agents may use and calls them within a turn.
// 21 brings requests: Sanctum's Assistant answers what someone said or
// typed, with request.reply.
// 22 lets a newer request from the same device take over: the core ends the
// older one's call with `end` and refuses its later calls `turn_ended`, and a
// request carries the device's earlier exchanges.
// 23 lets a smart speaker announce from a core URL, identify the player
// it uses, and distinguish ordinary playback after the core sees a fetch.
// 24 gives an app the home clock: ctx.clock, the home's time zone and how it
// writes times.
// 25 lets a smart speaker's driver hand the core its microphone: a run it
// opens with ctx.audio.listen, its sound, and the steps the core tells it.
// 26 lets a smart speaker ask: a request says where it was asked from and,
// from a speaker, in which room, in place of the client's name, and a reply
// may say it only confirms what worked.
// 27 lets the Assistant bring the sentences a smart speaker understands, in
// its manifest.
// 28 lets the Assistant set the home's language for speech
// (ctx.speech.setLanguage) and say, in its manifest, what a smart speaker
// answers for speech it didn't understand.
// 29 brings moods as a standard type, mood, and an action that runs a
// standard type's entities (an action's `runs`), which a core before would
// refuse in a manifest.
// 30 takes away ctx.speech.setLanguage: the home's language is set in
// Settings, Household, and Hearing says the language smart speakers use
// (speechLanguage).
// 31 lets a driver list a found device it can't add, with the refusal adding
// it meets (a found device's refusal), which a core before would refuse.
// 32 lets a reply say it reports a problem, something the Assistant tried
// that didn't work, so a smart speaker plays the error chime before it.
// 33 gives an assistant app a tool's refusal as a code with its values
// (an answer's `refusal`), in place of its bare code (`error`).
// 34 lets a media player say what the app playing takes now (its state's
// `takes`), which a core before would refuse in a report.
// 35 lets a driver say what a new device starts shown as (a registration's
// `shownAs`), which a core before would refuse in a registration.
// 36 lets a media player say that what plays is live (its media's `live`),
// which a core before would refuse in a report.
// 37 lets a media player name its picture's address at its source (its
// media's `artworkKey`), which a core before would refuse in a report.
// 38 lets an app's start say what it waits for in each language it has
// (NotReady's words). The core uses the English message from older runners.
// 39 tells the Assistant how a request came (spoken or typed) and the
// conversation it belongs to (its thread), and lets a reply ask back with
// answers to pick (a reply's `ask`).
// 40 lets a media player say which players it shares one stream with (its
// state's `group`), which a core before would refuse in a report.
// 41 lets a driver register a thermostat (thermostat.ts), which a core
// before would refuse in a registration.
// 42 hands the Assistant a request without earlier exchanges, which it
// keeps in its threads, and lets a model's message say where the exchange it
// comes from was answered (`answeredIn`). Each request has a history key,
// changed when AI access shrinks, so saved exchanges from before it are
// excluded from model prompts. The core refuses an exchange answered
// in the home on its way to a model online.
// 43 lets a reply mark a question without offered answers, so a smart
// speaker listens again after saying it.
// 44 lets the Assistant say what it does for a request as it goes (a
// `progressRequest` call, which the core passes on as the request's `steps`
// event) and list the finished steps in its reply (a reply's `steps`).
// 45 tells the Assistant the model source a conversation chose in place of
// the one in use (a request's `source`), which a runner before would refuse
// in a request.
// 46 gives a thermostat cooling and auto: its modes off, heat, cool and
// auto, a heating and a cooling target with each side's range and the gap
// between them, its temperature as `temperature` and what it does as
// `action`. A core before would refuse such a registration or report, and
// this core refuses a thermostat in the shape before.
// 47 lets a driver say a new plug or switch starts shown as a light (a
// registration's `shownAs`), which a core before would refuse in a
// registration, and tells an app what a device is of itself (a device's
// `ownType`).
// 48 adds appliances to the device types, from a fan to a fridge, which a
// driver may say of its devices and the household may show a plug or a
// switch as; a core before would refuse such a registration.
// 49 lets a driver register what a device draws, the `power` kind
// (power.ts), which a core before would refuse in a registration.
// 50 lets an app list its own entities (ctx.entities.own).
// 51 hands an app the core's events that waited for it in one call
// (`events`), each still handled in turn.
// 52 lets a driver have its devices that stay on start on after a power cut
// (driver.staysOn).
// 53 lets an app read sensor roll-ups (ctx.history.statistics).
// 54 lets an app read the home's outside temperature (ctx.outside), its
// history (ctx.history.outside) and follow `outside.changed`.
export const protocolVersion = 54;
/** The oldest version a core still speaks. */
export const oldestProtocolVersion = 11;
