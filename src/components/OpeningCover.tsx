import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

export function OpeningCover({ opening, children }: { opening: boolean; children: ReactNode }) {
  const coverRef = useRef<HTMLDivElement>(null);
  const [reflow, setReflow] = useState(false);

  useLayoutEffect(() => {
    const cover = coverRef.current;
    if (!cover) return;
    const heading = cover.querySelector<HTMLElement>(".opening-heading")!;
    const names = cover.querySelector<HTMLElement>(".opening-monogram")!;
    const card = cover.querySelector<HTMLElement>(".opening-card")!;
    const details = cover.querySelector<HTMLElement>(".opening-details")!;
    const button = cover.querySelector<HTMLButtonElement>(".opening-card button")!;
    const measure = () => {
      const height = cover.clientHeight;
      const nameTop = height * 0.352;
      const styles = getComputedStyle(card);
      const detailsTop = height * (parseFloat(styles.getPropertyValue("--opening-details-top")) || 78.4) / 100;
      const preferredButtonTop = height * (parseFloat(styles.getPropertyValue("--opening-button-top")) || 88.4) / 100;
      const minimumButtonTop = detailsTop + details.offsetHeight + 8;
      const buttonTop = Math.max(preferredButtonTop, minimumButtonTop);
      card.style.setProperty("--opening-button-min-top", `${minimumButtonTop}px`);
      // Detect collisions against the portrait anchors, even while in flow layout.
      setReflow(height * 0.0745 + heading.offsetHeight + 16 > nameTop
        || nameTop + names.offsetHeight + 24 > detailsTop
        || buttonTop + button.offsetHeight + 12 > height);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    [cover, heading, names, details, button].forEach((element) => observer?.observe(element));
    window.addEventListener("resize", measure);
    void document.fonts?.ready.then(measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, []);

  return <div ref={coverRef} className={`opening-cover${opening ? " is-opening" : ""}${reflow ? " is-reflowing" : ""}`}>{children}</div>;
}
