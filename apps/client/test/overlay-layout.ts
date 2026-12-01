import { vi } from "vitest";

// Lays an overlay out as a window would, which jsdom does not: its glass
// spans the window from 0, and each page's content sits in its middle when
// the page is at rest.
export function layOutOverlay(
  size: {
    glass?: number;
    content?: number | ((element: Element) => number);
    slide?: number;
  } = {},
) {
  const glass = size.glass ?? 1352;
  const content = size.content ?? 128;
  const slide = size.slide ?? 0;
  return vi
    .spyOn(Element.prototype, "getBoundingClientRect")
    .mockImplementation(function (this: Element) {
      const slot = this.getAttribute("data-slot");
      let left = 0;
      let width = 0;
      if (slot === "overlay-glass" || slot === "swipe-pages-grid") {
        width = glass;
      } else if (slot === "swipe-page") {
        left = slide;
        width = glass;
      } else if (slot === "swipe-page-content") {
        width = typeof content === "number" ? content : content(this);
        left = (glass - width) / 2 + slide;
      }
      const height = width === 0 ? 0 : 600;
      return {
        x: left,
        y: 0,
        left,
        top: 0,
        right: left + width,
        bottom: height,
        width,
        height,
        toJSON: () => ({}),
      };
    });
}
