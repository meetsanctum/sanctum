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

export const metadata: Metadata = {
  title: `Roadmap · ${productName}`,
  description: `What's being built for ${productName}, what comes next and what's done.`,
};

const suggestUrl = `${repositoryUrl}/issues/new?template=feature-request.yml`;

// The roadmap: one list of what's in review, in progress, in planning and in
// the backlog, and what's done when that's picked, with a filter for each part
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
          <h1>Roadmap</h1>
          <p className="lead">
            What's being built, what comes next and what's done. Plans change as{" "}
            {productName} grows.
          </p>
        </div>

        {roadmap ? (
          <RoadmapList
            items={roadmap.items}
            products={roadmap.products}
            show={show}
            product={product}
          />
        ) : (
          <p className="roadmap-missing">
            The roadmap can't be shown right now. Try again in a few minutes.
          </p>
        )}

        <section className="hear" aria-labelledby="hear-title">
          <h2 id="hear-title">Hear when something ships</h2>
          <p className="lead">
            Join the waitlist for news as {productName} grows. Missing
            something? <a href={suggestUrl}>Suggest it on GitHub</a>.
          </p>
          <WaitlistForm />
        </section>
      </main>

      <SiteFooter ownWaitlist />
    </div>
  );
}
