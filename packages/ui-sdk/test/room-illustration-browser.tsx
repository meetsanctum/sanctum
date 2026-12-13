import {
  roomArtworks,
  type RoomArtwork,
  type TileColour,
} from "@meetsanctum/app-sdk";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { RoomIllustration } from "../src/room-illustration";

const container = document.createElement("div");
const result = document.createElement("pre");
result.id = "result";
result.textContent = "pending";
document.body.append(result, container);
const root = createRoot(container);

// Drive visibility explicitly so headless rendering does not depend on frame
// timing. Paths, gradients and pixels use the browser's real canvas.
const observers = new Set<Visibility>();
class Visibility {
  constructor(readonly callback: IntersectionObserverCallback) {}
  observe() {
    observers.add(this);
  }
  disconnect() {
    observers.delete(this);
  }
}
Object.defineProperty(window, "IntersectionObserver", {
  value: Visibility,
  configurable: true,
});
const visibility = (isIntersecting: boolean) => {
  for (const observer of [...observers]) {
    observer.callback(
      [{ isIntersecting } as IntersectionObserverEntry],
      observer as unknown as IntersectionObserver,
    );
  }
};
function check(condition: boolean, message: string) {
  if (!condition) throw new Error(message);
}

function run() {
  const images = new Set<string>();
  for (const artwork of roomArtworks) {
    let canvas: HTMLCanvasElement;
    const render = (props: {
      artwork: RoomArtwork;
      colours?: readonly TileColour[];
      brightness?: number;
      dim?: boolean;
    }) => flushSync(() => root.render(<RoomIllustration {...props} />));
    const picture = () => canvas.toDataURL();
    render({ artwork, brightness: 75 });
    canvas = container.querySelector("canvas")!;
    check(observers.size === 1, `${artwork}: not observing visibility`);
    visibility(false);
    check(canvas.width === 300, `${artwork}: draws before becoming visible`);
    visibility(true);
    check(
      canvas.width === 360 && canvas.height === 176,
      `${artwork}: missing bitmap`,
    );
    check(observers.size === 0, `${artwork}: keeps observing after drawing`);
    const pixels = canvas.getContext("2d")!.getImageData(0, 0, 360, 176).data;
    check(
      pixels.some((v, i) => i % 4 === 3 && v > 0),
      `${artwork}: blank canvas`,
    );
    check(new Set(pixels).size > 16, `${artwork}: missing scene detail`);
    const original = picture();
    images.add(original);
    check(
      !!canvas.parentElement!.style.backgroundColor,
      `${artwork}: missing backdrop`,
    );
    const colours = [{ hue: 220, saturation: 95 }];
    render({ artwork, colours, brightness: 75 });
    visibility(true);
    const coloured = picture();
    check(coloured !== original, `${artwork}: colour did not update`);
    render({ artwork, colours, brightness: 10 });
    visibility(true);
    const dark = picture();
    check(dark !== coloured, `${artwork}: brightness did not update`);
    render({ artwork, colours });
    visibility(true);
    const bright = picture();
    check(bright !== dark, `${artwork}: default brightness did not update`);
    render({ artwork, colours, dim: true });
    visibility(true);
    check(picture() !== bright, `${artwork}: dimming did not update`);
    // Unmounting before a tile appears also releases its observer.
    render({ artwork, brightness: 25 });
    check(observers.size === 1, `${artwork}: not observing updated lighting`);
    flushSync(() => root.render(null));
    check(observers.size === 0, `${artwork}: keeps observing after unmount`);
  }
  check(
    images.size === roomArtworks.length,
    "artwork choices draw the same scene",
  );
  Object.defineProperty(window, "IntersectionObserver", {
    value: undefined,
    configurable: true,
  });
  flushSync(() => root.render(<RoomIllustration artwork="neutral" />));
  check(
    container.querySelector("canvas")!.width === 360,
    "missing observer fallback",
  );
  root.unmount();
  result.textContent = `passed ${roomArtworks.length} artworks`;
}

try {
  run();
} catch (error) {
  result.textContent = error instanceof Error ? error.message : String(error);
}
