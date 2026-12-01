import {
  foundDevices,
  picked,
  pickQuestion,
  pickRefusals,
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
    found = parsed.data.map((each) => {
      const asks = shownQuestions(driver, each.asks).map((question) =>
        pickQuestion(question, "en"),
      );
      if (asks.length !== each.asks.length) {
        refuse(new Error(`${app.id} asks something adding it doesn't declare`));
      }
      const refusals = pickRefusals(shownRefusals(driver), "en");
      if (each.refusal !== null && !Object.hasOwn(refusals, each.refusal)) {
        refuse(
          new Error(
            `${app.id} lists ${each.key} with a refusal it doesn't declare`,
          ),
        );
      }
      return {
        driver: app.id,
        key: each.key,
        name: each.name,
        description: each.description,
        type: each.type,
        asks,
        later: [...(driver.addLater ?? [])],
        help:
          driver.addHelp === undefined
            ? null
            : picked(driver.addHelp, "en").trim() || null,
        refusals,
        refusal: each.refusal,
      };
    });
  };
  return {
    report,
    get: (key: string) => found.find((each) => each.key === key),
    list: () => found,
  };
}
