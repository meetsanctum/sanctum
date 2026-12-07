import { productName } from "../../../../client/src/brand";

export const en = {
  title: "Roadmap",
  description: `What's being built for ${productName}, what comes next and what's done.`,
  intro: `What's being built, what comes next and what's done. Plans change as ${productName} grows.`,
  unavailable:
    "The roadmap can't be shown right now. Try again in a few minutes.",
  hearTitle: "Hear when something ships",
  hear: `Join the waitlist for news as ${productName} grows. Missing something?`,
  suggest: "Suggest it on GitHub",
  all: "All",
  allProducts: "All products",
  show: "Show",
  product: "Product",
  shownLabel: (status: string, product: string | null) =>
    product ? `${status}, ${product}` : status,
  nothingDone: (product: string | null) =>
    product ? `Nothing done for ${product} yet.` : "Nothing done yet.",
  alreadyDone: "What's already done is under",
};
