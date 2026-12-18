/** DIN A4 Breite in CSS-Pixeln (96 dpi) */
export const URKUNDE_A4_WIDTH_PX = Math.round((210 / 25.4) * 96);

/** DIN A4 Höhe in CSS-Pixeln (96 dpi) */
export const URKUNDE_A4_HEIGHT_PX = Math.round((297 / 25.4) * 96);

/** ~384 DPI Client-Fallback (96 CSS-px × 4) – schnell und scharf genug. */
export const URKUNDE_PDF_EXPORT_SCALE = 4;

/** Vorschau-Breite auf der Website */
export const URKUNDE_PREVIEW_WIDTH_PX = 360;

export const URKUNDE_PREVIEW_SCALE = URKUNDE_PREVIEW_WIDTH_PX / URKUNDE_A4_WIDTH_PX;

export const URKUNDE_PREVIEW_HEIGHT_PX = URKUNDE_PREVIEW_WIDTH_PX * (297 / 210);

/** ß und Umlaute, damit Dateinamen überall durchgehen. „Reißner“ wird „Reissner“. */
export function asciiDateiname(value: string): string {
  return value
    .trim()
    .replace(/ß/g, "ss")
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/Ä/g, "Ae")
    .replace(/Ö/g, "Oe")
    .replace(/Ü/g, "Ue")
    .replace(/\s+/g, "-")
    .replace(/[^\w.-]/g, "");
}

export function urkundePdfFilename(pate: string, urkundenNr: string): string {
  const safeName = asciiDateiname(pate) || "Patenschaft";
  const safeNr = asciiDateiname(urkundenNr);
  return `Patenschaftsurkunde-${safeName}-${safeNr}.pdf`;
}
