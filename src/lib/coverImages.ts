// A cover is uploaded in two versions (CoverFile): one for print, at most A4 at
// 300 dpi, and a small copy for pages to show. Both are made in the browser
// from the chosen image.

/** Long and short sides of a box, in pixels; either orientation fits it. */
export type MaxSize = { long: number; short: number };
export type Size = { width: number; height: number };

/** A4 at 300 dpi (29.7 × 21 cm). */
export const PRINT_MAX_PX: MaxSize = { long: 3508, short: 2480 };
/** Twice the largest cover a page shows: the home carousel's, 535 × 385 px. */
export const WEB_MAX_PX: MaxSize = { long: 1070, short: 770 };

const WEB_QUALITY = 0.82;
const JPEG_QUALITY = 0.92;
const CACHE_CONTROL = "public, max-age=31536000, immutable";

function box(size: Size, max: MaxSize): Size {
  return size.width >= size.height
    ? { width: max.long, height: max.short }
    : { width: max.short, height: max.long };
}

/** `size` scaled down to fit inside `max`, keeping its proportions. */
export function fitWithin(size: Size, max: MaxSize): Size {
  const limit = box(size, max);
  const scale = Math.min(1, limit.width / size.width, limit.height / size.height);
  return {
    width: Math.max(1, Math.round(size.width * scale)),
    height: Math.max(1, Math.round(size.height * scale)),
  };
}

/** Whether the image fills A4 at 300 dpi on at least one side when fitted to it. */
export function printsAtA4(size: Size): boolean {
  const limit = box(size, PRINT_MAX_PX);
  return size.width >= limit.width || size.height >= limit.height;
}

/** The file extension for a cover version's type. */
export function coverExtension(type: string): string {
  return type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
}

/** Metadata for uploading a cover version: a new path per revision, so cache it long. */
export function coverUploadMetadata(blob: Blob) {
  return { contentType: blob.type, cacheControl: CACHE_CONTROL };
}

export type CoverVersions = {
  /** At most A4 at 300 dpi; the chosen file itself when it already fits. */
  print: Blob;
  /** At most 1070 × 770 px, WebP where the browser can encode it. */
  web: Blob;
  /** The chosen image's size. */
  size: Size;
};

export async function makeCoverVersions(file: File): Promise<CoverVersions> {
  const bitmap = await createImageBitmap(file);
  try {
    const size = { width: bitmap.width, height: bitmap.height };
    const web = drawScaled(bitmap, fitWithin(size, WEB_MAX_PX));
    // JPEG has no transparency: transparent PNGs stay PNG.
    const transparent = file.type === "image/png" && hasTransparency(web);
    const printSize = fitWithin(size, PRINT_MAX_PX);
    const print = printSize.width === size.width && printSize.height === size.height
      ? file
      : await encode(
        drawScaled(bitmap, printSize),
        transparent ? "image/png" : "image/jpeg",
        JPEG_QUALITY,
      );
    return { print, web: await encodeWeb(web, transparent), size };
  } finally {
    bitmap.close();
  }
}

function canvasOf(size: Size): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Não foi possível processar a imagem.");
  }
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  return [canvas, context];
}

// Halves the image until it is less than twice the target, then draws it at
// the target size: one big downscale in a single step looks jagged.
function drawScaled(source: ImageBitmap, target: Size): HTMLCanvasElement {
  let current: CanvasImageSource = source;
  let size: Size = { width: source.width, height: source.height };
  while (size.width / 2 >= target.width && size.height / 2 >= target.height) {
    const half = { width: Math.round(size.width / 2), height: Math.round(size.height / 2) };
    const [canvas, context] = canvasOf(half);
    context.drawImage(current, 0, 0, half.width, half.height);
    current = canvas;
    size = half;
  }
  const [canvas, context] = canvasOf(target);
  context.drawImage(current, 0, 0, target.width, target.height);
  return canvas;
}

function hasTransparency(canvas: HTMLCanvasElement): boolean {
  const context = canvas.getContext("2d");
  if (!context) {
    return false;
  }
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 255) {
      return true;
    }
  }
  return false;
}

function encode(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error("Não foi possível processar a imagem.")),
      type,
      quality,
    );
  });
}

// Browsers that can't encode WebP (older Safari) return a PNG instead: then
// JPEG, or PNG when the cover has transparency.
async function encodeWeb(canvas: HTMLCanvasElement, transparent: boolean): Promise<Blob> {
  const webp = await encode(canvas, "image/webp", WEB_QUALITY);
  if (webp.type === "image/webp") {
    return webp;
  }
  return transparent ? encode(canvas, "image/png") : encode(canvas, "image/jpeg", JPEG_QUALITY);
}
