import { productName } from "../../../client/src/brand";
import { docsUrl, repositoryUrl } from "../site";
import { Knot } from "./knot";

// The foot every page of the site's own ends with, and the logo once more
// under it, very large, its foot cut off by the page's end.
export function SiteFooter() {
  return (
    <>
      <footer>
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
        <a href="/roadmap">Roadmap</a>
        <a href={docsUrl}>Docs</a>
        <a href={repositoryUrl}>Source on GitHub</a>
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
