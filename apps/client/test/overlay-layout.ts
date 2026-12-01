import { vi } from "vitest";

// Lays an overlay out as a window would, which jsdom does not: its glass
// spans the window from 0, and each page's content sits in its middle. A
// click on the glass closes the overlay only well to the side of that
// content (src/overlay.tsx).
export function layOutOverlay(size: { glass?: number; content?: number } = {}) {
  const glass = size.glass ?? 1352;
  const content = size.content ?? 128;
  return vi
    .spyOn(Element.prototype, "getBoundingClientRect")
    .mockImplementation(function (this: Element) {
      const slot = this.getAttribute("data-slot");
      const [left, width] =
        slot === "overlay-glass"
          ? [0, glass]
          : slot === "swipe-page-content"
            ? [(glass - content) / 2, content]
            : [0, 0];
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
