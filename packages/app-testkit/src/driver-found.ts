import {
  foundDevices,
  pickFound,
  shownQuestions,
  shownRefusals,
  type AppDefinition,
  type CoreCalls,
  type FoundDevice,
} from "@meetsanctum/app-sdk";
import { z } from "zod";

// What the driver last said it could add, with the details Add devices shows.
export function createDriverFound(
  app: AppDefinition,
  refuse: (error: Error) => never,
) {
  let found: FoundDevice[] = [];
  const report: CoreCalls["found"] = async (input) => {
    const parsed = foundDevices.safeParse(input);
    if (!parsed.success) {
      refuse(new Error(`Found refused: ${z.prettifyError(parsed.error)}`));
    }
    const driver = app.driver;
    if (!driver?.add) {
      refuse(new Error(`${app.id} lists devices it found but cannot add`));
    }
    found = parsed.data.map(({ shownAs, secureOnly, ...each }) => {
      const asks = shownQuestions(driver, each.asks);
      if (asks.length !== each.asks.length) {
        refuse(new Error(`${app.id} asks something adding it doesn't declare`));
      }
      const refusals = shownRefusals(driver);
      if (
        [each.refusal, secureOnly].some(
          (id) => id != null && !Object.hasOwn(refusals, id),
        )
      ) {
        refuse(
          new Error(
            `${app.id} lists ${each.key} with a refusal it doesn't declare`,
          ),
        );
      }
      const shown = pickFound(
        {
          ...each,
          // As the core lists it: what it will be shown as once added.
          type: shownAs ?? each.type,
          driver: app.id,
          asks,
          later: [...(driver.addLater ?? [])],
          help: driver.addHelp ?? null,
          refusals,
        },
        "en",
      );
      return { ...shown, help: shown.help?.trim() || null };
    });
  };
  return {
    report,
    get: (key: string) => found.find((each) => each.key === key),
    list: () => found,
  };
}
