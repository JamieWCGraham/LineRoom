import { toBlob } from "html-to-image";
import {
  INSTAGRAM_CAROUSEL_HEIGHT,
  INSTAGRAM_CAROUSEL_WIDTH,
} from "@/lib/songs/instagramCarousel";
import type { LineImprovement } from "@/lib/songs/lineImprovements";

export type ImprovementCardShareMeta = {
  pieceTitle: string;
};

/**
 * Capture the Instagram 1:1 export frame (1080×1080) at 2× for a crisp
 * share image while keeping the exact on-brand layout.
 */
export async function renderImprovementCardPng(
  cardEl: HTMLElement,
): Promise<Blob> {
  if (typeof document !== "undefined" && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Continue with fallback fonts if the Font Loading API fails.
    }
  }

  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });

  const width = INSTAGRAM_CAROUSEL_WIDTH;
  const height = INSTAGRAM_CAROUSEL_HEIGHT;
  // 2× → 2160×2160 source; Instagram downscales cleanly for feed/carousel.
  const pixelRatio = 2;

  const blob = await toBlob(cardEl, {
    pixelRatio,
    cacheBust: true,
    backgroundColor: "#09090b",
    width,
    height,
    canvasWidth: width * pixelRatio,
    canvasHeight: height * pixelRatio,
    style: {
      width: `${width}px`,
      height: `${height}px`,
      transform: "none",
      margin: "0",
      padding: getComputedStyle(cardEl).padding,
      // Avoid hairline / white outer frame artifacts in the rasterized share image.
      border: "0",
      borderRadius: "0",
      outline: "none",
      boxShadow: "none",
      backgroundColor: "#09090b",
      backgroundImage: getComputedStyle(cardEl).backgroundImage,
    },
  });

  if (!blob) {
    throw new Error("Could not export card image.");
  }
  return blob;
}

export function improvementCardPlainText(
  improvement: LineImprovement,
  meta: ImprovementCardShareMeta,
): string {
  const title = meta.pieceTitle.trim() || "Untitled piece";
  const lines = [
    `${title} · v${improvement.priorVersionNumber} → v${improvement.currentVersionNumber}`,
    "",
    "Before",
    improvement.beforeLine,
    "",
    "Feedback",
    improvement.feedback,
    "",
    "After",
    improvement.afterLine,
  ];
  if (improvement.afterPraise) {
    lines.push("", "Why it works", improvement.afterPraise);
  }
  lines.push("", "lineroom.app");
  return lines.join("\n");
}
