'use strict';
// Home, day 1 and the frame around every screen. Days 2 to 7 are in days.js.

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const JOG = ['How did the year begin? Think of the first ordinary week.','What did your weekends look like?','What changed as the days got longer?','Who did you spend time with?','What did you start, even in a small way?','What was taking most of your attention at midyear?','Where were you, and did you go anywhere?','What did you do to rest?','What felt new this month?','What did you learn without planning to?','What did you finish or let go?','What is happening right now?'];
const MOODS = ['Stormy','Overcast','Calm','Bright','Radiant'];
const DAYS = [
  ['Year map','22 Dec','Present','Give each month a weather and a few lines.','12 months and 3 surprises'],
  ['Card sort','23 Dec','Present','Sort moments from day 1 into gain, cost or both.','Up to 5 gains and 5 costs'],
  ['Battery','24 Dec','Present','Show what each part of life drains or charges.','An energy map and open loops'],
  ['Then and now','25 Dec','Past','Answer the same questions as your 2023 self and your 2026 self.','3 patterns: keep, revise or retire'],
  ['Values','26 Dec','Bridge','Write about your best possible 2029, then compare your own words in pairs.','3 to 5 values'],
  ['Focus for 2027','27 Dec','Future','Share 100 tokens of effort across what you want to focus on.','Up to 3 commitments'],
  ['The letter','28 Dec','Future','Write from June 2027: what got in the way, and what you will do then.','Your report']
];

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const SVG = 'http://www.w3.org/2000/svg';
function weather(mood) {
  const s = document.createElementNS(SVG, 'svg'), u = document.createElementNS(SVG, 'use');
  s.setAttribute('viewBox', '0 0 48 48'); s.setAttribute('aria-hidden', 'true');
  u.setAttribute('href', '#w' + mood); s.append(u); return s;
}
const params = new URLSearchParams(location.search);
const root = document.documentElement;

/* ---------- state ---------- */
const KEY_PREFS = 'journal:prefs', KEY_ENERGY = 'journal:energy', KEY_PLACE = 'journal:place';
function readJson(key) { try { return JSON.parse(vault.getItem(key)); } catch { return null; } }
function writeJson(key, value) { try { vault.setItem(key, JSON.stringify(value)); return true; } catch { return false; } }

let askConflict = () => {};
const store = createStore({
  storage: vault,
  onStatus: status => renderSaved(status),
  onChange: () => refresh(),
  onConflict: (id, mine, theirs) => askConflict(id, theirs)
});
const lenses = createLenses({storage: vault});
const meter = createMeter({storage: vault});
const backup = createBackup({storage: vault});
const gemini = createGemini({storage: vault, backup, meter});

const monthId = i => '2026-' + String(i + 1).padStart(2, '0');
// energy belongs to the day you are on, and stays on this device
const today = () => new Date().toLocaleDateString('en-CA');
const energyToday = () => { const e = readJson(KEY_ENERGY); return e && e.date === today() ? e : null; };

const data = {months: [], surprises: ['', '', ''], energy: 0, current: Math.min(11, Math.max(0, Number(readJson(KEY_PLACE)) || 0))};
function readData() {
  data.months = MONTHS.map((_, i) => ({mood: 0, note: '', headline: '', auto: false, ...store.get(monthId(i))}));
  const s = store.get('surprises') || {};
  data.surprises = [s.s1 || '', s.s2 || '', s.s3 || ''];
  data.energy = (energyToday() || {}).level || 0;
}
readData();
let prefs = readJson(KEY_PREFS) || {reduce: false, sound: false};

function saveMonth(i) {
  const m = {...data.months[i]};
  if (m.note.trim() === '•') m.note = '';
  if (!store.get(monthId(i)) && !m.mood && !m.note.trim() && !m.headline.trim()) return;   // nothing to keep yet
  store.set(monthId(i), m);
}
function saveSurprises() {
  const [s1, s2, s3] = data.surprises;
  if (!store.get('surprises') && !(s1 + s2 + s3).trim()) return;
  store.set('surprises', {s1, s2, s3});
}

function renderSaved(status) {
  const text = {
    local: 'Kept in this browser only.',
    idle: '',
    pending: 'Kept here. Saving to GitHub shortly.',
    saving: 'Saving…',
    saved: 'Saved to your private repository.',
    offline: `${status.detail} Your text is kept here.`
  }[status.state];
  $('saved').textContent = text ?? status.detail;
  // a saving token GitHub has stopped accepting: back to setup, if the site has only just opened
  if (status.state === 'auth' && opening && !GUEST && !/^#(welcome|setup\/)/.test(location.hash)) location.hash = '#setup/saving';
  $('savedFix').hidden = !['local', 'auth'].includes(status.state);
  $('savedFix').textContent = status.state === 'auth' ? 'Fix in setup' : 'Set up saving';
  if (GUEST) { $('saved').textContent = 'Guest demo. Nothing is saved.'; $('savedFix').hidden = true; }
}

// something changed underneath: another device, another tab, or forgotten keys
function refresh() {
  readData();
  $('suggest').hidden = !gemini.on;
  if (!$('view-home').hidden) { renderSkies(); renderDayCard(); }
  else if (!$('view-day1').hidden) { renderDay1(true); showLens(1); }
  else if (!$('view-day').hidden) renderDay(currentDay);
  else if (!$('view-report').hidden) renderReport();
  paintSkies();
}

/* ---------- motion and sound ---------- */
const systemReduce = matchMedia('(prefers-reduced-motion: reduce)');
const reduced = () => prefs.reduce || systemReduce.matches;
function applyMotion() {
  root.dataset.motion = reduced() ? 'reduce' : 'full';
  $('reduce').checked = reduced();
  $('reduce').disabled = systemReduce.matches;
  $('motionNote').textContent = systemReduce.matches ? 'Already on, from your device setting.' : 'Movement becomes a short fade.';
}
systemReduce.addEventListener('change', applyMotion);
function replay(node, cls) { node.classList.remove(cls); void node.offsetWidth; node.classList.add(cls); }

let audio;
function chime(mood) {
  if (!prefs.sound) return;
  audio = audio || new AudioContext();
  const t = audio.currentTime, osc = audio.createOscillator(), gain = audio.createGain();
  osc.type = 'sine';
  osc.frequency.value = [261.6, 293.7, 329.6, 392, 440][mood - 1] || 220;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(.05, t + .03);
  gain.gain.exponentialRampToValueAtTime(.0001, t + .9);
  osc.connect(gain).connect(audio.destination);
  osc.start(t); osc.stop(t + 1);
}

/* ---------- the time of day: every screen follows the device clock ---------- */
// (?time=day|sunset|night to look at one)
const timeOfDay = () => TIME_SKY[params.get('time')] ? params.get('time') : skyPhase();
const skies = new Map();
function paintSkies() {
  root.dataset.sky = timeOfDay();
  const view = document.querySelector('.view:not([hidden])');
  if (!view) return;
  const canvas = view.querySelector('.cover canvas');
  if (!skies.has(canvas)) skies.set(canvas, createSky(canvas));
  const mood = view.id === 'view-day1' ? data.months[data.current].mood : 0;
  skies.get(canvas).set({phase: root.dataset.sky, mood, still: reduced()});
  if (view.id === 'view-day1') syncSound();
}
const followClock = () => { if (root.dataset.sky !== timeOfDay()) paintSkies(); };
setInterval(followClock, 60000);
document.addEventListener('visibilitychange', followClock);

/* ---------- home: where you are ---------- */
// each day keeps its small drawing (see world.js); the one you are on is marked and open
const KEY_FINISHED = 'journal:finished1';
const painted = () => data.months.filter(m => m.mood).length;
const isDone = n => n === 1 ? painted() === 12 || !!readJson(KEY_FINISHED) : !!(store.get('day' + n) || {}).done;
const here = () => { const i = DAYS.findIndex((_, k) => !isDone(k + 1)); return i < 0 ? 6 : i; };
let chosen = null;
function buildStops() {
  DAYS.forEach(([name, date], i) => {
    const li = el('li'), b = el('button', 'stop'), names = el('span', 'names', name);
    b.type = 'button';
    names.append(el('small', '', `Day ${i + 1} · ${date}`));
    b.append(el('i'), names, el('span', 'tag'));
    b.onclick = () => { if (chosen !== i) { chosen = i; renderDayCard(); replay($('dayCard'), 'swap'); chime(i % 5 + 1); } };
    li.append(b); $('stops').append(li);
  });
}
function renderDayCard() {
  const now = here(), n = painted();
  if (chosen === null) chosen = now;
  const [, , , what, saved] = DAYS[chosen];
  [...$('stops').children].forEach((li, i) => {
    const b = li.querySelector('button'), tag = b.querySelector('.tag'), done = isDone(i + 1);
    li.classList.toggle('here', i === now && !done);
    b.setAttribute('aria-expanded', i === chosen);
    if (i === now && !done) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    tag.textContent = done ? 'Done' : i === now ? 'You are here' : '';
    tag.className = 'tag' + (done ? ' done' : '');
    tag.hidden = !tag.textContent;
  });
  $('stops').children[chosen].append($('dayCard'));
  $('where').textContent = isDone(now + 1) ? 'All seven days are done.' : `You are on day ${now + 1} of 7.`;
  $('dcDo').textContent = what;
  $('dcSaved').textContent = 'You keep: ' + saved + '. About 20 to 30 minutes.';
  $('dcProgress').hidden = chosen !== 0 || !n;
  $('dcBar').style.width = (n / 12 * 100) + '%';
  $('dcCount').textContent = `${n} of 12 months have a weather.`;
  const started = chosen === 0 ? n > 0 : !!store.get('day' + (chosen + 1));
  $('dcOpen').textContent = `${isDone(chosen + 1) ? 'Open' : started ? 'Continue' : 'Start'} day ${chosen + 1}`;
  $('dcOpen').href = '#day' + (chosen + 1);
}
// the twelve weathers: buttons on home, a quiet strip on later covers
function monthStrip(list, press) {
  list.replaceChildren(...data.months.map((m, i) => {
    const li = el('li'), b = el(press ? 'button' : 'span', 'month' + (m.mood ? '' : ' blank')), badge = el('i');
    li.style.setProperty('--i', i);
    if (m.mood) { badge.style.setProperty('--c', `var(--mood${m.mood})`); badge.append(weather(m.mood)); }
    b.append(badge, el('span', '', MONTHS[i][0]));
    const text = `${MONTHS[i]}: ${m.mood ? MOODS[m.mood - 1].toLowerCase() : 'not painted yet'}${m.headline ? '. ' + m.headline : ''}`;
    if (press) { b.type = 'button'; b.setAttribute('aria-label', text); b.onclick = b.onfocus = b.onpointerenter = () => press(text, m); }
    else { b.title = text; b.setAttribute('role', 'img'); b.setAttribute('aria-label', text); }
    li.append(b); return li;
  }));
}
function renderSkies() {
  const n = painted();
  monthStrip($('skies'), (text, m) => { $('skyNote').textContent = text; ambience.set(m.mood, prefs.sound); });
  $('skyNote').textContent = n === 12 ? 'Your year’s sky, from January to December.' : n ? 'Your year’s sky so far.' : 'Your months are still open sky.';
  [...$('stops').querySelectorAll('i')].forEach((spot, i) => spot.replaceChildren(drawLandmark(i, data.months)));
}

/* ---------- stepping into a day ---------- */
let walking = false;
function walkIn() {
  if (walking) return;
  walking = true;
  const frames = reduced() ? [{opacity:1}, {opacity:0}] : [{transform:'none', opacity:1}, {transform:'scale(1.03)', opacity:0}];
  const move = $('view-home').animate(frames, {duration: reduced() ? 150 : 250, easing:'cubic-bezier(.3,0,.8,.15)', fill:'forwards'});
  const target = $('dcOpen').hash;
  const done = () => { location.hash = target; move.cancel(); walking = false; };
  move.finished.then(done, done);
}

/* ---------- sound ---------- */
const ambience = createAmbience();
let heard = false;                  // browsers only allow sound after a tap or key
function soundMood() {
  if (!$('view-day1').hidden) return data.months[data.current].mood;
  return $('view-setup').hidden ? 3 : null;
}
function syncSound() {
  $('sound').checked = prefs.sound;
  const mood = soundMood();
  if (heard) ambience.set(mood ?? 0, prefs.sound && mood !== null);
}
function setSound(value) { prefs.sound = value; heard = true; writeJson(KEY_PREFS, prefs); syncSound(); }
['pointerdown','keydown'].forEach(type => addEventListener(type, () => { if (!heard) { heard = true; syncSound(); } }, {once:true}));

/* ---------- arrival: raise the sun ---------- */
let arrived = false, arrivalDay = 1;
function openArrival(again) {
  $('arriveDay').textContent = `Day ${arrivalDay} · before you begin`;
  $('arriveTitle').textContent = `How high is your ${timeOfDay() === 'night' ? 'moon' : 'sun'} today?`;
  $('skipArrive').hidden = again;
  $('stepIn').textContent = again ? 'Done' : 'Step in';
  renderEnergy();
  $('arrive').showModal();
  $('arriveTitle').focus();
}
function showArrival(day) {
  arrivalDay = day;
  if (arrived || energyToday() || $('arrive').open) return;
  arrived = true;
  openArrival(false);
}
function bindArrival() {
  const stage = $('sunStage'), dialog = $('arrive');
  [1,2,3,4,5].forEach(n => {
    const b = el('button', '', String(n)); b.type = 'button'; b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', `Energy ${n} of 5`);
    b.onclick = () => setEnergy(n);
    b.addEventListener('keydown', e => radioKeys(e, $('arriveLevels'), i => setEnergy(i + 1)));
    $('arriveLevels').append(b);
  });
  let dragging = false;
  const follow = e => {
    const box = stage.getBoundingClientRect();
    const n = Math.max(1, Math.min(5, Math.round(1 + (1 - (e.clientY - box.top - box.height * .12) / (box.height * .7)) * 4)));
    if (n !== data.energy) setEnergy(n);
  };
  stage.addEventListener('pointerdown', e => { dragging = true; stage.setPointerCapture(e.pointerId); follow(e); });
  stage.addEventListener('pointermove', e => { if (dragging) follow(e); });
  stage.addEventListener('pointerup', () => { dragging = false; });
  stage.addEventListener('pointercancel', () => { dragging = false; });
  const leave = () => {
    dialog.classList.add('closing');
    setTimeout(() => { dialog.classList.remove('closing'); dialog.close(); const view = document.querySelector('.view:not([hidden])');
      ($('skipArrive').hidden ? view.querySelector('.energy-chip') : view.querySelector('h1')).focus({preventScroll:true}); }, reduced() ? 150 : 400);
  };
  $('stepIn').onclick = leave;
  $('energyChip').onclick = $('dEnergy').onclick = () => openArrival(true);
  $('skipArrive').onclick = () => { setEnergy(0); leave(); };
  dialog.addEventListener('cancel', e => { e.preventDefault(); leave(); });
}

/* ---------- day 1 ----------
   One place to work: the month card. The year map underneath fills as you go. */
const panes = [];

function buildDay1() {
  MONTHS.forEach((name, i) => {
    const b = el('button', 'pane'); b.type = 'button';
    b.onclick = () => select(i, true);
    b.addEventListener('keydown', e => {
      const step = {ArrowRight:1, ArrowDown:1, ArrowLeft:-1, ArrowUp:-1}[e.key];
      if (!step || i + step < 0 || i + step > 11) return;
      e.preventDefault(); select(i + step, false); panes[i + step].focus();
    });
    panes.push(b); $('panes').append(b); drawPane(i);
  });
  MOODS.forEach((mood, i) => {
    const chip = el('button', 'chip'); chip.type = 'button'; chip.setAttribute('role', 'radio');
    chip.style.setProperty('--c', `var(--mood${i + 1})`);
    const dot = el('i'); dot.append(weather(i + 1));
    chip.append(dot, mood);
    chip.onclick = () => paint(data.current, data.months[data.current].mood === i + 1 ? 0 : i + 1);
    chip.addEventListener('keydown', e => radioKeys(e, $('moods'), n => paint(data.current, n + 1)));
    $('moods').append(chip);
  });
}

function radioKeys(e, group, choose) {
  const step = {ArrowRight:1, ArrowDown:1, ArrowLeft:-1, ArrowUp:-1}[e.key];
  if (!step) return;
  e.preventDefault();
  const items = [...group.children], next = (items.indexOf(e.currentTarget) + step + items.length) % items.length;
  choose(next); items[next].focus();
}
function roving(group, checkedIndex) {
  [...group.children].forEach((b, i) => {
    b.setAttribute('aria-checked', i === checkedIndex);
    b.tabIndex = i === Math.max(checkedIndex, 0) ? 0 : -1;
  });
}

function setEnergy(n) {
  data.energy = n; writeJson(KEY_ENERGY, {date: today(), level: n}); renderEnergy(); renderStep(); if (n) chime(n);
}
// asked once, on arrival; afterwards it is only a small label you can change
function renderEnergy() {
  roving($('arriveLevels'), data.energy - 1);
  $('arrive').dataset.level = data.energy;
  const low = data.energy === 1 || data.energy === 2;
  $('view-day1').classList.toggle('low', low);
  $('view-day').classList.toggle('low', low);
  $('arriveNote').textContent = low ? 'A lighter day: only the main thing.' : data.energy ? 'Good. Take it at whatever pace you like.' : 'Drag it up, or choose a number. 1 is running on empty, 5 is plenty.';
  $('energyChip').textContent = $('dEnergy').textContent = data.energy ? `Energy today: ${data.energy} of 5 · Change` : 'Energy today: not set · Set';
}

function drawPane(i) {
  const m = data.months[i], b = panes[i];
  const wash = el('span', 'wash');
  b.replaceChildren();
  b.classList.toggle('painted', !!m.mood);
  if (m.mood) { wash.style.setProperty('--c', `var(--mood${m.mood})`); b.append(wash, weather(m.mood)); }
  else b.append(el('span', 'empty'));
  const name = el('span', 'name', MONTHS[i][0]), rest = el('i', '', MONTHS[i].slice(1, 3));
  rest.style.fontStyle = 'normal';
  name.append(rest); b.append(name);
  b.style.setProperty('--i', i);
  b.setAttribute('aria-label', `${MONTHS[i]}, ${m.mood ? MOODS[m.mood - 1] : 'no weather yet'}${m.note.trim() ? ', has notes' : ''}. Open this month.`);
  b.title = `${MONTHS[i]}${m.mood ? ': ' + MOODS[m.mood - 1] : ''}`;
  if (i === data.current) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
  b.tabIndex = i === data.current ? 0 : -1;
}

function paint(i, mood) {
  const m = data.months[i];
  if (m.mood === mood) return;
  const wasComplete = data.months.every(x => x.mood);
  m.mood = mood;
  drawPane(i);
  // what you chose washes into its place on the map
  const wash = panes[i].querySelector('.wash');
  if (wash) {
    const frames = reduced() ? [{opacity:0}, {opacity:1}] : [{clipPath:'circle(0% at 50% 50%)'}, {clipPath:'circle(75% at 50% 50%)'}];
    wash.animate(frames, {duration: reduced() ? 150 : 400, easing:'cubic-bezier(.2,0,0,1)'});
  }
  if (mood) chime(mood);
  if (i === data.current) { renderMood(); paintSkies(); }
  saveMonth(i);
  renderMap(!wasComplete);
}

function renderMap(mayArrive) {
  const done = data.months.every(m => m.mood), map = $('yearMap');
  $('mapTitle').textContent = done ? 'Your year’s sky' : 'Your year so far';
  const becameDone = done && !map.classList.contains('complete');
  map.classList.toggle('complete', done);
  map.classList.remove('gathered');
  if (becameDone && mayArrive) replay(map, 'gathered');       // the one bigger moment on this screen
}

function renderMood() { roving($('moods'), data.months[data.current].mood - 1); }
function renderEntry() {
  const i = data.current, m = data.months[i];
  $('month').textContent = MONTHS[i];
  $('jog').textContent = JOG[i];
  $('note').value = m.note;
  $('headline').value = m.headline;
  $('useTitle').hidden = true;
  $('titleNote').textContent = '';
  $('suggest').hidden = !gemini.on;
  renderStep(); renderMood(); paintSkies();
}
// day 1 has three steps: the months, three surprises, then the questions
let onSurprises = false, onQuestions = false;
const lowDay = () => data.energy === 1 || data.energy === 2;
function renderStep() {
  if (lowDay()) onSurprises = onQuestions = false;
  $('entry').hidden = onSurprises || onQuestions;
  $('surprises').hidden = !onSurprises;
  $('lens1').hidden = !onQuestions;
  $('prev').disabled = !onSurprises && !onQuestions && data.current === 0;
  $('prev').setAttribute('aria-label', onQuestions ? 'Back to the surprises' : onSurprises ? 'Back to the months' : 'Previous month');
  const last = onQuestions || (onSurprises && !questionsOn()) || (!onSurprises && !onQuestions && data.current === 11 && lowDay());
  $('next').textContent = last ? 'Finish day 1' : onSurprises ? 'Questions' : data.current < 11 ? 'Next month' : 'Three surprises';
  $('next').disabled = onQuestions && !talkDone(1);
}
function showSurprises(show) {
  onSurprises = show;
  renderStep();
  const card = $(show ? 'surprises' : 'entry');
  card.style.animation = '';
  card.animate(reduced() ? [{opacity:0}, {opacity:1}] : [{opacity:0, transform:`translateX(${show ? 28 : -28}px)`}, {opacity:1, transform:'none'}], {duration: reduced() ? 150 : 250, easing:'cubic-bezier(.05,.7,.1,1)'});
  scrollTo({top:0, behavior: reduced() ? 'auto' : 'smooth'});
  if (show) $('surprisesTitle').focus({preventScroll:true});
}
function select(i, reveal) {
  const from = data.current;
  data.current = i;
  if (onQuestions) { onQuestions = false; renderStep(); }
  if (onSurprises) showSurprises(false);
  panes.forEach((_, k) => drawPane(k));
  if (from !== i) { writeJson(KEY_PLACE, i); renderEntry(); const inner = $('entryInner'); inner.classList.remove('from-left', 'from-right'); replay(inner, i > from ? 'from-right' : 'from-left'); }
  if (reveal) $('entry').scrollIntoView({block:'nearest', behavior: reduced() ? 'auto' : 'smooth'});
}

/* auto-bulleted notes, from the day 1 sample */
function bindEntry() {
  const note = $('note');
  const keep = () => { data.months[data.current].note = note.value; drawPane(data.current); saveMonth(data.current); };
  note.onfocus = () => { if (!note.value) { note.value = '• '; note.setSelectionRange(2, 2); } };
  note.onblur = () => { if (note.value.trim() === '•') note.value = ''; };
  note.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); note.setRangeText('\n• ', note.selectionStart, note.selectionEnd, 'end'); keep(); } };
  note.oninput = () => {
    const at = note.selectionStart, fix = s => s.replace(/^(?!•)(?=.)/gm, '• '), fixed = fix(note.value);
    if (fixed !== note.value) { const pos = fix(note.value.slice(0, at)).length; note.value = fixed; note.setSelectionRange(pos, pos); }
    keep();
  };
  $('headline').oninput = e => { Object.assign(data.months[data.current], {headline: e.target.value, auto: false}); saveMonth(data.current); };

  // A suggested title is only ever offered. Typed text is never written over.
  $('suggest').onclick = async () => {
    const i = data.current, notes = data.months[i].note.split('\n').map(t => t.replace(/^\s*•\s*/, '').trim()).filter(Boolean);
    if (!notes.length) { $('titleNote').textContent = 'Add a line first.'; return; }
    $('suggest').disabled = true; $('useTitle').hidden = true;
    $('titleNote').textContent = 'Asking Gemini, with this month’s notes only…';
    try {
      const idea = await gemini.title(notes.join('\n'), (MOODS[data.months[i].mood - 1] || '').toLowerCase());
      if (i === data.current) {
        $('useTitle').textContent = `Use “${idea}”`;
        $('useTitle').dataset.idea = idea;
        $('useTitle').hidden = false;
        $('titleNote').textContent = '';
      }
    } catch (error) {
      if (i === data.current) $('titleNote').textContent = error.message + ' You can type a title.';
    }
    $('suggest').disabled = false;
  };
  $('useTitle').onclick = () => {
    const idea = $('useTitle').dataset.idea;
    Object.assign(data.months[data.current], {headline: idea, auto: true});
    $('headline').value = idea;
    $('useTitle').hidden = true; saveMonth(data.current); $('headline').focus();
  };

  ['s1','s2','s3'].forEach((id, i) => $(id).oninput = e => { data.surprises[i] = e.target.value; saveSurprises(); });

  const go = i => select(i, true);
  const finish = () => { writeJson(KEY_FINISHED, true); chosen = null; store.flush(); location.hash = '#home'; };
  $('prev').onclick = () => onQuestions ? (onQuestions = false, showSurprises(true)) : onSurprises ? showSurprises(false) : go(data.current - 1);
  $('next').onclick = () => {
    if (onQuestions) finish();
    else if (onSurprises) { if (questionsOn()) beginTalk(1); else finish(); }
    else if (data.current < 11) go(data.current + 1);
    else if (lowDay()) finish();
    else showSurprises(true);
  };
}

function renderDay1(inPlace) {
  if (!inPlace) onSurprises = false;
  panes.forEach((_, i) => drawPane(i));
  renderEnergy(); renderEntry(); renderMap(false);
  data.surprises.forEach((s, i) => $('s' + (i + 1)).value = s);
}

/* ---------- settings ---------- */
function bindSettings() {
  const dialog = $('settings');
  const close = () => {
    dialog.classList.add('closing');
    setTimeout(() => { dialog.classList.remove('closing'); dialog.close(); }, 150);
  };
  const connections = bindConnections({store, lenses, gemini, backup, refresh, close});
  $('openSettings').onclick = () => { connections(); dialog.showModal(); };
  $('closeSettings').onclick = close;
  dialog.addEventListener('cancel', e => { e.preventDefault(); close(); });
  $('reduce').onchange = e => { prefs.reduce = e.target.checked; writeJson(KEY_PREFS, prefs); applyMotion(); paintSkies(); };
  $('sound').onchange = e => setSound(e.target.checked);
}

/* ---------- guest demo ---------- */
function bindGuest() {
  $('tryGuest').onclick = startGuest;
  $('guestSwitch').checked = GUEST;
  $('guestSwitch').onchange = e => e.target.checked ? startGuest() : endGuest();
  if (!GUEST) return;
  ['aiSettings', 'goSetup'].forEach(id => { $(id).hidden = true; });
  document.querySelector('.connections').hidden = true;
  $('guestBar').hidden = false;
  $('guestRestart').onclick = startGuest;
  // two presses, because leaving puts your own journal on screen
  const exit = $('guestExit');
  let timer;
  exit.onclick = () => {
    if (exit.dataset.sure) return endGuest();
    exit.dataset.sure = '1'; exit.textContent = 'Open my journal?';
    timer = setTimeout(() => { delete exit.dataset.sure; exit.textContent = 'Leave demo'; }, 4000);
  };
}

/* ---------- routing ---------- */
let setup, currentDay = 1;
function route(moveFocus) {
  // a guest never reaches the screens that ask for keys
  if (GUEST && /^#(welcome|setup\/)/.test(location.hash)) history.replaceState(null, '', '#home');
  const hash = location.hash.slice(1);
  const step = hash === 'welcome' ? 'welcome' : hash.startsWith('setup/') && SETUP_STEPS.includes(hash.slice(6)) ? hash.slice(6) : null;
  const later = /^day[2-7]$/.test(hash) ? Number(hash.slice(3)) : 0;
  const name = step ? 'setup' : hash === 'day1' ? 'day1' : later ? 'day' : hash === 'report' ? 'report' : 'home';
  document.querySelectorAll('.view').forEach(v => {
    v.hidden = v.dataset.view !== name;
    v.classList.remove('entering');
  });
  if (name === 'home') { chosen = null; renderSkies(); renderDayCard(); }
  if (name === 'day1') { currentDay = 1; onQuestions = questionsOn() && talkFor(1).begun && !talkFor(1).over; renderDay1(); if (onQuestions) renderLens($('lens1'), 1); }
  if (name === 'day') { currentDay = later; renderEnergy(); renderDay(later); }
  if (name === 'report') renderReport();
  if (name === 'setup') setup.enter(step); else setup.leave();
  $('saved').parentElement.hidden = !(['day1', 'day', 'report'].includes(name) || (name === 'home' && !GUEST && !store.connected));
  paintSkies(); syncSound();
  const view = $('view-' + name);
  replay(view, 'entering');
  clearTimeout(view.entryTimer);
  view.entryTimer = setTimeout(() => view.classList.remove('entering'), 1200);
  if (moveFocus) { scrollTo(0, 0); view.querySelector('h1').focus({preventScroll:true}); }
  if (name === 'day1' || name === 'day') showArrival(currentDay); else if ($('arrive').open) $('arrive').close();
}

root.dataset.sky = timeOfDay();
buildStops(); buildDay1(); bindArrival(); bindEntry(); bindSettings(); bindKeybox(); bindGuest();
$('dcOpen').addEventListener('click', e => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); walkIn(); });
$('print').onclick = () => print();
askConflict = bindConflicts({store});
setup = bindSetup({store, lenses, gemini, backup});
applyMotion();
renderSaved(store.status);
// first time on this device: the walkthrough
// ask the browser not to clear the keys and entries when it is short of space
if (!GUEST && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
// opening the site never lands on setup: a remembered address like #setup/saving goes home
if (/^#(welcome|setup\/)/.test(location.hash)) history.replaceState(null, '', location.pathname);
route(false);
// while the first fetch from GitHub runs, a loading screen keeps the page from changing under your hands
const loading = $('loading'), shell = document.querySelectorAll('.topbar, main');
function endLoading() {
  shell.forEach(el => { el.inert = false; });
  loading.classList.add('done');
  setTimeout(() => { loading.hidden = true; }, reduced() ? 0 : 300);
}
if (GUEST || !store.connected) { store.sync(); endLoading(); }
else {
  shell.forEach(el => { el.inert = true; });
  const began = Date.now();
  Promise.race([store.sync(), new Promise(r => setTimeout(r, 10000))])
    .then(() => setTimeout(endLoading, Math.max(0, 600 - (Date.now() - began))));
}
openSite();
addEventListener('hashchange', () => { store.flush(); arrived = false; route(true); });
addEventListener('pagehide', () => store.flush());
addEventListener('online', () => store.sync());
document.addEventListener('visibilitychange', () => document.hidden ? store.flush() : store.sync());
addEventListener('storage', e => { if (e.key === KEY_ENTRIES || e.key === KEY_GITHUB) { store.reload(); refresh(); } });
