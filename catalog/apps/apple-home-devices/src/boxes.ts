import * as appleHome from "@meetsanctum/apple-home-connect";

// The one module that speaks to Apple TVs and HomePods, through
// @meetsanctum/apple-home-connect: pairing an Apple TV with a code on its
// screen, over AirPlay and over Companion, a Companion connection for its
// power and volume, and a player connection, MRP over AirPlay, for what
// plays. A HomePod has no screen and pairs afresh without a code on every
// player connection, which is all it has. The rest of the app takes boxes
// through `Boxes`, which the tests fill with fake boxes, and the library's
// own types and errors.

/** Where one box is reached, from what it announces. */
export type Endpoint = {
  /** Its AirPlay device id, its MAC address in capitals. */
  deviceId: string;
  /** Its name in tvOS. */
  name: string;
  /** Its model, as AirPlay announces it: "AppleTV14,1". */
  model: string;
  address: string;
  airplayPort: number;
  companionAddress: string;
  companionPort: number;
};

/** Where a box's player is reached: AirPlay, all a HomePod has. */
export type PlayerEndpoint = Pick<
  Endpoint,
  "deviceId" | "name" | "model" | "address" | "airplayPort"
>;

/**
 * What a pairing leaves for later connections, as a box's secret keeps it:
 * without the service it came from where it was saved before the library
 * named one.
 */
export type Keys<
  Service extends appleHome.PairingService = appleHome.PairingService,
> = appleHome.SavedKeys<Service>;

/** What pairs with and connects to boxes; tests stand a fake box in for it. */
export interface Boxes {
  /** Asks the box to show AirPlay's code, and holds the pairing open. */
  pairAirPlay(box: Endpoint): Promise<appleHome.Pairing<"airplay">>;
  /** Asks the box to show Companion's code, naming Sanctum on it. */
  pairCompanion(box: Endpoint): Promise<appleHome.Pairing<"companion">>;
  connect(box: Endpoint, keys: Keys<"companion">): Promise<appleHome.Link>;
  /**
   * Opens the player with AirPlay's keys, or, for a HomePod (null), with a
   * pairing of its own that needs no code.
   */
  play(
    box: PlayerEndpoint,
    keys: Keys<"airplay"> | null,
  ): Promise<appleHome.Player>;
}

// What the box calls itself on the pairings it lists.
const pairingName = "Sanctum";

/** Boxes on the home's network. */
export function createBoxes(): Boxes {
  return {
    pairAirPlay: (box) =>
      appleHome.pairAirPlay({ address: box.address, port: box.airplayPort }),

    pairCompanion: (box) =>
      appleHome.pairCompanion(
        { address: box.companionAddress, port: box.companionPort },
        { name: pairingName },
      ),

    connect: (box, keys) =>
      appleHome.connectCompanion(
        {
          address: box.companionAddress,
          port: box.companionPort,
          name: box.name,
          model: box.model,
        },
        keys,
      ),

    play: (box, keys) => {
      const airplay = { address: box.address, port: box.airplayPort };
      // A HomePod pairs afresh without a code, under the same name.
      return keys
        ? appleHome.connectPlayer(airplay, keys, { name: pairingName })
        : appleHome.connectHomePod(airplay, { name: pairingName });
    },
  };
}
