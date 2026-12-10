import { useLayoutEffect, useRef, useState } from "react";
// Inter Black, only for the lettering of placeholder covers.
import "@fontsource/inter/latin-900.css";
import "./PlaceholderCover.css";

/**
 * The cover shown for a songbook without one, in the Biblioteca and the home
 * carousel only (nothing is added to the project): its title in big letters
 * over a highlight, grey like the other covers and yellow on hover. Hidden
 * from screen readers: the card around it names the songbook.
 */
export function PlaceholderCover({ title }: { title: string }) {
  const coverRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState(MAX_LETTER_SIZE);
  // The biggest letters that keep the title inside the cover, in container
  // units. Measured again once the font has loaded and when the cover
  // resizes.
  useLayoutEffect(() => {
    const cover = coverRef.current;
    const text = textRef.current;
    if (!cover || !text) {
      return;
    }
    const fit = () => {
      const box = cover.getBoundingClientRect();
      const style = getComputedStyle(cover);
      const width = box.width - parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight);
      const height = box.height - parseFloat(style.paddingTop) -
        parseFloat(style.paddingBottom);
      if (width <= 0 || height <= 0) {
        return;
      }
      let lo = 4;
      let hi = MAX_LETTER_SIZE;
      for (let i = 0; i < 10; i++) {
        const mid = (lo + hi) / 2;
        text.style.fontSize = `${mid}cqw`;
        // The text is at most as wide as the cover, so a word too wide for
        // it overflows the text's own box. Both are whole pixels: comparing
        // them avoids rounding against the cover's fractional width.
        if (text.scrollWidth <= text.clientWidth && text.offsetHeight <= height + 0.5) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      text.style.fontSize = `${lo}cqw`;
      setSize(lo);
    };
    fit();
    let live = true;
    void document.fonts.ready.then(() => live && fit());
    // The carousel may still be laying out on the first measure.
    let lastWidth = 0;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      if (Math.abs(width - lastWidth) >= 1) {
        lastWidth = width;
        fit();
      }
    });
    observer.observe(cover);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [title]);
  return (
    <div
      ref={coverRef}
      className="landing-caderno-cover placeholder-cover"
      aria-hidden="true"
    >
      <span ref={textRef} style={{ fontSize: `${size}cqw` }}>
        {/* Long titles may break after a slash or hyphen too. */}
        <mark>{title.replace(/([/-])/g, "$1\u200B")}</mark>
      </span>
    </div>
  );
}

// The largest letters, as a share of the cover's width.
const MAX_LETTER_SIZE = 40;
