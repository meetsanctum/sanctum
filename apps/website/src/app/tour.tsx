"use client";

import useEmblaCarousel from "embla-carousel-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import "./tour.css";

export type Stop = {
  id: string;
  image: { src: string; width: number; height: number };
  alt: string;
};

// A short tour of the app between the hero and How to install: small shots
// on a row across the page that a finger or a trackpad drags and the round
// arrows over it step through, so a mouse reaches every shot too. A shot
// opens large in a lightbox, which steps through them the same way. Embla
// keeps the press that ends a drag from opening one.
export function Tour(props: {
  stops: readonly [Stop, ...Stop[]];
  label: string;
}) {
  const { stops, label } = props;
  const [viewport, carousel] = useEmblaCarousel({
    align: "start",
    containScroll: "trimSnaps",
  });
  const [ends, setEnds] = useState({ first: true, last: false });
  const lightbox = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState<number | null>(null);
  const isOpen = open !== null;

  useLayoutEffect(() => {
    const dialog = lightbox.current;
    if (isOpen && dialog && !dialog.open) dialog.showModal();
  }, [isOpen]);

  useEffect(() => {
    if (!carousel) return;
    const update = () =>
      setEnds({
        first: !carousel.canScrollPrev(),
        last: !carousel.canScrollNext(),
      });
    update();
    carousel.on("select", update).on("reInit", update);
    return () => {
      carousel.off("select", update).off("reInit", update);
    };
  }, [carousel]);

  // Where motion is reduced, the row jumps rather than slides.
  const isReduced = () =>
    matchMedia("(prefers-reduced-motion: reduce)").matches;

  const step = useCallback(
    (direction: -1 | 1) => {
      if (!carousel) return;
      if (direction < 0) carousel.scrollPrev(isReduced());
      else carousel.scrollNext(isReduced());
    },
    [carousel],
  );

  function showNext(direction: -1 | 1) {
    if (open === null) return;
    const next = open + direction;
    if (next < 0 || next >= stops.length) return;
    setOpen(next);
  }

  function restoreFocus() {
    if (open === null) return;
    // Show the last shot before moving focus to its thumbnail.
    carousel?.scrollTo(open, true);
    const slide = carousel?.slideNodes()[open];
    slide
      ?.querySelector<HTMLButtonElement>(".tour-open")
      ?.focus({ preventScroll: true });
    setOpen(null);
  }

  const shown = open === null ? undefined : stops[open];
  return (
    <div
      className="tour"
      role="region"
      aria-roledescription="carousel"
      aria-label={label}
    >
      <div className="tour-viewport" ref={viewport}>
        <div className="tour-row">
          {stops.map((stop, index) => (
            <div
              key={stop.id}
              className="tour-slide"
              role="group"
              aria-roledescription="slide"
              aria-label={`${index + 1} of ${stops.length}`}
            >
              <button
                type="button"
                className="tour-open"
                onClick={() => setOpen(index)}
              >
                <img
                  src={stop.image.src}
                  width={stop.image.width}
                  height={stop.image.height}
                  alt={stop.alt}
                  loading="lazy"
                  decoding="async"
                  draggable={false}
                />
              </button>
            </div>
          ))}
        </div>
      </div>

      <Arrow
        direction={-1}
        label="Previous shots"
        disabled={ends.first}
        onClick={() => step(-1)}
      />
      <Arrow
        direction={1}
        label="Next shots"
        disabled={ends.last}
        onClick={() => step(1)}
      />

      <dialog
        ref={lightbox}
        className="tour-lightbox"
        aria-label={shown?.alt}
        onClose={restoreFocus}
        onClick={(event) => {
          // A press on the dark around the shot closes it.
          if (event.target === event.currentTarget) lightbox.current?.close();
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") showNext(-1);
          if (event.key === "ArrowRight") showNext(1);
        }}
      >
        {shown && (
          <img
            key={shown.id}
            src={shown.image.src}
            width={shown.image.width}
            height={shown.image.height}
            alt={shown.alt}
          />
        )}
        <button
          type="button"
          className="tour-arrow close"
          aria-label="Close"
          onClick={() => lightbox.current?.close()}
        >
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path d="M18 6 6 18" />
            <path d="m6 6 12 12" />
          </svg>
        </button>
        <Arrow
          direction={-1}
          label="Previous shot"
          ariaDisabled={open === 0}
          onClick={() => showNext(-1)}
        />
        <Arrow
          direction={1}
          label="Next shot"
          ariaDisabled={open === stops.length - 1}
          onClick={() => showNext(1)}
        />
      </dialog>
    </div>
  );
}

function Arrow(props: {
  direction: -1 | 1;
  label: string;
  disabled?: boolean;
  ariaDisabled?: boolean;
  onClick: () => void;
}) {
  const { direction, label, disabled, ariaDisabled, onClick } = props;
  return (
    <button
      type="button"
      className={`tour-arrow ${direction < 0 ? "previous" : "next"}`}
      aria-label={label}
      aria-disabled={ariaDisabled}
      disabled={disabled}
      onClick={onClick}
    >
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <path d={direction < 0 ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6"} />
      </svg>
    </button>
  );
}
