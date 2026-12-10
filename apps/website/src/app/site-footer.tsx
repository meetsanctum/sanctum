import "./footer.css";

import type { ReactNode } from "react";

import { productName } from "../../../client/src/brand";
import { docsUrl, redditUrl, repositoryUrl, xUrl } from "../site";
import { GitHubIcon, LeavesIcon, RedditIcon, XIcon } from "./icons";
import { Knot } from "./knot";

type Place = {
  name: string;
  handle: string;
  what: string;
  href: string;
  icon: (size: number) => ReactNode;
};

// Where the project is followed, each with its mark.
const places: Place[] = [
  {
    name: "Reddit",
    handle: "r/meetsanctum",
    what: "Ask questions and share your home.",
    href: redditUrl,
    icon: (size) => <RedditIcon size={size} />,
  },
  {
    name: "X",
    handle: "@meetsanctum",
    what: "News as it ships.",
    href: xUrl,
    icon: (size) => <XIcon size={size} />,
  },
  {
    name: "GitHub",
    handle: "meetsanctum/sanctum",
    what: "The source, releases and issues.",
    href: repositoryUrl,
    icon: (size) => <GitHubIcon size={size} />,
  },
];

type Link = { name: string; href: string; icon?: Place["icon"] };

// The footer's columns: the site and the project, what there is to read, and
// where people talk about it.
const columns: { heading: string; links: Link[] }[] = [
  {
    heading: productName,
    links: [
      { name: "Home", href: "/" },
      { name: "Roadmap", href: "/roadmap" },
      { name: "How to install", href: "/#install" },
      { name: "Releases", href: `${repositoryUrl}/releases` },
    ],
  },
  {
    heading: "Learn",
    links: [
      { name: "Docs", href: docsUrl },
      { name: "Devices by app", href: `${docsUrl}/devices/by-app/` },
      { name: "AI agents", href: `${docsUrl}/ai-agents/` },
      {
        name: "Troubleshooting",
        href: `${docsUrl}/install/troubleshooting/`,
      },
    ],
  },
  {
    heading: "Community",
    links: [
      ...places.map(({ name, href, icon }) => ({ name, href, icon })),
      { name: "Report a problem", href: `${repositoryUrl}/issues/new/choose` },
    ],
  },
];

// The repository's own papers, at the foot.
const papers: Link[] = [
  { name: "Licences", href: `${repositoryUrl}#licences` },
  { name: "Trademarks", href: `${repositoryUrl}/blob/main/TRADEMARKS.md` },
  { name: "Security", href: `${repositoryUrl}/blob/main/SECURITY.md` },
];

// The end of every page of the site's own: where to follow the project, a
// card each, then the footer's columns and its last line, and the logo once
// more under it, very large, its foot cut off by the page's end. Join the
// waitlist leads to the page's own form where it has one, else to the
// landing page's.
export function SiteFooter(props: { ownWaitlist?: boolean }) {
  return (
    <>
      <section className="follow" aria-labelledby="follow-title">
        <h2 id="follow-title">Follow along</h2>
        <p className="lead">
          {productName} is made in the open. Ask a question, share your home or
          follow how it's built.
        </p>
        <ul className="places">
          {places.map((place) => (
            <li key={place.name}>
              <a href={place.href}>
                <span className="marks">
                  {place.icon(28)}
                  <LeavesIcon />
                </span>
                <span className="name">
                  <strong>{place.name}</strong>
                  <span>{place.handle}</span>
                </span>
                <span className="about">{place.what}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      <footer className="site-footer">
        <div className="columns">
          <div className="brand">
            <a className="logo" href="/">
              <Knot size={28} />
              <span>{productName}</span>
            </a>
            <p>A smart home for everyone</p>
            <a
              className="outline"
              href={props.ownWaitlist ? "#waitlist" : "/#waitlist"}
            >
              Join the waitlist
            </a>
          </div>
          {columns.map((column) => (
            <nav key={column.heading} aria-labelledby={headingId(column)}>
              <h2 id={headingId(column)}>{column.heading}</h2>
              <ul>
                {column.links.map((link) => (
                  <li key={link.name}>
                    <a href={link.href}>
                      {link.icon?.(18)}
                      {link.name}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="foot">
          <div>
            <span>© 2026 {productName}</span>
            <span className="made">
              Made with
              <svg
                viewBox="0 0 24 24"
                width="15"
                height="15"
                role="img"
                aria-label="love"
              >
                <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
              </svg>
              in Zurich, Switzerland
            </span>
          </div>
          <div>
            {papers.map((link) => (
              <a key={link.name} href={link.href}>
                {link.name}
              </a>
            ))}
          </div>
        </div>
      </footer>

      <div className="closing-logo" aria-hidden="true">
        <div>
          <Knot />
          <span>{productName}</span>
        </div>
      </div>
    </>
  );
}

const headingId = (column: { heading: string }) =>
  `footer-${column.heading.toLowerCase()}`;
