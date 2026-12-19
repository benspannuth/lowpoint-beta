// Swing analysis: key positions, measurements, quality gates, grading against measured pro ranges, and choosing ONE focus.
// Pure functions, no DOM: runs in the browser, in Node tests and in tools/build_norms.mjs, so pros and users are measured identically.
// Keypoints per frame: COCO-17 order, then heels and toes: [x, y, confidence] in pixels.
import { RULES, CAUSES, ruleFor } from './rules.js';
export { RULES, CAUSES, ruleFor };

export const TORSO_IN = 19;      // assumed shoulder-mid to hip-mid length; inches are estimates
const LSH = 5, RSH = 6, LEL = 7, REL = 8, LWR = 9, RWR = 10, LHIP = 11, RHIP = 12, LKN = 13, RKN = 14, LAN = 15, RAN = 16, LHEEL = 17, RHEEL = 18, LTOE = 19, RTOE = 20;
const HEAD = [0, 1, 2, 3, 4];
export const MP_IDX = [0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];   // MediaPipe 33 -> ours

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const median = a => { if (!a.length) return null; const s = [...a].sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const deg = r => r * 180 / Math.PI;
const rnd = (v, k) => v == null || !isFinite(v) ? null : Math.round(v * k) / k;
const r1 = v => rnd(v, 10), r2 = v => rnd(v, 100);
export const mid = (F, ...idx) => { let x = 0, y = 0; for (const i of idx) { x += F[i][0]; y += F[i][1]; } return [x / idx.length, y / idx.length]; };
export const shm = F => mid(F, LSH, RSH), hpm = F => mid(F, LHIP, RHIP), anm = F => mid(F, LAN, RAN), wrm = F => mid(F, LWR, RWR), hdm = F => mid(F, ...HEAD);
export const torso = F => dist(shm(F), hpm(F));
const angle = (a, b, c) => {
  const u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]];
  return deg(Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v) + 1e-9)))));
};
export function smooth(a, k = 3) {
  const h = k >> 1, n = a.length;
  return a.map((_, i) => { let s = 0; for (let j = -h; j <= h; j++) s += a[Math.min(n - 1, Math.max(0, i + j))]; return s / (2 * h + 1); });
}

export function fillGaps(K) {
  const n = K.length, ok = K.map(k => !!k), out = K.map(k => k ? k.map(p => p.slice()) : null);
  if (!ok.some(Boolean)) return null;
  for (let f = 0; f < n; f++) if (!ok[f]) {
    let a = f - 1; while (a >= 0 && !ok[a]) a--;
    let b = f + 1; while (b < n && !ok[b]) b++;
    const src = a < 0 ? b : a, t = a < 0 || b >= n ? 0 : (f - a) / (b - a);
    out[f] = K[src].map((p, j) => p.map((v, c) => t ? v + (K[b][j][c] - v) * t : v));
  }
  return out;
}

// fps is REAL frames per second (slow motion already undone). impGuess = frame index where the strike is expected.
export function keyPositions(P, fps, impGuess) {
  const n = P.length, s = x => Math.max(1, Math.round(x * fps)), T = median(P.map(torso)) || 1;
  const wr = P.map(wrm), wy = smooth(wr.map(p => p[1]), 3);
  const vy = wy.map((_, i) => wy[Math.min(n - 1, i + 1)] - wy[Math.max(0, i - 1)]);
  let fast = Math.max(1, impGuess - s(0.35));
  for (let i = fast; i < Math.min(n, impGuess + s(0.2)); i++) if (vy[i] > vy[fast]) fast = i;
  // top: middle of the plateau where the hands are highest before the fast part of the downswing
  const s0 = Math.max(0, fast - s(0.6)); let mn = Infinity;
  for (let i = s0; i <= fast; i++) mn = Math.min(mn, wy[i]);
  const pl = []; for (let i = s0; i <= fast; i++) if (wy[i] <= mn + 0.04 * T) pl.push(i);
  const top = Math.round(median(pl));
  let impact = fast; for (let i = fast; i < Math.min(n, fast + s(0.17)); i++) if (wy[i] > wy[impact]) impact = i;
  // address: last moment before the top when the hands were low and still
  const sp = smooth(wr.map((_, i) => dist(wr[Math.min(n - 1, i + 1)], wr[Math.max(0, i - 1)]) * fps / 2 / T), 3);   // torso lengths per second
  const low = hpm(P[top])[1] - 0.25 * T, w = s(0.12); let takeaway = null, run = 0;
  for (let i = top - s(0.3); i >= 0; i--) { run = sp[i] < 0.45 && wy[i] > low ? run + 1 : 0; if (run >= w) { takeaway = i + w - 1; break; } }
  const still = takeaway != null;
  if (!still) { takeaway = 0; for (let i = 0; i < Math.max(1, top - s(0.3)); i++) if (wy[i] >= wy[takeaway]) takeaway = i; }
  const address = Math.max(0, takeaway - Math.round(0.06 * fps)), finish = Math.min(n - 1, impact + s(0.5));
  return { address, takeaway, top, impact, finish, still };
}

// Shoulders look narrow from behind and wide from the front. In between = the camera is at an angle we can't grade.
export const viewRatio = (P, a) => median([0, 1, 2, 3, 4].map(d => P[Math.max(0, a - d)]).map(F => Math.abs(F[LSH][0] - F[RSH][0]) / torso(F)));
export const VIEW_DTL_MAX = 0.45, VIEW_FO_MIN = 0.55;
export function detectView(P, a) { const r = viewRatio(P, a); return r <= VIEW_DTL_MAX ? 'dtl' : r >= VIEW_FO_MIN ? 'faceon' : 'angled'; }

export const clubGroup = c => /driver/i.test(c || '') ? 'driver' : /wood/i.test(c || '') ? 'wood' : /wedge|°/i.test(c || '') ? 'wedge' : 'iron';

// +1 = ball on image right. The hands hang toward the ball, so hands vs ankles gives the side.
export function facingDTL(F) {
  const h = wrm(F)[0] - anm(F)[0], t = (F[LTOE][0] + F[RTOE][0]) - (F[LHEEL][0] + F[RHEEL][0]);
  return Math.abs(h) < 0.1 * torso(F) ? Math.sign(t) || 1 : Math.sign(h);
}

export function measure(P, kp, fps, view) {
  const n = P.length, { address: a, top: t, impact: i } = kp, px = torso(P[a]) / TORSO_IN;
  const at = (fn, f) => median([f - 1, f, f + 1].map(g => fn(P[Math.max(0, Math.min(n - 1, g))])));   // 3-frame median
  const A = fn => at(fn, a), m = {}, series = {};
  const track = (name, fn) => { series[name] = P.map(F => r2(fn(F))); return fn; };
  const hy0 = A(F => hpm(F)[1]), dy0 = A(F => hdm(F)[1]);
  const hipUp = track('hip_rise', F => (hy0 - hpm(F)[1]) / px), headDn = track('head_drop', F => (hdm(F)[1] - dy0) / px);
  m.hip_rise = at(hipUp, i); m.head_drop = at(headDn, i);
  m.backswing_s = (t - kp.takeaway) / fps; m.downswing_s = (i - t) / fps; m.tempo_ratio = m.backswing_s / Math.max(m.downswing_s, 1e-3);
  let facing = 1;
  const hx0 = A(F => hpm(F)[0]), dx0 = A(F => hdm(F)[0]);
  if (view === 'dtl') {
    facing = facingDTL(P[a]);
    const bend = track('bend', F => deg(Math.atan2(facing * (shm(F)[0] - hpm(F)[0]), hpm(F)[1] - shm(F)[1])));
    const hip = track('hip_toward_ball', F => facing * (hpm(F)[0] - hx0) / px), head = track('head_toward_ball', F => facing * (hdm(F)[0] - dx0) / px);
    m.bend_address = A(bend); m.bend_change_top = at(bend, t) - m.bend_address; m.bend_change = at(bend, i) - m.bend_address;
    m.hip_toward_ball = at(hip, i); m.head_toward_ball = at(head, i);
    m.knee_flex_address = A(F => 180 - (angle(F[LHIP], F[LKN], F[LAN]) + angle(F[RHIP], F[RKN], F[RAN])) / 2);
    // Hands coming down vs going back at the same heights, median over a band of heights. null when never crossed.
    const W = P.map(wrm), h0 = W[a][1], hT = W[t][1], d = [];
    const xAt = (y, f0, f1) => {
      for (let f = f0; f < f1; f++) { const p = W[f][1] - y, q = W[f + 1][1] - y; if (p === 0) return W[f][0]; if (p * q < 0) return W[f][0] + (W[f + 1][0] - W[f][0]) * p / (p - q); }
      return null;
    };
    for (const k of [.35, .4, .45, .5, .55]) { const y = h0 + (hT - h0) * k, u = xAt(y, kp.takeaway, t), v = xAt(y, t, i); if (u != null && v != null) d.push(facing * (v - u) / px); }
    m.hand_path = d.length >= 3 ? median(d) : null;
  } else {
    // Target side = the side away from the hands halfway back (more reliable than at the top).
    let q = a; const yq = (wrm(P[a])[1] + wrm(P[t])[1]) / 2; while (q < t && wrm(P[q])[1] > yq) q++;
    facing = Math.sign(hpm(P[a])[0] - wrm(P[q])[0]) || 1;
    const hip = track('pelvis_lat', F => facing * (hpm(F)[0] - hx0) / px), head = track('head_lat', F => facing * (hdm(F)[0] - dx0) / px);
    m.sway_top = -at(hip, t); m.head_sway_top = -at(head, t); m.slide_impact = at(hip, i); m.head_at_impact = at(head, i);
    m.stance_width = A(F => Math.abs(F[LAN][0] - F[RAN][0]) / dist(F[LSH], F[RSH]));
    const lead = facing * (P[a][LSH][0] - P[a][RSH][0]) > 0 ? [LSH, LEL, LWR] : [RSH, REL, RWR];
    m.lead_arm_top = at(F => angle(F[lead[0]], F[lead[1]], F[lead[2]]), t);
  }
  series.hand_height = P.map(F => r2((wrm(P[a])[1] - wrm(F)[1]) / px));
  for (const k in m) m[k] = /_s$|stance|tempo/.test(k) ? r2(m[k]) : r1(m[k]);
  return { metrics: m, series, facing };
}

// ---------------------------------------------------------------- quality gates: refuse rather than guess
export function quality(K, P, kp, fps, view, W, H) {
  const refuse = [], warn = [], n = K.length, a = kp.address, b = Math.min(n - 1, kp.impact + Math.round(.05 * fps));
  let miss = 0, gap = 0, g = 0;
  for (let f = a; f <= b; f++) { if (!K[f]) { miss++; g++; gap = Math.max(gap, g); } else g = 0; }
  if (miss / (b - a + 1) > 0.1 || gap / fps > 0.1) refuse.push('We lost track of your body during the swing. Use brighter light and keep other people out of the frame.');
  if (view === 'angled') refuse.push('The camera is at an angle. Film from directly behind your hands (down the line) or directly facing your chest (face-on).');
  const down = (kp.impact - kp.top) / fps, back = (kp.top - kp.takeaway) / fps;
  if (down < 0.12 || down > 0.6 || back < 0.3 || back > 2.5) refuse.push('We could not find a clear full swing. Film one full swing, starting still over the ball and holding your finish.');
  const T = torso(P[a]);
  if (T < 0.09 * Math.max(W, H)) refuse.push('You are too small in the frame. Move the phone closer so you fill most of the height.');
  const body = [0, LSH, RSH, LHIP, RHIP, LAN, RAN];
  if (['address', 'top', 'impact'].some(k => body.some(j => { const p = P[kp[k]][j]; return p[0] < 0 || p[0] > W || p[1] < 0 || p[1] > H; })))
    refuse.push('Part of your body is out of the frame. Step back so your head and feet are always visible.');
  const drift = k => Math.abs(anm(P[kp[k]])[0] - anm(P[a])[0]) / T;
  if (drift('impact') > 0.35 && drift('top') > 0.25) refuse.push('The camera moved during the swing. Prop the phone up or use a tripod.');
  const vis = median([LSH, RSH, LHIP, RHIP, LAN, RAN, LWR, RWR].map(j => median([a, kp.top, kp.impact].map(f => P[f][j][2]))));
  if (vis < 0.5) refuse.push('Your body was hard to see. Try a plainer background and better light.');
  else if (vis < 0.75) warn.push('Tracking was a little shaky.');
  if (!kp.still) warn.push('You were still moving at the start. Hold still over the ball for a second before you swing.');
  return { ok: !refuse.length, refuse, warn, level: warn.length ? 'medium' : 'high' };
}

// ---------------------------------------------------------------- grading
// norms = { view: { clubGroup | 'all': { key: {p10, p50, p90, golfers} } } }
export function normFor(norms, view, club, key) { const v = norms[view] || {}, g = clubGroup(club); return (v[g] && v[g][key]) || (v.all && v.all[key]) || null; }

export function grade(metrics, view, club, norms) {
  const long = /driver|wood/.test(clubGroup(club));
  return RULES.filter(r => r.view === view || r.view === 'both').map(r => {
    const N = normFor(norms, view, club, r.key), v = metrics[r.key], base = { key: r.key, label: r.label, phase: r.phase, unit: r.unit, value: v ?? null };
    if (!N || v == null) return { ...base, status: 'na', side: null, severity: 0, rank: 0 };
    const side = v < N.p10 ? 'low' : v > N.p90 ? 'high' : null, beyond = side === 'low' ? N.p10 - v : side === 'high' ? v - N.p90 : 0;
    const sev = side && r[side] ? beyond / r.m : 0;            // distance outside the pro range, in measurement margins
    const status = sev <= 1 ? 'good' : sev <= 2 ? 'watch' : 'fix';
    let w = r.w;
    if (r.key === 'slide_impact' && side === 'low' && !long) w += 1;
    if (r.key === 'head_at_impact' && side === 'high' && long) w += 1;
    return { ...base, side: status === 'good' ? null : side, status, severity: r2(sev), rank: status === 'good' || !r.focus ? 0 : r2(w * Math.min(3, sev)), pro: [N.p10, N.p50, N.p90] };
  });
}

// All faults worth coaching, most important first. Effects of a listed fault are folded under their likely cause.
// repeats: how often each fault (key+side) showed up in earlier swings. A clear miss counts straight away; a borderline one, a fragile check
// (`repeat`), or any reading from a swing without a still address (soft) has to show up twice first.
export const confirmed = (g, repeats = {}, soft = false) => (g.status === 'fix' && !ruleFor(g.key).repeat && !soft) || (repeats[g.key + g.side] || 0) >= 1;
export const maybes = (grades, repeats, soft) => grades.filter(g => g.rank > 0 && !confirmed(g, repeats, soft)).sort((x, y) => y.rank - x.rank);
export function rankFaults(grades, repeats = {}, soft = false) {
  const c = grades.filter(g => g.rank > 0 && confirmed(g, repeats, soft)).map(g => ({ ...g, alsoHelps: [] }));
  if (c.some(g => g.status === 'fix' && g.phase !== 'Setup')) for (const g of c) if (g.phase === 'Setup' && g.status === 'watch') g.rank = Math.min(g.rank, 4);
  const drop = new Set();
  for (const [ck, cs, ek, es] of CAUSES) {
    const p = c.find(g => g.key === ck && g.side === cs), q = c.find(g => g.key === ek && g.side === es);
    if (p && q && !drop.has(ck) && !drop.has(ek) && p.rank >= 0.5 * q.rank) { p.rank = r2(p.rank + 0.4 * q.rank); p.alsoHelps.push(ruleFor(ek)[es].fault); drop.add(ek); }
  }
  return c.filter(g => !drop.has(g.key)).sort((x, y) => y.rank - x.rank);
}

// One thing at a time. Replays swings (oldest first; same view and club group). The focus stays put until 4 of the last 5 swings are good.
export const NEED = 4, OF = 5;
export const isSoft = s => !!(s.kp && s.kp.still === false);
export function coach(swings) {
  let cur = null; const done = [], seen = {};
  for (const s of swings) {
    const faults = rankFaults(s.grades, seen, isSoft(s));
    if (cur) {
      const g = s.grades.find(x => x.key === cur.key);
      if (g && g.status !== 'na') cur.log.push({ id: s.id, good: g.side !== cur.side, value: g.value });
      if (cur.log.slice(-OF).filter(x => x.good).length >= NEED) { done.push(cur); cur = null; }
    }
    if (!cur) {
      const f = faults[0];
      if (f) cur = { key: f.key, side: f.side, since: s.id, log: [{ id: s.id, good: false, value: f.value }] };
    }
    for (const g of s.grades) if (g.side) seen[g.key + g.side] = (seen[g.key + g.side] || 0) + 1;
  }
  return { focus: cur, done };
}

// Full analysis. K = raw per-frame keypoints (null where no body was found).
export function analyse(K, { fps, impGuess, club, norms, W, H }) {
  const P = fillGaps(K);
  if (!P) return { quality: { ok: false, refuse: ['No golfer found. Make sure your whole body is in the frame.'], warn: [] } };
  const kp = keyPositions(P, fps, impGuess), view = detectView(P, kp.address), q = quality(K, P, kp, fps, view, W, H);
  if (view === 'angled') return { P, kp, view, quality: q };
  const M = measure(P, kp, fps, view);
  return { P, kp, view, quality: q, ...M, grades: grade(M.metrics, view, club, norms) };
}

// Slow motion factor from how long the hands take from the top to the strike (about 0.27 s at real speed).
function slowFactor(rows, best) {
  const T = rows[best].hy - rows[best].sy; let i = best, lo = best;
  for (; i >= 0; i--) { if (rows[i].wy < rows[lo].wy) lo = i; else if (rows[lo].wy < rows[i].sy + 0.1 * T && rows[i].wy > rows[lo].wy + 0.15 * T) break; }
  let last = lo; for (let j = lo; j < best; j++) if (rows[j].wy <= rows[lo].wy + 0.05 * T) last = j;      // end of the pause at the top
  const d = rows[best].t - rows[last].t;
  return d < 0.43 ? 1 : Math.min(8, 2 ** Math.max(1, Math.round(Math.log2(d / 0.27))));
}

// Find swings in a coarse track: rows {t, wy, sy, hy} = wrist, shoulder and hip height (image y, down is +).
// A swing = hands come up from low, then drop from shoulder height to the hips quickly, then rise again (the rise rules out lowering the club).
// Real speed is tried first, then 2x, 4x and 8x slow motion.
export function findSwings(rows) {
  const T = r => r.hy - r.sy;
  for (const slow of [1, 2, 4, 8]) {
    const out = []; let k = 0;
    while (k < rows.length) {
      let hit = null;
      if (rows[k].wy < rows[k].sy + 0.1 * T(rows[k]))
        for (let j = k + 1; j < rows.length && rows[j].t - rows[k].t <= 0.4 * slow; j++) if (rows[j].wy > rows[j].hy - 0.25 * T(rows[j])) { hit = j; break; }
      if (hit != null) {
        let best = hit; for (let q = hit; q < rows.length && rows[q].t - rows[hit].t < 0.2 * slow; q++) if (rows[q].wy > rows[best].wy) best = q;
        const up = rows.slice(best + 1).some(r => r.t - rows[best].t < 0.7 * slow && r.wy < r.sy + 0.3 * T(r));
        const was = rows.slice(0, k).some(r => rows[k].t - r.t < 3 * slow && r.wy > r.hy - 0.35 * T(r));
        if (up && was) { out.push({ t: rows[best].t, slow: slowFactor(rows, best) }); const end = rows[best].t + 1.2 * slow; while (k < rows.length && rows[k].t < end) k++; continue; }
      }
      k++;
    }
    if (out.length) return out;
  }
  return [];
}
