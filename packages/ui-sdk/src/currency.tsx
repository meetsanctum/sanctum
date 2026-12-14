import type { Currency } from "@meetsanctum/app-sdk";
import { createContext, useContext, type ReactNode } from "react";

// The currency the home counts money in, which the household sets in
// Settings → Household. The shell reads it with the home's places and hands
// it to its own pages and apps' alike, so a page needs no permission to show
// an amount in the household's currency.

const CurrencyContext = createContext<Currency | undefined>(undefined);

/** Where the shell puts the home's currency, around itself and every app's UI. */
export function CurrencyProvider(props: {
  /** Undefined until the core has answered. */
  currency: Currency | undefined;
  children: ReactNode;
}) {
  return (
    <CurrencyContext.Provider value={props.currency}>
      {props.children}
    </CurrencyContext.Provider>
  );
}

/**
 * The currency the home counts money in, followed live as the household
 * changes it; undefined until the core answers.
 */
export function useCurrency(): Currency | undefined {
  return useContext(CurrencyContext);
}
