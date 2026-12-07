import { productName } from "../../../client/src/brand";
import { docsUrl, repositoryUrl, xUrl } from "../site";
import { DocsIcon, GitHubIcon, MenuIcon, RoadmapIcon, XIcon } from "./icons";
import { Knot } from "./knot";

// The top bar every page of the site's own opens with: the logo home, and
// the roadmap, the docs and the project elsewhere. On the page it names the
// link to it shows as current.
export async function SiteHeader(props: { current?: "roadmap" }) {
  const stars = await starCount();
  const onRoadmap = props.current === "roadmap";
  return (
    <header className="bar">
      <a className="logo" href="/">
        <Knot size={28} />
        <span>{productName}</span>
      </a>
      <nav className="elsewhere" aria-label={`${productName} elsewhere`}>
        <a
          className={onRoadmap ? "chip current" : "chip"}
          href="/roadmap"
          aria-current={onRoadmap ? "page" : undefined}
        >
          <RoadmapIcon />
          <span>Roadmap</span>
        </a>
        <a className="chip" href={docsUrl}>
          <DocsIcon />
          <span>Docs</span>
        </a>
        <a
          className="chip"
          href={repositoryUrl}
          aria-label={`${productName} on GitHub`}
        >
          <GitHubIcon />
          <span>GitHub</span>
          {stars && <Stars count={stars} />}
        </a>
        <a className="chip icon" href={xUrl} aria-label={`${productName} on X`}>
          <XIcon />
        </a>
      </nav>

      {/* On a phone the links above give way to a menu: a sheet from the
          bottom that Close, Escape or a press outside it puts away. */}
      <button
        className="chip icon menu-button"
        type="button"
        popoverTarget="menu"
        aria-label="Menu"
      >
        <MenuIcon />
      </button>
      <div className="sheet" id="menu" popover="auto">
        <nav aria-label={`${productName} elsewhere`}>
          <a
            href="/roadmap"
            className={onRoadmap ? "current" : undefined}
            aria-current={onRoadmap ? "page" : undefined}
          >
            <RoadmapIcon />
            Roadmap
          </a>
          <a href={docsUrl}>
            <DocsIcon />
            Docs
          </a>
          <a href={repositoryUrl}>
            <GitHubIcon />
            GitHub
            {stars && <Stars count={stars} />}
          </a>
          <a href={xUrl}>
            <XIcon />X
          </a>
        </nav>
        <button
          className="outline"
          type="button"
          popoverTarget="menu"
          popoverTargetAction="hide"
        >
          Close
        </button>
      </div>
    </header>
  );
}

// GitHub's count of the repository's stars, beside its name.
function Stars({ count }: { count: string }) {
  return (
    <span className="stars">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <path d="M12 4.5l2.3 4.7 5.2.8-3.75 3.65.9 5.15L12 16.4l-4.65 2.4.9-5.15L4.5 10l5.2-.8z" />
      </svg>
      <span>{count}</span>
      <span className="visually-hidden">stars</span>
    </span>
  );
}

// How many stars the repository has, asked of GitHub at most once an hour;
// its API answers without a token for a public repository. Without an
// answer, or with no stars to count, the page shows none.
async function starCount(): Promise<string | null> {
  try {
    const repository = new URL(repositoryUrl).pathname.slice(1);
    const response = await fetch(`https://api.github.com/repos/${repository}`, {
      next: { revalidate: 3600 },
      // The count is an extra: the page goes without it rather than wait.
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return null;
    const data: unknown = await response.json();
    if (!data || typeof data !== "object" || !("stargazers_count" in data)) {
      return null;
    }
    const count = data.stargazers_count;
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 1)
      return null;
    return new Intl.NumberFormat("en", { notation: "compact" }).format(count);
  } catch {
    return null;
  }
}
