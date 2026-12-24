import { coverCrop, fitText, safeArea, sceneAt, sizeOf, textOn, type StudioDesign } from "./studio-rules";

/** Draws one frame of a design. The same code makes the preview, the download and every video frame, so they always match. */
export type StudioImages = (id: string) => CanvasImageSource & { naturalWidth: number; naturalHeight: number } | null;
type Ctx = CanvasRenderingContext2D;

const ease = (v: number) => 1 - (1 - Math.min(1, Math.max(0, v))) ** 3;

function photo(ctx: Ctx, img: ReturnType<StudioImages>, x: number, y: number, w: number, h: number, zoom: number) {
  if (!img?.naturalWidth) return false;
  const c = coverCrop(img.naturalWidth, img.naturalHeight, w, h, zoom);
  ctx.drawImage(img, c.sx, c.sy, c.sw, c.sh, x, y, w, h);
  return true;
}

/** at = seconds into the scene; null = the finished still. */
export function drawScene(ctx: Ctx, d: StudioDesign, index: number, at: number | null, images: StudioImages, font: string) {
  const { w: W, h: H } = sizeOf(d.size), scene = d.scenes[index] ?? d.scenes[0];
  const still = at === null, t = at ?? 0, u = Math.min(W, H) / 1080, pad = 84 * u, wide = W > H;
  const safe = safeArea(d.size), top = Math.max(pad, H * safe.top), low = Math.max(pad, H * safe.bottom);
  const zoom = still ? 1 : 1 + 0.08 * (t / scene.seconds);
  const img = scene.photoId ? images(scene.photoId) : null;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  // Background, and the box the words go in.
  let ink: string = textOn(d.brand), box = { x: pad, y: top, w: W - pad * 2, h: H - top - low }, bottom = false;
  ctx.fillStyle = d.brand;
  ctx.fillRect(0, 0, W, H);
  if (d.layout === "photo") {
    bottom = true;
    if (photo(ctx, img, 0, 0, W, H, zoom)) {
      const g = ctx.createLinearGradient(0, H * 0.2, 0, H);
      g.addColorStop(0, "rgba(8,12,24,0)"); g.addColorStop(0.5, "rgba(8,12,24,.62)"); g.addColorStop(1, "rgba(8,12,24,.9)");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ink = "#ffffff";
    }
    box = { x: pad, y: H * 0.4, w: wide ? W * 0.62 : W - pad * 2, h: H * 0.6 - low };
  } else if (d.layout === "split") {
    const pw = wide ? W * 0.48 : W, ph = wide ? H : H * 0.48;
    ctx.fillStyle = d.accent; ctx.fillRect(wide ? W - pw : 0, 0, pw, ph);
    photo(ctx, img, wide ? W - pw : 0, 0, pw, ph, zoom);
    box = wide ? { x: pad, y: pad, w: W - pw - pad * 2, h: H - pad * 2 } : { x: pad, y: ph + pad * 0.8, w: W - pad * 2, h: H - ph - pad * 0.8 - Math.max(pad * 0.8, H * safe.bottom) };
  } else {
    if (d.layout === "light") { ctx.fillStyle = "#f8fafc"; ctx.fillRect(0, 0, W, H); ink = "#0f172a"; }
    if (img && wide) { photo(ctx, img, W * 0.56, pad, W * 0.44 - pad, H - pad * 2, zoom); box.w = W * 0.56 - pad * 2; }
    else if (img) { const ph = H * 0.36; photo(ctx, img, pad, H - low - ph, W - pad * 2, ph, zoom); box.h -= ph + pad * 0.6; }
    ctx.fillStyle = d.layout === "light" ? d.brand : d.accent;
    ctx.fillRect(0, 0, 18 * u, H);
  }

  // Logo or brand name: top of the picture, or first line of the words.
  const logo = d.logoId ? images(d.logoId) : null, onTop = d.layout === "photo" || (d.layout === "split" && !wide);
  const markY = onTop ? top : box.y;
  let markH = 0;
  if (logo?.naturalWidth) {
    const k = Math.min(260 * u / logo.naturalWidth, 96 * u / logo.naturalHeight), lw = logo.naturalWidth * k, lh = logo.naturalHeight * k, m = 16 * u;
    // White plate, so a dark or light logo reads on any background.
    ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.roundRect(pad, markY, lw + m * 2, lh + m * 2, 14 * u); ctx.fill();
    ctx.drawImage(logo, pad + m, markY + m, lw, lh);
    markH = lh + m * 2;
  } else if (d.footer.trim()) {
    ctx.font = `700 ${34 * u}px ${font}`;
    const plate = onTop && !!img, tw = Math.min(ctx.measureText(d.footer).width, box.w);
    if (plate) { ctx.fillStyle = "rgba(8,12,24,.55)"; ctx.beginPath(); ctx.roundRect(pad, markY, tw + 40 * u, 62 * u, 14 * u); ctx.fill(); }
    ctx.fillStyle = plate ? "#ffffff" : onTop && d.layout === "split" ? textOn(d.accent) : ink;
    ctx.fillText(d.footer, pad + (plate ? 20 * u : 0), markY + 43 * u, box.w);
    markH = 62 * u;
  }
  if (!onTop && markH) { box.y += markH + 44 * u; box.h -= markH + 44 * u; }

  // Words: sized to fit, then placed as one block.
  const cta = index === d.scenes.length - 1 ? d.cta.trim() : "", ctaH = cta ? 88 * u : 0, gap = 32 * u;
  const room = box.h - (cta ? ctaH + gap * 1.4 : 0), hasSub = !!scene.sub.trim();
  const measure = (weight: number) => (s: string, size: number) => { ctx.font = `${weight} ${size}px ${font}`; return ctx.measureText(s).width; };
  const head = fitText(scene.headline, { w: box.w, h: hasSub ? room * 0.62 : room }, { start: 116 * u, min: 38 * u, lineHeight: 1.1 }, measure(800));
  const headH = head.lines.length * head.size * 1.1;
  const sub = fitText(scene.sub, { w: box.w, h: Math.max(0, room - headH - gap) }, { start: Math.min(46 * u, head.size * 0.62), min: 24 * u, lineHeight: 1.36 }, measure(500));
  const subH = hasSub ? sub.lines.length * sub.size * 1.36 + gap : 0;
  const block = headH + subH + (cta ? ctaH + gap * 1.4 : 0);
  let y = bottom ? box.y + Math.max(0, box.h - block) : box.y + Math.max(0, (box.h - block) / 2);

  const reveal = (delay: number, fn: () => void) => {
    const k = still ? 1 : ease((t - delay) / 0.5);
    ctx.save(); ctx.globalAlpha = k; ctx.translate(0, (1 - k) * 46 * u); fn(); ctx.restore();
  };
  reveal(0.05, () => {
    ctx.fillStyle = ink; ctx.font = `800 ${head.size}px ${font}`;
    head.lines.forEach((l, i) => ctx.fillText(l, box.x, y + head.size * (0.88 + i * 1.1)));
  });
  y += headH;
  if (hasSub) {
    const sy = y + gap;
    reveal(0.3, () => {
      ctx.globalAlpha *= 0.88; ctx.fillStyle = ink; ctx.font = `500 ${sub.size}px ${font}`;
      sub.lines.forEach((l, i) => ctx.fillText(l, box.x, sy + sub.size * (0.98 + i * 1.36)));
    });
    y += subH;
  }
  if (cta) {
    const cy = y + gap * 1.4;
    reveal(0.55, () => {
      const fill = d.layout === "light" ? d.brand : d.accent;
      ctx.font = `700 ${36 * u}px ${font}`;
      const tw = Math.min(ctx.measureText(cta).width, box.w - 80 * u);
      ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(box.x, cy, tw + 80 * u, ctaH, ctaH / 2); ctx.fill();
      ctx.fillStyle = textOn(fill); ctx.fillText(cta, box.x + 40 * u, cy + ctaH / 2 + 13 * u, tw);
    });
  }
  ctx.restore();
}

export function drawAt(ctx: Ctx, d: StudioDesign, seconds: number, images: StudioImages, font: string) {
  const s = sceneAt(d.scenes, seconds);
  drawScene(ctx, d, s.index, s.at, images, font);
}
