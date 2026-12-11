// Magnifies the same pixels the player is touching, including the current
// highlights. Coordinates stay in CSS pixels until we sample the source bitmap.
const MAGNIFICATION = 3;

export function createTableLoupe(sourceCanvas, lensCanvas) {
  const ctx = lensCanvas.getContext('2d');
  let aim = null;
  let frame = null;
  lensCanvas.hidden = true;

  function hide() {
    aim = null;
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    lensCanvas.hidden = true;
  }

  function draw() {
    frame = null;
    if (!aim || !ctx) return;

    const source = sourceCanvas.getBoundingClientRect();
    if (!source.width || !source.height || !sourceCanvas.width || !sourceCanvas.height ||
        aim.x < 0 || aim.x > source.width || aim.y < 0 || aim.y > source.height) {
      hide();
      return;
    }

    lensCanvas.hidden = false;
    const {width, height} = lensCanvas.getBoundingClientRect();
    if (!width || !height) return;
    const dpr = window.devicePixelRatio || 1;
    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));
    if (lensCanvas.width !== pixelWidth) lensCanvas.width = pixelWidth;
    if (lensCanvas.height !== pixelHeight) lensCanvas.height = pixelHeight;
    ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
    ctx.fillStyle = '#111716';
    ctx.fillRect(0, 0, width, height);

    // Clip the sampled rectangle at each edge, keeping the contact centered.
    // Shifting the sample inward would put the reticle on a different square.
    const left = aim.x - width / (2 * MAGNIFICATION);
    const top = aim.y - height / (2 * MAGNIFICATION);
    const x0 = Math.max(0, left);
    const y0 = Math.max(0, top);
    const x1 = Math.min(source.width, left + width / MAGNIFICATION);
    const y1 = Math.min(source.height, top + height / MAGNIFICATION);
    const sx = sourceCanvas.width / source.width;
    const sy = sourceCanvas.height / source.height;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(sourceCanvas,
      x0 * sx, y0 * sy, (x1 - x0) * sx, (y1 - y0) * sy,
      (x0 - left) * MAGNIFICATION, (y0 - top) * MAGNIFICATION,
      (x1 - x0) * MAGNIFICATION, (y1 - y0) * MAGNIFICATION);

    const cx = width / 2, cy = height / 2;
    const arm = Math.min(10, width * .18, height * .18);
    const gap = arm * .4;
    ctx.beginPath();
    ctx.moveTo(cx - arm, cy); ctx.lineTo(cx - gap, cy);
    ctx.moveTo(cx + gap, cy); ctx.lineTo(cx + arm, cy);
    ctx.moveTo(cx, cy - arm); ctx.lineTo(cx, cy - gap);
    ctx.moveTo(cx, cy + gap); ctx.lineTo(cx, cy + arm);
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(13, 17, 15, .95)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = '#fff0c2';
    ctx.lineWidth = 1.3;
    ctx.stroke();
  }

  function refresh() {
    if (aim && ctx && frame === null) frame = requestAnimationFrame(draw);
  }

  function show(point) {
    if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) {
      hide();
      return;
    }
    aim = {x: point.x, y: point.y};
    refresh();
  }

  return {show, hide, refresh};
}
