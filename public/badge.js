// A profile picture with a red band reading BLOCKED BY @THEO along its lower edge, and a banner
// crossed by red tape with the same words. X shows profile pictures as circles, so the band stays
// inside the inscribed circle.
export const size = 800;
const band = 112;
const radius = size / 2 - band / 2;
const label = 'BLOCKED BY @THEO';
const type = 64;
const tracking = 0.07 * type;
const mark = 0.86 * type;
const colors = { red: '#ff2d20', paper: '#f3f0e8', ink: '#0d0d0c', paper2: '#e6e1d4', brick: '#fbf9f3' };

// Spreads items of the given widths along the bottom of a circle so they read left to right.
// `gaps` is one number for every pair of neighbours, or a list with one entry per pair.
// Returns the angle of each item's centre in canvas terms: 0 points right and π/2 points down.
export function arcLayout(widths, r, gaps = 0) {
  const between = widths.slice(1).map((_, i) => (Array.isArray(gaps) ? gaps[i] : gaps));
  const total = [...widths, ...between].reduce((sum, w) => sum + w, 0);
  let along = 0;
  return widths.map((w, i) => {
    const angle = Math.PI / 2 + (total / 2 - along - w / 2) / r;
    along += w + (between[i] ?? 0);
    return angle;
  });
}

// Fills the canvas with the middle of the image at the canvas's proportions.
function cover(ctx, image, width, height) {
  const scale = Math.min(image.naturalWidth / width, image.naturalHeight / height);
  const w = width * scale,
    h = height * scale;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    image,
    (image.naturalWidth - w) / 2,
    (image.naturalHeight - h) / 2,
    w,
    h,
    0,
    0,
    width,
    height,
  );
}

// Stands in for accounts without a profile photo and for the sample previews.
function silhouette(ctx) {
  ctx.fillStyle = colors.paper2;
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = colors.ink;
  ctx.beginPath();
  ctx.arc(size / 2, 0.4 * size, 0.17 * size, 0, 2 * Math.PI);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(size / 2, 0.98 * size, 0.36 * size, 0.36 * size, 0, Math.PI, 2 * Math.PI);
  ctx.fill();
}

// The sign is drawn upright in the current transform, turned by `turn`.
function prohibition(ctx, x, y, turn = 0, r = mark / 2) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turn);
  ctx.fillStyle = colors.paper;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, 2 * Math.PI);
  ctx.fill();
  const ring = 0.7 * r;
  ctx.strokeStyle = colors.red;
  ctx.lineWidth = 0.27 * r;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.arc(0, 0, ring, 0, 2 * Math.PI);
  const d = ring * Math.SQRT1_2;
  ctx.moveTo(-d, -d);
  ctx.lineTo(d, d);
  ctx.stroke();
  ctx.restore();
}

// Draws onto an 800 × 800 canvas. Pass null for `image` to use the silhouette.
export function drawBadge(canvas, image, font = 'Archivo, sans-serif') {
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (image) cover(ctx, image, size, size);
  else silhouette(ctx);

  ctx.font = `800 ${type}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const glyphs = [...label];
  const widths = [mark, ...glyphs.map(g => ctx.measureText(g).width)];
  const gaps = glyphs.map((_, i) => (i === 0 ? 0.32 * type : tracking));
  const angles = arcLayout(widths, radius, gaps);
  const first = angles[0] + widths[0] / 2 / radius,
    last = angles.at(-1) - widths.at(-1) / 2 / radius;

  // A thin ring closes the frame. The band is thicker where the words sit.
  const c = size / 2;
  ctx.strokeStyle = colors.red;
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(c, c, c - 7, 0, 2 * Math.PI);
  ctx.stroke();
  ctx.lineWidth = band;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(c, c, radius, last, first);
  ctx.stroke();

  // The sign stays upright like the letters beside it.
  const at = angles[0];
  prohibition(ctx, c + radius * Math.cos(at), c + radius * Math.sin(at), at - Math.PI / 2);
  ctx.fillStyle = colors.paper;
  glyphs.forEach((glyph, i) => {
    const angle = angles[i + 1];
    ctx.save();
    ctx.translate(c + radius * Math.cos(angle), c + radius * Math.sin(angle));
    ctx.rotate(angle - Math.PI / 2);
    ctx.fillText(glyph, 0, 3);
    ctx.restore();
  });
  return canvas;
}

// X shows the banner at 3:1 and covers its lower left with the profile picture, so the tape
// crosses above that corner.
export const banner = { width: 1500, height: 500 };
const tape = { height: 108, centre: 190, angle: (-6 * Math.PI) / 180, type: 56 };

// Stands in for accounts without a header photo: the running bond from the site's wall.
function brickwork(ctx) {
  const { width, height } = banner;
  const course = 100,
    brick = 250,
    mortar = 6;
  ctx.fillStyle = colors.ink;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = colors.brick;
  for (let row = 0; row * course < height; row++)
    for (let x = row % 2 ? -brick / 2 : 0; x < width; x += brick)
      ctx.fillRect(x + mortar / 2, row * course + mortar / 2, brick - mortar, course - mortar);
}

export function drawBanner(canvas, image, font = 'Archivo, sans-serif') {
  const { width, height } = banner;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (image) cover(ctx, image, width, height);
  else brickwork(ctx);

  ctx.save();
  ctx.translate(width / 2, tape.centre);
  ctx.rotate(tape.angle);
  // Long enough to reach past both corners once turned.
  const length = width * 1.2,
    top = -tape.height / 2;
  ctx.fillStyle = colors.ink;
  ctx.fillRect(-length / 2, top + 12, length, tape.height);
  ctx.fillStyle = colors.red;
  ctx.fillRect(-length / 2, top, length, tape.height);
  ctx.fillStyle = colors.ink;
  ctx.fillRect(-length / 2, top + 11, length, 4);
  ctx.fillRect(-length / 2, -top - 15, length, 4);

  // The words repeat along the tape with a sign between each pair, centred on the middle.
  ctx.font = `800 ${tape.type}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const glyphs = [...label];
  const spacing = 0.07 * tape.type;
  const widths = glyphs.map(g => ctx.measureText(g).width);
  const words = widths.reduce((sum, w) => sum + w, 0) + spacing * (glyphs.length - 1);
  const sign = 0.78 * tape.type,
    gap = 0.5 * tape.type;
  const unit = words + gap + sign + gap;
  for (let start = -words / 2 - Math.ceil(length / 2 / unit) * unit; start < length / 2; start += unit) {
    let x = start;
    glyphs.forEach((glyph, i) => {
      ctx.fillText(glyph, x + widths[i] / 2, 3);
      x += widths[i] + spacing;
    });
    prohibition(ctx, start + words + gap + sign / 2, 0, 0, sign / 2);
  }
  ctx.restore();
  return canvas;
}
