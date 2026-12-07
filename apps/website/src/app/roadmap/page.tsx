import "@meetsanctum/ui-sdk/website-buttons.css";
import "./roadmap.css";

import type { Metadata } from "next";

import { productName } from "../../../../client/src/brand";
import { fetchRoadmap } from "../../roadmap/linear";
import { isShow } from "../../roadmap/roadmap";
import { repositoryUrl } from "../../site";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { WaitlistForm } from "../waitlist-form";
import { RoadmapList } from "./roadmap-list";
import { en as words } from "./words.en";

export const metadata: Metadata = {
  title: `${words.title} · ${productName}`,
  description: words.description,
};

const suggestUrl = `${repositoryUrl}/issues/new?template=feature-request.yml`;

// The roadmap: one list of what's in progress, in planning and in the
// backlog, and what's done when that's picked, with a filter for each part
// of the product. The address keeps both filters, so a link or a reload
// opens the list as it was.
export default async function Page(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await props.searchParams;
  const roadmap = await fetchRoadmap();
  const show = isShow(params.status) ? params.status : "all";
  const product =
    typeof params.product === "string" &&
    roadmap?.products.some((p) => p.name === params.product)
      ? params.product
      : null;

  return (
    <div className="page">
      <SiteHeader current="roadmap" />

      <main className="roadmap">
        <div className="roadmap-intro">
          <h1>{words.title}</h1>
          <p className="lead">{words.intro}</p>
        </div>

        {roadmap ? (
          <RoadmapList
            items={roadmap.items}
            products={roadmap.products}
            show={show}
            product={product}
          />
        ) : (
          <p className="roadmap-missing">{words.unavailable}</p>
        )}

        <section className="hear" aria-labelledby="hear-title">
          <h2 id="hear-title">{words.hearTitle}</h2>
          <p className="lead">
            {words.hear} <a href={suggestUrl}>{words.suggest}</a>.
          </p>
          <WaitlistForm />
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
