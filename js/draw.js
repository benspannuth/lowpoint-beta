// Drawing: the user's frame with the focus overlay, and a pro skeleton at the same moment of the swing.
import { mid, shm, hpm, anm, hdm, wrm, torso } from './analysis.js';

const BONES = [[5, 6], [5, 7], [7, 9], [6, 8], [8, 10], [5, 11], [6, 12], [11, 12], [11, 13], [13, 15], [12, 14], [14, 16]];
export const PHASES = [['address', 'top', 24], ['top', 'impact', 16], ['impact', 'finish', 14]];   // must match tools/build_norms.mjs
const YOU = '#ffffff', PRO = '#4fd0ff', MARK = { fix: '#ff8a70', watch: '#ffc247', good: '#57dba0' };

// user frame -> pro frame at the same point of the swing
export function proIndex(f, kp) {
  let o = 0;
  for (const [a, b, n] of PHASES) { if (f <= kp[b] || b === 'finish') { const x = Math.max(0, Math.min(1, (f - kp[a]) / Math.max(1, kp[b] - kp[a]))); return o + Math.round(x * (n - 1)); } o += n; }
  return o - 1;
}
export const proAt = key => ({ address: 0, top: 23, impact: 39, finish: 53 }[key]);

function bones(ctx, F, X, col, w) {
  ctx.strokeStyle = ctx.fillStyle = col; ctx.lineWidth = w; ctx.lineCap = ctx.lineJoin = 'round'; ctx.setLineDash([]);
  for (const [a, b] of BONES) { ctx.beginPath(); ctx.moveTo(...X(F[a])); ctx.lineTo(...X(F[b])); ctx.stroke(); }
  const h = X(hdm(F)), s = X(shm(F)), hp = X(hpm(F)), R = 0.2 * Math.max(Math.hypot(s[0] - hp[0], s[1] - hp[1]), 1.2 * Math.hypot(X(F[5])[0] - X(F[6])[0], X(F[5])[1] - X(F[6])[1])), L = Math.hypot(h[0] - s[0], h[1] - s[1]);
  if (L > R) { ctx.beginPath(); ctx.moveTo(...s); ctx.lineTo(h[0] + (s[0] - h[0]) * R / L, h[1] + (s[1] - h[1]) * R / L); ctx.stroke(); }
  ctx.beginPath(); ctx.arc(h[0], h[1], R, 0, 7); ctx.stroke();
}

// Reference marks for one check. F = frame now, A = address frame, X = to-canvas mapping.
function marks(ctx, key, overlay, F, A, X, r, H, W, col, ref) {
  const line = (a, b, c, w = 3, dash) => { ctx.setLineDash(dash ? [7 * r, 6 * r] : []); ctx.strokeStyle = c; ctx.lineWidth = w * r; ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke(); ctx.setLineDash([]); };
  const dot = p => { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(p[0], p[1], 7 * r, 0, 7); ctx.fill(); };
  const ext = (h, s) => [h[0] + (s[0] - h[0]) * 1.45, h[1] + (s[1] - h[1]) * 1.45];
  if (overlay === 'spine') { const h0 = X(hpm(A)), s0 = X(shm(A)), h = X(hpm(F)), s = X(shm(F)); line(h0, ext(h0, s0), ref, 3, 1); line(h, ext(h, s), col, 5); dot(h); }
  if (overlay === 'pelvis' || overlay === 'pelvis_lat') { const a = X(hpm(A)), c = X(hpm(F)); line([a[0], a[1] - 110 * r], [a[0], a[1] + 150 * r], ref, 3, 1); line([a[0], c[1]], c, col, 5); dot(c); }
  if (overlay === 'head_lat') { const a = X(hdm(A)), c = X(hdm(F)); line([a[0], a[1] - 60 * r], [a[0], a[1] + 220 * r], ref, 3, 1); line([a[0], c[1]], c, col, 5); dot(c); }
  if (overlay === 'head') { const a = X(hdm(A)), c = X(hdm(F)); line([a[0] - 90 * r, a[1]], [a[0] + 90 * r, a[1]], ref, 3, 1); line([c[0], a[1]], c, col, 5); dot(c); }
  if (overlay === 'hip_rise') { const a = X(hpm(A)), c = X(hpm(F)); line([a[0] - 90 * r, a[1]], [a[0] + 90 * r, a[1]], ref, 3, 1); line([c[0], a[1]], c, col, 5); dot(c); }
  if (overlay === 'stance') { const l = X(F[15]), q = X(F[16]); line(l, q, col, 5); dot(l); dot(q); }
}
function handTrail(ctx, frames, upTo, top, X, r, col, ref) {
  for (let i = 0; i <= upTo; i++) { const p = X(wrm(frames[i])); ctx.fillStyle = i <= top ? ref : col; ctx.beginPath(); ctx.arc(p[0], p[1], 3.5 * r, 0, 7); ctx.fill(); }
}

// Portrait crop around the golfer, so landscape and far-away videos still show a person, not a field.
const W = 480, H = 680;
function frameOf(sw) {
  if (sw._crop) return sw._crop;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; const T = torso(sw.keypoints[sw.kp.address]);
  for (const F of sw.keypoints) for (const p of F) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  x0 -= .35 * T; x1 += .35 * T; y0 -= .45 * T; y1 += .4 * T;
  const h = Math.max(y1 - y0, (x1 - x0) * H / W), w = h * W / H, k = H / h, ox = (x0 + x1 - w) / 2, oy = (y0 + y1 - h) / 2;
  const c = { k, ox, oy, X: p => [(p[0] - ox) * k, (p[1] - oy) * k] }; Object.defineProperty(sw, '_crop', { value: c, enumerable: false }); return c;
}
const blank = cv => { cv.width = W; cv.height = H; const ctx = cv.getContext('2d'); ctx.fillStyle = '#13201a'; ctx.fillRect(0, 0, W, H); return ctx; };
// pro units -> the user's canvas: same size, same feet position, same direction
function proMap(sw) { const c = frameOf(sw), A = sw.keypoints[sw.kp.address], T = torso(A) * c.k / 100, o = c.X(anm(A)); return p => [o[0] + sw.facing * p[0] * T, o[1] + p[1] * T]; }

export function drawUser(cv, sw, image, f, { grade, overlay, pro, bold = 1 } = {}) {
  const ctx = blank(cv), { k, ox, oy, X } = frameOf(sw), r = 0.9 * bold, sp = sw.sprite; f = Math.max(0, Math.min(sw.keypoints.length - 1, f));
  if (image) {
    const s = sp.tile_w / sw.frame_w, sx = Math.max(0, ox), sy = Math.max(0, oy), ex = Math.min(sw.frame_w, ox + W / k), ey = Math.min(sw.frame_h, oy + H / k);
    ctx.drawImage(image, (f % sp.cols) * sp.tile_w + sx * s, Math.floor(f / sp.cols) * sp.tile_h + sy * s, (ex - sx) * s, (ey - sy) * s, (sx - ox) * k, (sy - oy) * k, (ex - sx) * k, (ey - sy) * k);
    if (pro) { ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(0, 0, W, H); }
  }
  const F = sw.keypoints[f], A = sw.keypoints[sw.kp.address], col = grade ? MARK[grade.status] || YOU : YOU;
  if (pro) bones(ctx, pro.frames[proIndex(f, sw.kp)], proMap(sw), PRO, 5 * bold);
  bones(ctx, F, X, image ? 'rgba(255,255,255,.8)' : YOU, (image ? 3 : 5) * bold);
  if (grade && overlay) { if (overlay === 'hands') handTrail(ctx, sw.keypoints, Math.min(f, sw.kp.impact), sw.kp.top, X, r, col, '#c8d4ce'); else marks(ctx, grade.key, overlay, F, A, X, r, H, W, col, '#c8d4ce'); }
}
export function drawProLike(cv, sw, pro, i, { key, overlay } = {}) {
  const ctx = blank(cv), X = proMap(sw); bones(ctx, pro.frames[i], X, PRO, 5);
  if (overlay === 'hands') handTrail(ctx, pro.frames, Math.min(i, 39), 23, X, .9, MARK.good, '#c8d4ce'); else if (overlay) marks(ctx, key, overlay, pro.frames[i], pro.frames[0], X, .9, H, W, MARK.good, '#c8d4ce');
}

// A pro on a plain background (used for the filming guide).
export function drawPro(cv, pro, i) {
  const ctx = cv.getContext('2d'), w = cv.width = 480, h = cv.height = 560, F = pro.frames[i]; ctx.fillStyle = '#13201a'; ctx.fillRect(0, 0, w, h);
  const T = h * 0.8 / Math.max(...F.map(p => -p[1])) * .95, cx = (Math.min(...F.map(p => p[0])) + Math.max(...F.map(p => p[0]))) / 2;
  ctx.strokeStyle = 'rgba(255,255,255,.2)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(30, h * .93); ctx.lineTo(w - 30, h * .93); ctx.stroke();
  bones(ctx, F, p => [w / 2 + (p[0] - cx) * T, h * .91 + p[1] * T], PRO, 7);
}

// Seconds -> position in a pro's frames, at about 0.4x speed with a short hold at both ends. Loops.
export function proMoment(pro, t) {
  const m = pro.metrics || {}, k = 2.5, legs = [[0, 0, .7], [0, 23, (m.backswing_s || .8) * k], [23, 39, (m.downswing_s || .27) * k], [39, 53, .5 * k], [53, 53, 1]];
  t %= legs.reduce((a, l) => a + l[2], 0);
  for (const [a, b, d] of legs) { if (t < d) return a + (b - a) * t / d; t -= d; }
  return 53;
}
// One moment of a pro's swing, framed on the whole swing so the picture holds still.
export function drawProMoment(cv, pro, x) {
  const ctx = blank(cv), i = Math.floor(x), q = x - i, A = pro.frames[i], B = pro.frames[Math.min(pro.frames.length - 1, i + 1)], all = pro.frames.flat();
  const xs = all.map(p => p[0]), ys = all.map(p => p[1]), x0 = Math.min(...xs) - 25, x1 = Math.max(...xs) + 25, y0 = Math.min(...ys) - 30, y1 = Math.max(...ys) + 25, k = Math.min(W / (x1 - x0), H / (y1 - y0));
  bones(ctx, A.map((p, j) => [p[0] + (B[j][0] - p[0]) * q, p[1] + (B[j][1] - p[1]) * q]), p => [W / 2 + (p[0] - (x0 + x1) / 2) * k, H / 2 + (p[1] - (y0 + y1) / 2) * k], PRO, 6);
}
