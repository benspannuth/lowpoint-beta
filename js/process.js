// Video -> analysed swings. Everything runs in this browser; no frame is ever sent anywhere.
import { MP_IDX, analyse, findSwings, refineSlow } from './analysis.js';

export const MAX_SECONDS = 45, PRE = 2.8, POST = 0.9, FPS = 60;
const err = m => Object.assign(new Error(m), { friendly: true });

let posePromise = null, pending = null;
export function loadPose() {
  if (posePromise) return posePromise;
  posePromise = (async () => {
    if (!window.Pose) await new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = 'vendor/mediapipe/pose/pose.js';
      s.onload = res; s.onerror = () => rej(err('Could not load the body tracker. Check your connection and try again.')); document.head.appendChild(s);
    });
    const pose = new window.Pose({ locateFile: f => `vendor/mediapipe/pose/${f}` });
    pose.setOptions({ modelComplexity: 1, smoothLandmarks: false, enableSegmentation: false, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
    pose.onResults(r => { const p = pending; pending = null; if (p) p(r); });
    await pose.initialize();
    return pose;
  })();
  posePromise.catch(() => { posePromise = null; });
  return posePromise;
}
async function detect(pose, image) {
  let timer;
  const got = new Promise((res, rej) => { pending = res; timer = setTimeout(() => { pending = null; posePromise = null; rej(err('The body tracker stopped responding. Try again, or reload the page.')); }, 30000); });
  try { await Promise.race([pose.send({ image }), got]); return (await got).poseLandmarks || null; } finally { clearTimeout(timer); }
}

export async function openVideo(file, holder) {
  const url = URL.createObjectURL(file), video = document.createElement('video');
  Object.assign(video, { muted: true, playsInline: true, preload: 'auto' });
  video.setAttribute('playsinline', ''); video.setAttribute('muted', '');
  holder.appendChild(video);
  const close = () => { video.removeAttribute('src'); video.load(); video.remove(); URL.revokeObjectURL(url); };
  const cant = 'This browser can’t open that video. iPhone videos (HEVC) need Safari, or set Camera → Formats → Most Compatible.';
  try {
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(err(cant)), 20000);
      video.onloadeddata = () => { clearTimeout(t); res(); }; video.onerror = () => { clearTimeout(t); rej(err(cant)); };
      video.src = url; video.load();
    });
    if (!video.videoWidth || !isFinite(video.duration)) throw err(cant);
    if (video.duration > MAX_SECONDS) throw err(`That video is ${Math.round(video.duration)} seconds long. Trim it to one swing (under ${MAX_SECONDS} seconds) and try again.`);
    if (video.duration < 1) throw err('That video is too short. Include the whole swing, from standing still to the finish.');
  } catch (e) { close(); throw e; }
  return { video, close };
}

const visible = () => document.hidden ? new Promise(r => document.addEventListener('visibilitychange', function f() { if (!document.hidden) { document.removeEventListener('visibilitychange', f); r(); } })) : null;
async function seekOnce(video, t) {
  await visible();
  return new Promise(res => {
    const fin = ok => { clearTimeout(timer); video.removeEventListener('seeked', on); res(ok); };
    const on = () => { if (Math.abs(video.currentTime - t) < 0.06) fin(true); }, timer = setTimeout(() => fin(false), 3000);
    video.addEventListener('seeked', on); video.currentTime = t;
  });
}
async function seek(video, t) { t = Math.max(0, Math.min(video.duration - 0.001, t)); return await seekOnce(video, t) || seekOnce(video, t + 0.002); }

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
const free = c => { c.width = c.height = 0; };

// Quick low-resolution pass over the clip to find the swings.
export async function scan(video, onProgress = () => {}, signal) {
  const pose = await loadPose(), sc = 480 / Math.max(video.videoWidth, video.videoHeight);
  const cv = canvas(Math.round(video.videoWidth * sc), Math.round(video.videoHeight * sc)), ctx = cv.getContext('2d');
  const step = video.duration > 15 ? 1 / 12 : 1 / 15, rows = [];
  for (let t = 0; t < video.duration; t += step) {
    if (signal && signal.aborted) throw err('Cancelled.');
    if (await seek(video, t)) {
      ctx.drawImage(video, 0, 0, cv.width, cv.height);
      const l = await detect(pose, cv);
      if (l) rows.push({ t, wy: (l[15].y + l[16].y) / 2, sy: (l[11].y + l[12].y) / 2, hy: (l[23].y + l[24].y) / 2 });
    }
    onProgress(Math.min(1, t / video.duration));
  }
  free(cv);
  if (rows.length < 8) throw err('No golfer found in this video. Make sure your whole body is in the frame.');
  const found = findSwings(rows);
  if (!found.length) throw err('No full swing found. Film one full swing: stand still over the ball, swing, and hold your finish.');
  return found;
}

// Track one swing frame by frame and analyse it. Returns a record without an id.
export async function processSwing(video, swing, { club, norms, onProgress = () => {}, signal } = {}) {
  const pose = await loadPose(), { t: tHit, slow } = swing;
  const sc = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight)), W = Math.round(video.videoWidth * sc), H = Math.round(video.videoHeight * sc);
  const start = Math.max(0, tHit - PRE * slow), end = Math.min(video.duration, tHit + POST * slow), step = slow / FPS, n = Math.floor((end - start) / step) + 1;
  const cols = 12; let ts = 400 / Math.max(W, H); while (W * ts * cols * (H * ts * Math.ceil(n / cols)) > 9e6) ts *= 0.95;   // stay under iPhone canvas limits
  const tw = Math.round(W * ts), th = Math.round(H * ts), frame = canvas(W, H), fx = frame.getContext('2d'), sheet = canvas(tw * cols, th * Math.ceil(n / cols)), sx = sheet.getContext('2d');
  const K = []; let bad = 0;
  try {
    for (let f = 0; f < n; f++) {
      if (signal && signal.aborted) throw err('Cancelled.');
      const ok = await seek(video, start + f * step); if (!ok) bad++;
      fx.drawImage(video, 0, 0, W, H); sx.drawImage(frame, (f % cols) * tw, Math.floor(f / cols) * th, tw, th);
      const l = ok ? await detect(pose, frame) : null;
      K.push(l ? MP_IDX.map(j => [l[j].x * W, l[j].y * H, l[j].visibility ?? 1]) : null);
      onProgress((f + 1) / n);
    }
    if (bad / n > 0.05) throw err('Your browser couldn’t step through this video reliably. Try a shorter clip, or 1080p instead of 4K.');
    const A = analyse(K, { fps: FPS, impGuess: Math.round((tHit - start) / step), club, norms, W, H });
    const better = A.kp && !swing.refined ? refineSlow(slow, (A.kp.impact - A.kp.top) / FPS) : slow;
    if (better !== slow) return await processSwing(video, { t: start + A.kp.impact * step, slow: better, refined: true }, { club, norms, onProgress, signal });
    const rec = { created: Date.now(), club, slow, fps: FPS, frame_w: W, frame_h: H, view: A.view, quality: A.quality };
    if (!A.quality.ok) return rec;
    // keep just before address .. follow-through
    const a0 = Math.max(0, A.kp.address - 6), a1 = A.kp.finish, count = a1 - a0 + 1, out = canvas(tw * cols, th * Math.ceil(count / cols)), ox = out.getContext('2d');
    for (let k = 0; k < count; k++) { const f = a0 + k; ox.drawImage(sheet, (f % cols) * tw, Math.floor(f / cols) * th, tw, th, (k % cols) * tw, Math.floor(k / cols) * th, tw, th); }
    const blob = await new Promise(r => out.toBlob(r, 'image/jpeg', 0.74)); free(out);
    if (!blob) throw err('Your device ran out of memory. Close other tabs and try again.');
    const tc = canvas(90, Math.round(90 * th / tw)), hit = A.kp.top; tc.getContext('2d').drawImage(sheet, (hit % cols) * tw, Math.floor(hit / cols) * th, tw, th, 0, 0, tc.width, tc.height);
    const cut = a => a.slice(a0, a1 + 1), shift = v => typeof v === 'number' ? v - a0 : v;
    return { ...rec, thumb: tc.toDataURL('image/jpeg', 0.7), sprite: { tile_w: tw, tile_h: th, cols, count, blob }, facing: A.facing, metrics: A.metrics, grades: A.grades,
      kp: Object.fromEntries(Object.entries(A.kp).map(([k, v]) => [k, shift(v)])), series: Object.fromEntries(Object.entries(A.series).map(([k, v]) => [k, cut(v)])),
      keypoints: cut(A.P).map(F => F.slice(0, 17).map(p => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10])) };
  } finally { free(frame); free(sheet); }
}
