// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OpeningCover } from "./OpeningCover";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("OpeningCover portrait anchors", () => {
  let container: HTMLDivElement;
  let root: Root;
  let height: number;

  beforeEach(() => {
    height = 610;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    vi.stubGlobal("ResizeObserver", undefined);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("opening-cover") ? height : 0;
    });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains("opening-heading")) return 41;
      if (this.classList.contains("opening-monogram")) return 165;
      if (this.classList.contains("opening-details")) return 60;
      return this.tagName === "BUTTON" ? 38 : 0;
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function renderCover() {
    await act(async () => root.render(
      <OpeningCover opening={false}>
        <div className="opening-card">
          <div className="opening-heading">Majlis Raikan Cinta</div>
          <div className="opening-monogram">Erni &amp; Amirul</div>
          <div className="opening-footer">
            <div className="opening-details">Date, venue and hashtag</div>
            <button>Buka Jemputan</button>
          </div>
        </div>
      </OpeningCover>,
    ));
  }

  it("keeps short portrait anchored and moves only the button for hashtag clearance", async () => {
    await renderCover();
    expect(container.querySelector(".is-reflowing")).toBeNull();
    const card = container.querySelector<HTMLElement>(".opening-card")!;
    expect(parseFloat(card.style.getPropertyValue("--opening-button-min-top"))).toBeCloseTo(height * 0.784 + 60 + 8);
  });

  it("uses scrollable flow when the portrait content cannot fit", async () => {
    height = 300;
    await renderCover();
    expect(container.querySelector(".opening-cover.is-reflowing")).not.toBeNull();
  });
});
