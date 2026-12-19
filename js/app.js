import { coach, grade, rankFaults, maybes, byRoom, isSoft, ruleFor, normFor, clubGroup, NEED, OF } from './analysis.js';
import { allSwings, saveSwing, deleteSwing, clearAll, newId } from './store.js';
import { loadPose, openVideo, scan, processSwing } from './process.js';
import { drawUser, drawPro, drawProLike, drawProMoment, proMoment, proIndex, proAt } from './draw.js';

const CLUBS = ['Driver', '3 wood', '5 wood', 'Hybrid', '4 iron', '5 iron', '6 iron', '7 iron', '8 iron', '9 iron', 'Pitching wedge', 'Sand wedge'];
const KPOS = [['address', 'Address'], ['top', 'Top'], ['impact', 'Impact'], ['finish', 'Follow-through']];
const VIEW = { dtl: 'down the line', faceon: 'face-on' };
const S = { page: 'home', swings: [], norms: null, pros: [], sample: null, sel: null, jobs: [], notes: [], failed: null, waitView: 'dtl', frame: 0, playing: false, mode: 'side', pro: null, check: null, confirm: null, waitPaused: matchMedia('(prefers-reduced-motion:reduce)').matches };
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ls = { get: k => { try { return localStorage.getItem('lpb-' + k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem('lpb-' + k, v); } catch {} } };
const cur = () => S.sel === 'sample' ? S.sample : S.swings.find(s => s.id === S.sel);
const when = t => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
// "9° lower", "1.2 in forward": direction in words, never a bare sign
const num = (v, key) => {
  if (v == null) return '–'; const { unit: u, words: w } = ruleFor(key), x = w ? Math.abs(v) : v;
  const t = u === 'in' ? `${(+x).toFixed(1)} in` : u === '°' ? `${Math.round(x)}°` : u === '×' ? `${(+x).toFixed(2)}× shoulder width` : `${(+x).toFixed(1)} to 1`;
  return w && parseFloat(t) ? `${t} ${w[v < 0 ? 0 : 1]}` : t;
};
const range = g => g.pro ? `${num(g.pro[0], g.key)} to ${num(g.pro[2], g.key)}` : '';

/* ---------- data */
const regrade = s => s.metrics ? { ...s, grades: grade(s.metrics, s.view, s.club, S.norms) } : s;
async function refresh() {
  try { S.swings = (await allSwings()).filter(s => s.keypoints && s.metrics).map(regrade).sort((a, b) => a.created - b.created); }
  catch { S.noStore = true; }                       // private mode or blocked storage: swings last for this visit only
}
const series = sw => S.swings.filter(s => s.view === sw.view && clubGroup(s.club) === clubGroup(sw.club) && s.created <= sw.created);
// The state of coaching as of this swing: the one focus, today's ranking, and what's parked.
function report(sw) {
  const list = sw.sample ? [sw] : series(sw), state = coach(list), seen = {};
  for (const s of list.slice(0, -1)) for (const g of s.grades) if (g.side) seen[g.key + g.side] = (seen[g.key + g.side] || 0) + 1;
  const ranked = rankFaults(sw.grades, seen, isSoft(sw)), maybe = maybes(sw.grades, seen, isSoft(sw)), f = state.focus, today = f && sw.grades.find(g => g.key === f.key);
  const focus = f && { ...f, rule: ruleFor(f.key), text: ruleFor(f.key)[f.side], today, started: f.since === sw.id, good: f.log.slice(-OF).filter(x => x.good).length, recent: f.log.slice(-OF), also: (ranked.find(r => r.key === f.key) || {}).alsoHelps || [] };
  const justDone = state.done.find(d => d.log[d.log.length - 1].id === sw.id);
  const room = [...ranked, ...maybe.map(m => ({ ...m, maybe: true }))].sort(byRoom);
  return { focus, justDone, ranked, room, maybe: maybe.filter(r => !(f && r.key === f.key)), parked: ranked.filter(r => !(f && r.key === f.key)) };
}

/* ---------- analysing */
// Videos are analysed one after another while the rest of the app stays usable. S.jobs[0] is the one running.
// S.notes holds results that finished while the person was looking at something else.
function start(file, club = ls.get('club') || '7 iron') {
  if (!file) return;
  S.jobs.push({ file, club, text: 'Opening your video…', p: 0, ctl: new AbortController() });
  S.failed = null; go('job'); pump();
}
let pumping = false;
async function pump() {
  if (pumping) return; pumping = true;
  while (S.jobs.length) {
    const job = S.jobs[0], result = await run(job); S.jobs.shift();
    const waiting = S.page === 'job';
    if (!result) { if (waiting) go(S.jobs.length ? 'job' : 'home'); }        // cancelled
    else if (waiting) show(result); else S.notes.push(result);               // never pull someone off the page they are reading
    status();
  }
  pumping = false;
}
function show(n) { S.notes = S.notes.filter(x => x !== n); if (n.error) { S.failed = n; go('failed'); } else { S.found = n.found; open(n.id); } }
async function run(job) {
  const { file, club, ctl } = job; let wake = null, v = null;
  const set = (text, p) => { job.text = text; job.p = Math.max(job.p, p); progress(job); };
  try {
    try { wake = await navigator.wakeLock?.request('screen'); } catch {}
    v = await openVideo(file, $('#workers'));
    set('Loading the body tracker (about 16 MB the first time)…', 0.02); await loadPose();
    const found = (await scan(v.video, f => set('Finding your swing…', 0.05 + f * 0.35), ctl.signal)).slice(-3), made = [], refused = [];
    for (let i = 0; i < found.length; i++) {
      const rec = await processSwing(v.video, found[i], { club, norms: S.norms, signal: ctl.signal, onProgress: f => set(found.length > 1 ? `Measuring swing ${i + 1} of ${found.length}…` : 'Measuring your swing…', 0.4 + 0.6 * (i + f) / found.length) });
      if (!rec.quality.ok) { refused.push(rec.quality.refuse); continue; }
      rec.id = newId(); rec.created = Date.now() + i; made.push(rec);
      try { await saveSwing(rec); } catch { S.noStore = true; }
    }
    if (!made.length) return { file, club, error: 'We couldn’t judge this swing fairly, so we didn’t.', reasons: [...new Set(refused.flat())] };
    S.swings.push(...made.map(regrade));
    return { club, id: made[made.length - 1].id, found: made.length };
  } catch (e) {
    if (ctl.signal.aborted) return null;
    console.error(e); return { file, club, error: e && e.friendly ? e.message : 'Something went wrong while reading this video. Try again, or try a shorter clip.' };
  } finally { if (v) v.close(); try { wake && wake.release(); } catch {} }
}
const pct = j => Math.round(j.p * 100) + '%';
function progress(j) {
  for (const [sel, val] of [['#jtext', j.text], ['#st-pct', pct(j)]]) { const e = $(sel); if (e && e.textContent !== val) e.textContent = val; }
  for (const sel of ['#jbar', '#st-bar']) { const e = $(sel); if (e) e.style.width = pct(j); }
}
// The strip under the header: what is still processing, and what is ready.
function status() {
  const j = S.jobs[0], more = S.jobs.length - 1; S.notes = S.notes.filter(n => n.error || S.swings.some(s => s.id === n.id));
  $('#status-done').innerHTML = S.notes.map((n, i) => `<button class="strip ${n.error ? 'bad' : 'ready'}" data-note="${i}"><span>${n.error ? `We couldn’t use your ${esc(n.club)} video` : `Your ${esc(n.club)} swing is ready`}</span><b>${n.error ? 'See why' : 'See it'}</b></button>`).join('');
  $('#status-job').innerHTML = j && S.page !== 'job' ? `<button class="strip" id="st-open"><span>Processing your ${esc(j.club)} swing${more ? ` (${more} more waiting)` : ''}</span><b id="st-pct">${pct(j)}</b><i class="progress"><i id="st-bar" style="width:${pct(j)}"></i></i></button>` : '';
  $$('[data-note]').forEach(b => b.onclick = () => show(S.notes[+b.dataset.note])); on('#st-open', 'onclick', () => go('job'));
}

/* ---------- pages */
const clubSelect = (id, val) => `<select id="${id}">${CLUBS.map(c => `<option ${c === val ? 'selected' : ''}>${c}</option>`).join('')}</select>`;
// Every place you can upload from asks for the club first.
const uploadPanel = (title, label = 'Upload a swing') => `<section class="panel">${title ? `<h2>${title}</h2>` : ''}
    <label for="club">Which club?</label>${clubSelect('club', ls.get('club') || '7 iron')}
    <button class="btn primary" id="pick">${label}</button>
    <button class="btn" id="film">Film one now</button>
    <p class="note">Your video stays on this device. It is never uploaded.</p></section>`;
function home() {
  const last = S.swings[S.swings.length - 1], f = last && report(last).focus;
  return `${f ? `<button class="resume" data-open="${last.id}"><span>Working on</span><b>${esc(f.text.fault)}</b><span>${f.good} of the last ${f.recent.length} swings on track</span></button>` : ''}
  <h1>Find the one thing to fix in your swing.</h1>
  <p class="lead">Upload a swing. We measure it, compare it with tour pros, and give you a single thing to work on.</p>
  ${uploadPanel('')}
  <h2>How to film it</h2>
  <div class="views">
    <figure><canvas id="g-dtl"></canvas><figcaption><b>Down the line</b>Behind your hands, pointing at the target. Checks posture and hand path.</figcaption></figure>
    <figure><canvas id="g-fo"></canvas><figcaption><b>Face-on</b>In front of your chest. Checks stance, weight shift and head.</figcaption></figure>
  </div>
  <ul class="tips"><li>Prop the phone at hand height, about 10 feet away. Don’t have someone hold it.</li><li>Keep your whole body in frame, with no one else in shot.</li><li>Stand still for a second, make one full swing, hold your finish.</li><li>Normal speed or slow motion both work. Keep the clip under 45 seconds.</li></ul>
  ${S.sample ? '<button class="btn" id="sample">See an example report</button>' : ''}`;
}
function jobPage() {
  const j = S.jobs[0]; if (!j) return home();
  const w = { club: j.club, view: S.waitView }, p = pro(w), more = S.jobs.length - 1;
  return `<section class="working"><h1>Processing your ${esc(j.club)} swing</h1><p id="jtext">${esc(j.text)}</p><div class="progress" role="progressbar" aria-label="Progress"><i id="jbar" style="width:${pct(j)}"></i></div>
    ${more ? `<p>${more} more video${more > 1 ? 's' : ''} waiting after this one.</p>` : ''}
    <p class="note">You can look around while this runs. Just keep this page open and your phone unlocked.</p>
    <div class="row">${S.swings.length ? '<button class="btn" id="back">See my last report</button>' : S.sample ? '<button class="btn" id="sample">See an example report</button>' : ''}<button class="btn" id="cancel">Cancel</button></div></section>
  ${p ? `<section><div class="tools"><h2>Watch a pro while you wait</h2><select id="wpro" aria-label="Pro to watch">${prosFor(w).map(x => `<option value="${x.id}" ${x.id === p.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
    <div class="stage over"><figure><canvas id="cv-wait"></canvas><figcaption>${esc(p.name)}, ${p.group === 'driver' ? 'driver' : 'iron'}, slowed down</figcaption></figure></div>
    <div class="chips center-row"><button id="wplay">${S.waitPaused ? 'Play' : 'Pause'}</button>${Object.entries(VIEW).map(([k, l]) => `<button data-wview="${k}" aria-pressed="${k === S.waitView}">${l[0].toUpperCase() + l.slice(1)}</button>`).join('')}</div></section>` : ''}
  ${uploadPanel('Got another swing?', 'Add another video')}`;
}
function failedPage() {
  const n = S.failed; if (!n) return home();
  return `<h1>${esc(n.error)}</h1>${n.reasons ? `<ul class="tips">${n.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}<button class="btn" id="retry">Try this one again</button>
    ${uploadPanel('', 'Choose another video')}`;
}
// you against the pro range, on one line
const bar = g => {
  const [a, m, b] = g.pro, pad = (b - a) * .25 || 1, lo = Math.min(a, g.value) - pad, hi = Math.max(b, g.value) + pad, x = v => ((v - lo) / (hi - lo) * 100).toFixed(1);
  return `<div class="gauge" role="img" aria-label="You ${num(g.value, g.key)}, most pros ${range(g)}"><i class="zone" style="left:${x(a)}%;width:${(x(b) - x(a)).toFixed(1)}%"></i><i class="midp" style="left:${x(m)}%"></i><i class="you ${g.status}" style="left:${x(g.value)}%"></i></div>`;
};
const gauge = g => !g || !g.pro || g.value == null ? '' : `${bar(g)}<div class="gaugekey"><span><i class="k ${g.status}"></i>You ${num(g.value, g.key)}</span><span><i class="k zone"></i>Most pros ${range(g)}</span></div>`;
function swingPage() {
  const d = cur(); if (!d) return home();
  const R = report(d), f = R.focus, shown = S.check || (f ? f.key : (R.maybe[0] || {}).key), g = d.grades.find(x => x.key === shown), pros = prosFor(d);
  const other = d.view === 'dtl' ? 'face-on' : 'down the line', good = d.grades.filter(x => x.status === 'good' && ruleFor(x.key).focus), info = d.grades.filter(x => x.status !== 'na' && !ruleFor(x.key).focus), na = d.grades.filter(x => x.status === 'na');
  const held = f && !f.started && f.today && f.today.side !== f.side && f.today.status !== 'na';
  const dots = f ? `<div class="dots" aria-hidden="true">${Array.from({ length: OF }, (_, i) => `<i class="${f.recent[i] ? f.recent[i].good ? 'on' : 'off' : ''}"></i>`).join('')}</div>` : '';
  return `<p class="meta">${d.sample ? 'Example swing · ' : ''}${esc(d.club)} · ${VIEW[d.view]}${d.sample ? '' : ' · ' + when(d.created)}${d.slow > 1 ? ' · slow motion' : ''}</p>
  ${S.found > 1 ? `<p class="banner">We found ${S.found} swings in that video. This is the last one. The others are in My swings.</p>` : ''}
  ${d.quality && d.quality.warn.length ? `<p class="banner">${d.quality.warn.map(esc).join(' ')} Treat this result with a little caution.</p>` : ''}
  ${S.noStore && !d.sample ? '<p class="banner">This browser couldn’t save your swing, so it will disappear when you close the page.</p>' : ''}
  ${R.justDone ? `<p class="banner win">That’s holding: ${esc(ruleFor(R.justDone.key).label.toLowerCase())} was on track in ${NEED} of your last ${OF}. ${f ? 'Time for the next thing.' : ''}</p>` : ''}
  ${f ? `<section class="focus"><h1><span>${f.started ? 'Work on this one thing' : 'Still working on'}</span>${esc(f.text.fault)}</h1>
    ${held ? '<p class="win-line">On track in this swing. Keep going.</p>' : ''}
    <p>${esc(f.rule.why)}</p>${gauge(f.today)}
    <dl><dt>Feel</dt><dd>${esc(f.text.fix)}</dd><dt>Drill</dt><dd>${esc(f.text.drill)}</dd></dl>
    ${f.also.length ? `<p class="note">Fixing this often helps with: ${f.also.map(a => esc(a.toLowerCase())).join(', ')}.</p>` : ''}
    <div class="streak">${dots}<span>${f.good} of ${f.recent.length} on track. Reach ${NEED} of ${OF} and we’ll move you to the next thing.</span></div></section>`
    : R.maybe.length ? `<section class="focus ok"><h1><span>Nothing certain yet. One thing to keep an eye on</span>${esc(ruleFor(R.maybe[0].key)[R.maybe[0].side].fault)}</h1><p>We saw this once, and one reading isn’t enough to send you off to change your swing. Upload another swing from the same angle to confirm it.</p>${gauge(R.maybe[0])}</section>`
    : `<section class="focus ok"><h1><span>Nothing clear to fix from this angle</span>${good.length} checks in the pro range</h1><p>Film one ${other} to check the rest of your swing.</p></section>`}
  ${roomList(R, f)}
  <section><div class="tools"><h2>You and the pros</h2>${pros.length ? `<select id="pro" aria-label="Pro to compare with">${pros.map(p => `<option value="${p.id}" ${p.id === pro(d).id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : ''}</div>
    <div class="stage ${S.mode}"><figure><canvas id="cv-you"></canvas><figcaption>You</figcaption></figure>${pros.length ? `<figure class="p"><canvas id="cv-pro"></canvas><figcaption>${esc(pro(d).name)}</figcaption></figure>` : ''}</div>
    <div class="controls"><button class="btn round" id="play" aria-label="Play or pause">▶</button><input type="range" id="scrub" min="0" max="${d.keypoints.length - 1}" value="${S.frame}" aria-label="Position in swing"></div>
    <div class="chips">${KPOS.map(([k, l]) => `<button data-kp="${k}">${l}</button>`).join('')}${pros.length ? `<button id="mode" class="alt">${S.mode === 'side' ? 'Overlay pro on me' : 'Side by side'}</button>` : ''}</div>
    ${g && g.value != null && pros.length ? `<p class="compare"><b>${esc(g.label)}</b> You ${num(g.value, g.key)} · ${esc(pro(d).name)} ${num(pro(d).metrics[g.key], g.key)} · most pros ${range(g)}</p>${g.side && !(f && f.key === g.key) && ruleFor(g.key)[g.side]?.fix ? `<dl><dt>Feel</dt><dd>${esc(ruleFor(g.key)[g.side].fix)}</dd><dt>Drill</dt><dd>${esc(ruleFor(g.key)[g.side].drill)}</dd></dl>` : ''}` : ''}</section>
  ${good.length ? `<details><summary>${good.length} check${good.length > 1 ? 's' : ''} on track</summary><ul>${good.map(x => row(x, x.label)).join('')}</ul></details>` : ''}
  ${info.length || na.length ? `<details><summary>For information</summary><p class="note">One phone camera can’t judge these well enough to coach you on them.</p><ul>${info.map(x => row(x, x.label)).join('')}${na.map(x => `<li><span>${esc(x.label)}</span><span>couldn’t measure</span></li>`).join('')}</ul></details>` : ''}
  ${d.sample ? uploadPanel('Try your own swing') : `<section class="panel"><h2>Was this right?</h2><p class="note">You’re testing a beta. A quick answer helps us tune it.</p>
    <div class="row">${[['yes', 'Yes'], ['partly', 'Partly'], ['no', 'No']].map(([k, l]) => `<button class="btn ${d.verdict === k ? 'on' : ''}" data-verdict="${k}" aria-pressed="${d.verdict === k}">${l}</button>`).join('')}</div>
    <label for="note">What did the ball do? Anything we got wrong?</label><textarea id="note" rows="2">${esc(d.note)}</textarea>
    <button class="btn primary" id="share">Send my feedback</button><p class="note">Shares the numbers and your answer as text. No video or pictures.</p></section>
  ${uploadPanel('Your next swing', 'Upload the next swing')}
  <button class="btn danger" id="del">${S.confirm === d.id ? 'Tap again to delete' : 'Delete this swing'}</button>`}
  <p class="note">Measured from one camera, so distances are estimates. This is not medical advice: stop if a drill hurts.</p>`;
}
// Every recommendation, biggest gap first. Bars share one scale, so their lengths can be compared.
function roomList(R, f) {
  if (!R.room.length) return '';
  const max = Math.max(4, ...R.room.map(x => x.rank));
  const card = (x, i) => {
    const t = ruleFor(x.key)[x.side], isF = f && f.key === x.key;
    return `<li><button data-check="${x.key}" class="${isF ? 'isf' : ''}"><canvas data-mini="${x.key}" aria-hidden="true"></canvas><span class="rt">
      <span class="rh"><b>${i + 1}. ${esc(t.fault)}</b>${isF ? '<em>Your focus</em>' : x.maybe ? '<em class="q">Seen once</em>' : ''}</span>
      <i class="gap"><i class="${x.status}" style="width:${(x.rank / max * 100).toFixed(1)}%"></i></i>
      <span class="rv"><strong>${gapText(x)}</strong> outside the pro range</span><small>You ${num(x.value, x.key)} · most pros ${range(x)}</small></span></button></li>`;
  };
  return `<section class="room"><h2>Where you have the most room to improve</h2><p class="note">Biggest gap first. The bars put inches and degrees on one scale, allowing for how precisely a phone video shows each one. White is you, blue is the pro.</p>
    <ol>${R.room.map(card).join('')}</ol>
    ${R.room.length > 1 ? `<p class="note">Work on ${f ? 'your focus' : 'one'} first and leave the rest for now. Tap any of them to see it up close.</p>` : ''}</section>`;
}
const gapText = x => { const u = ruleFor(x.key).unit; return u === 'in' ? `${x.gap.toFixed(1)} in` : u === '°' ? `${Math.round(x.gap)}°` : u === '×' ? `${x.gap.toFixed(2)}× shoulder width` : x.gap.toFixed(1); };
const row = (x, name) => `<li><button class="linkish" data-check="${x.key}">${esc(name)}</button><span>${num(x.value, x.key)}<small> pros ${range(x)}</small></span>${x.pro ? `<div class="mini">${bar(x)}</div>` : ''}</li>`;
function historyPage() {
  return `<h1>My swings</h1>${S.swings.length ? `<ul class="list">${[...S.swings].reverse().map(s => { const f = report(s).focus; return `<li><button data-open="${s.id}"><img alt="" src="${esc(s.thumb)}"><span><b>${esc(s.club)}</b> ${VIEW[s.view]}<small>${when(s.created)}</small><small>${f ? esc(f.text.fault) : 'Nothing clear to fix'}</small></span></button></li>`; }).join('')}</ul>
    <button class="btn danger" id="wipe">${S.confirm === 'all' ? 'Tap again to delete everything' : 'Delete all my swings'}</button>` : `<p>No swings yet. Upload one and it will show up here.</p>${uploadPanel('')}`}
    <p class="note">Swings, including still pictures of you, are stored only in this browser.</p>
    <p class="note">Pro ranges are measured from swings in the GolfDB research dataset (McNally et al., 2019, CC BY-NC 4.0). Body tracking by MediaPipe (Apache 2.0). The pros shown are not affiliated with this site and don’t endorse it.</p>`;
}

/* ---------- drawing */
function prosFor(d) { const g = /driver|wood/.test(clubGroup(d.club)) ? 'driver' : 'iron', a = S.pros.filter(p => p.view === d.view); const m = a.filter(p => p.group === g); return m.length ? m : a; }
const pro = d => { const a = prosFor(d); return a.find(p => p.id === S.pro) || a.find(p => p.name === ls.get('pro')) || a[0]; };
const images = new Map();
async function image(d) {
  if (!d.sprite || !d.sprite.blob) return null;
  if (!images.has(d.id)) {   // keep one in memory; swap without awaiting, since two drawings can ask at once
    const old = [...images.values()]; images.clear(); images.set(d.id, createImageBitmap(d.sprite.blob).catch(() => null));
    for (const v of old) v.then(im => im?.close());
  }
  return images.get(d.id);
}
let paintId = 0;
async function paint() {
  const d = cur(); if (S.page !== 'swing' || !d) return; const id = ++paintId, im = await image(d); if (id !== paintId || !$('#cv-you')) return;
  const R = S._focusKey, key = S.check || R, g = d.grades.find(x => x.key === key), r = key && ruleFor(key), p = prosFor(d).length ? pro(d) : null;
  drawUser($('#cv-you'), d, im, S.frame, { grade: g, overlay: r && r.overlay, pro: S.mode === 'over' ? p : null });
  if (p && $('#cv-pro')) drawProLike($('#cv-pro'), d, p, proIndex(S.frame, d.kp), { key, overlay: r && r.overlay });
  $('#scrub').value = S.frame; $$('[data-kp]').forEach(b => b.setAttribute('aria-pressed', d.kp[b.dataset.kp] === S.frame));
}
async function paintMinis() {
  const d = cur(); if (!d) return; const im = await image(d), p = prosFor(d).length ? pro(d) : null; if (cur() !== d) return;
  for (const c of $$('[data-mini]')) { const k = c.dataset.mini, q = ruleFor(k); drawUser(c, d, im, d.kp[q.at], { grade: d.grades.find(g => g.key === k), overlay: q.overlay, pro: p, bold: 2 }); }
}
let raf = 0, t0 = 0;
function play(on) { S.playing = on; cancelAnimationFrame(raf); const b = $('#play'); if (b) b.textContent = on ? '❚❚' : '▶'; if (on) { t0 = 0; raf = requestAnimationFrame(tick); } }
function tick(t) { const d = cur(); if (!S.playing || !d || S.page !== 'swing') return; if (!t0) t0 = t; if (t - t0 > 1000 / (d.fps * 0.3)) { t0 = t; S.frame = (S.frame + 1) % d.keypoints.length; paint(); } raf = requestAnimationFrame(tick); }

// The pro on the waiting screen: timed by the clock, so it stays at the right speed while frames are being measured.
let wraf = 0, wt = 0, wlast = 0;
function waitLoop(t) {
  const cv = $('#cv-wait'), j = S.jobs[0]; if (!cv || !j) return;
  if (!S.waitPaused) wt += Math.min(250, t - (wlast || t)) / 1000; wlast = t;
  const p = pro({ club: j.club, view: S.waitView }); drawProMoment(cv, p, proMoment(p, wt)); if (!S.waitPaused) wraf = requestAnimationFrame(waitLoop);
}
function startWait() { cancelAnimationFrame(wraf); wlast = 0; wraf = requestAnimationFrame(waitLoop); }

/* ---------- navigation */
function open(id) { play(false); S.sel = id; S.page = 'swing'; S.check = null; S.confirm = null; const d = cur(); if (d) { const R = report(d), f = R.focus || R.maybe[0]; S.frame = d.kp[f ? ruleFor(f.key).at : 'impact']; } render(); scrollTo(0, 0); }
function go(p) { play(false); S.page = p; S.confirm = null; S.found = 0; render(); scrollTo(0, 0); }
function summary(d) {
  const R = report(d), f = R.focus;
  return [`Lowpoint beta feedback`, `${d.club}, ${VIEW[d.view]}${d.slow > 1 ? `, slow motion ${d.slow}x` : ''}, tracking ${d.quality.level}`, `Focus: ${f ? f.text.fault : 'none'}`, R.maybe.length ? `Unconfirmed: ${R.maybe.map(m => ruleFor(m.key)[m.side].fault).join(', ')}` : '', `Was it right? ${d.verdict || 'not answered'}`, d.note ? `Note: ${d.note}` : '', '',
    'Room to improve, biggest first:', ...R.room.map((x, i) => `${i + 1}. ${ruleFor(x.key)[x.side].fault}: ${gapText(x)} outside pro range${x.maybe ? ' (seen once)' : ''}`), '',
    ...d.grades.map(g => `${g.label}: ${num(g.value, g.key)} (pros ${range(g) || 'n/a'}) ${g.status}`), '', `Browser: ${navigator.userAgent}`].join('\n');
}
async function share(d) {
  const text = summary(d);
  try { if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'Lowpoint beta feedback', text }); else { await navigator.clipboard.writeText(text); toast('Copied. Paste it into a message to the person who invited you.'); } }
  catch (e) { if (e.name !== 'AbortError') toast('Sharing didn’t work here. Take a screenshot instead.'); }
}
function toast(m) { const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 4000); }
const on = (sel, ev, fn) => { const e = $(sel); if (e) e[ev] = fn; };
function keepNote(d) { const n = $('#note'); if (n && d) d.note = n.value.trim(); }

function render() {
  const d = cur(); const R0 = S.page === 'swing' && d ? report(d) : null; S._focusKey = R0 ? (R0.focus || R0.maybe[0] || {}).key : null;
  $('#body').className = S.page; $('#body').innerHTML = { home, job: jobPage, failed: failedPage, swing: swingPage, history: historyPage }[S.page]();
  status();
  const choose = id => () => { loadPose().catch(() => {}); $(id).click(); };      // fetch the body tracker while they pick a video
  on('#pick', 'onclick', choose('#in-file')); on('#film', 'onclick', choose('#in-cam')); on('#sample', 'onclick', () => open('sample'));
  on('#club', 'onchange', e => ls.set('club', e.target.value)); on('#cancel', 'onclick', () => { const j = S.jobs[0]; if (j) { j.ctl.abort(); $('#jtext').textContent = 'Cancelling…'; } }); on('#retry', 'onclick', () => start(S.failed.file, S.failed.club));
  $$('[data-open]').forEach(b => b.onclick = () => open(b.dataset.open));
  on('#wipe', 'onclick', async () => { if (S.confirm !== 'all') { S.confirm = 'all'; return render(); } await clearAll().catch(() => {}); images.clear(); S.swings = []; S.confirm = null; render(); });
  on('#back', 'onclick', () => { S.found = 0; open(S.swings[S.swings.length - 1].id); });
  if (S.page === 'job' && $('#cv-wait')) {
    on('#wpro', 'onchange', e => { S.pro = e.target.value; const p = S.pros.find(x => x.id === S.pro); ls.set('pro', p.name); wt = 0; render(); });
    on('#wplay', 'onclick', () => { S.waitPaused = !S.waitPaused; $('#wplay').textContent = S.waitPaused ? 'Play' : 'Pause'; startWait(); });
    $$('[data-wview]').forEach(b => b.onclick = () => { S.waitView = b.dataset.wview; wt = 0; render(); });
    startWait();
  }
  if (S.page === 'home') for (const [id, view] of [['#g-dtl', 'dtl'], ['#g-fo', 'faceon']]) { const p = S.pros.find(p => p.view === view); if (p) drawPro($(id), p, proAt('address')); }
  if (S.page !== 'swing' || !d) return;
  on('#play', 'onclick', () => play(!S.playing)); on('#scrub', 'oninput', e => { play(false); S.frame = +e.target.value; paint(); });
  $$('[data-kp]').forEach(b => b.onclick = () => { play(false); S.frame = d.kp[b.dataset.kp]; paint(); });
  on('#pro', 'onchange', e => { S.pro = e.target.value; ls.set('pro', pro(d).name); keepNote(d); render(); }); on('#mode', 'onclick', () => { S.mode = S.mode === 'side' ? 'over' : 'side'; keepNote(d); render(); });
  $$('[data-check]').forEach(b => b.onclick = () => { play(false); keepNote(d); S.check = b.dataset.check; S.frame = d.kp[ruleFor(S.check).at]; render(); $('.stage').scrollIntoView({ block: 'center' }); });
  const save = () => { const { grades, ...rest } = d; return saveSwing({ ...rest, grades }).catch(() => {}); };
  $$('[data-verdict]').forEach(b => b.onclick = () => { keepNote(d); d.verdict = b.dataset.verdict; save(); $$('[data-verdict]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); });
  on('#note', 'onchange', () => { keepNote(d); save(); }); on('#share', 'onclick', () => { keepNote(d); save(); share(d); });
  on('#del', 'onclick', async () => { if (S.confirm !== d.id) { S.confirm = d.id; keepNote(d); return render(); } await deleteSwing(d.id).catch(() => {}); S.swings = S.swings.filter(s => s.id !== d.id); go('history'); });
  paint(); paintMinis();
}
$('#go-home').onclick = () => go('home'); $('#go-history').onclick = () => go('history');
for (const id of ['#in-file', '#in-cam']) $(id).onchange = e => { const f = e.target.files[0]; e.target.value = ''; start(f); };
addEventListener('beforeunload', e => { if (S.jobs.length) e.preventDefault(); });

const json = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u); return r.json(); };
(async () => {
  try { [S.norms, S.pros] = await Promise.all([json('data/norms.json'), json('data/pros.json')]); }
  catch { $('#body').innerHTML = '<h1>Couldn’t load the app</h1><p>Check your connection and reload the page.</p>'; return; }
  S.sample = await json('data/sample.json').then(regrade).catch(() => null); await refresh(); render();
})();
