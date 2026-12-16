'use strict';
// Days 2 to 7, the lens panel and the report. Each day keeps one record: day2 … day7, report.
// Everything a person typed is put on screen as text, never as markup.

const AREAS = ['Health', 'Relationships', 'Work', 'Money', 'Learning', 'Rest and play', 'Home and place'];
const INTROS = [
  '',
  'Moments from your year, one at a time: was each a gain, a cost, or both?',
  'Show what each part of life drains or charges right now.',
  'Answer the same questions as you were in 2023, and as you are now.',
  'Write about your best possible 2029, then compare your own words in pairs.',
  'Spread your effort across what you want to focus on in 2027.',
  'It is June 2027 and the plan did not happen. Write what got in the way.'
];
const BLANK = {
  day2: () => ({items: [], outside: '', summary: '', done: false}),
  day3: () => ({areas: {}, loops: '', summary: '', done: false}),
  day4: () => ({answers: {}, real: '', patterns: [0, 1, 2].map(() => ({text: '', verdict: ''})), missing: null, summary: '', done: false}),
  day5: () => ({vision: '', words: [], asked: [], wins: {}, keep: [], regret: '', summary: '', done: false}),
  day6: () => ({options: [], spare: '', commitments: [], notdoing: '', summary: '', done: false}),
  day7: () => ({letter: '', plans: {}, sealed: false, summary: '', done: false})
};
const record = n => ({...BLANK['day' + n](), ...store.get('day' + n)});

/* ---------- small building blocks ---------- */
function node(tag, props, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n[k] = v;
    else if (k === 'value') n.value = v;
    else if (k === 'style') n.style.cssText = v;      // a style attribute would be blocked by the security policy
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false));
  return n;
}
const card = (title, ...children) => node('article', {class: 'card'}, title && node('h2', null, title), ...children);
const button = (text, onclick, cls = 'pill small', props = {}) => node('button', {type: 'button', class: cls, onclick, ...props}, text);

// a labelled text field that saves as you type
function field(id, label, value, oninput, props = {}) {
  const tag = props.rows ? 'textarea' : 'input';
  const input = node(tag, {id, 'data-k': id, type: tag === 'input' ? 'text' : undefined, maxlength: 4000, autocomplete: 'off', value, ...props});
  input.oninput = () => oninput(input.value);
  return [node('label', {for: id}, label), input];
}
// one text area where every line becomes a bullet
function bullets(id, label, value, oninput, rows = 4) {
  const parts = field(id, label, value, () => {}, {rows, placeholder: '• '}), area = parts[1];
  area.onfocus = () => { if (!area.value) { area.value = '• '; area.setSelectionRange(2, 2); } };
  area.onblur = () => { if (area.value.trim() === '•') area.value = ''; };
  area.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); area.setRangeText('\n• ', area.selectionStart, area.selectionEnd, 'end'); oninput(area.value); } };
  area.oninput = () => {
    const at = area.selectionStart, fix = s => s.replace(/^(?!•)(?=.)/gm, '• '), fixed = fix(area.value);
    if (fixed !== area.value) { const pos = fix(area.value.slice(0, at)).length; area.value = fixed; area.setSelectionRange(pos, pos); }
    oninput(area.value.trim() === '•' ? '' : area.value);
  };
  return parts;
}

/* ---------- questions: at the end of each day, four, one at a time ---------- */
// Each day's questions and answers are kept in one file, "talk", so later days and the report can use them.
// a waiting screen: moving dots and the seconds so far, so a slow answer does not look like a freeze
function loader(text) {
  const secs = node('span', {class: 'secs'}, '0s'), line = node('p', {class: 'muted'}, text, ' ', secs);
  const box = node('div', {class: 'loading', role: 'status', 'aria-live': 'polite'}, node('span', {class: 'dots', 'aria-hidden': 'true'}, node('i'), node('i'), node('i')), line);
  const start = Date.now(), timer = setInterval(() => { if (!box.isConnected) return clearInterval(timer); secs.textContent = Math.round((Date.now() - start) / 1000) + 's'; }, 1000);
  return box;
}
const replies = {}, busy = {}, trouble = {}, notes = {};
const talkFor = day => ({said: [], current: null, dropped: [], over: false, begun: false, ...(store.get('talk') || {})[day]});
const saveTalk = (day, talk) => store.set('talk', {...(store.get('talk') || {}), [day]: talk});
const lensHost = day => day === 1 ? $('lens1') : dayNumber === day ? $('dayMain').querySelector('.lens') : null;
// only the question is shown; the lens behind it stays out of sight
const asked = turn => turn.kind === 'listen' ? turn.reply : turn.question;
const contextFor = day => lensContext(day, id => store.get(id), data.energy);
// questions run only when Gemini and the lenses are ready, and not on a hard day
const questionsOn = () => !GUEST && gemini.on && lenses.names.length > 0 && !lowDay();
// the questions of this day are finished, or there are none to ask
const talkDone = day => !questionsOn() || talkFor(day).over;

// redraw what depends on the talk: the questions, the five lines, the finish button
function showLens(day) {
  if (day === 1) { renderStep(); if (!$('lens1').hidden) renderLens($('lens1'), 1); return; }
  if (dayNumber !== day) return;
  const host = lensHost(day);
  if (host && !host.hidden && talkFor(day).begun && !talkFor(day).over) renderLens(host, day); else redraw();
}

function beginTalk(day) {
  const talk = talkFor(day);
  talk.begun = true; saveTalk(day, talk);
  if (day === 1) { onQuestions = true; onSurprises = false; }
  showLens(day); if (day > 1) redraw();
  if (!talk.current && !talk.over) askNext(day);
}

async function askNext(day) {
  busy[day] = 'Reading what you wrote…'; trouble[day] = notes[day] = ''; showLens(day);
  const talk = talkFor(day);
  try {
    busy[day] = 'Reading your lenses…'; showLens(day);
    const skills = await lenses.texts();
    busy[day] = 'Asking Gemini… this can take half a minute.'; showLens(day);
    gemini.notify = text => { busy[day] = text; showLens(day); };
    const turn = await nextTurn({gemini, skills, context: contextFor(day), said: talk.said, dropped: talk.dropped, day, past: pastOf(day, id => store.get(id))});
    if (turn.kind === 'done') talk.over = true; else talk.current = turn;
    saveTalk(day, talk);
  } catch (error) { trouble[day] = error.message; }
  gemini.notify = null; busy[day] = ''; showLens(day);
  if (talkFor(day).over) finishTalk(day);
  const host = lensHost(day), next = host && host.querySelector('textarea');
  if (next && document.activeElement === document.body) next.focus({preventScroll: true});
}

function answerLens(day, answer) {
  const talk = talkFor(day), turn = talk.current;
  talk.said.push({q: asked(turn), a: answer, listen: turn.kind === 'listen', lens: turn.lens || '', skill: turn.skill || '', job: turn.job || '', anchor: turn.anchor || '', aim: turn.aim || '', gain: turn.gain || '', slot: turn.slot || 0});
  if (!answer && turn.lens) talk.dropped.push(turn.lens);
  talk.current = null; replies[day] = '';
  if (talk.said.length >= TALK_MAX) talk.over = true;
  saveTalk(day, talk);
  if (talk.over) finishTalk(day); else askNext(day);
}

// after the last question: the five lines are drafted, never over your own words
function finishTalk(day) {
  // the closing line starts from the answer to the last question, as written; it is theirs to change
  const talk = talkFor(day), last = [...talk.said].reverse().find(s => s.a && !s.listen);
  if (talk.carry === undefined && last && day === 1) { talk.carry = last.a.replace(/\s+/g, ' ').trim().slice(0, 240); saveTalk(day, talk); }
  showLens(day);
  if (day > 1) { redraw(); draftSummary(day); }
}

// no way out of a broken Gemini, so the questions can be set aside
function skipTalk(day) {
  const talk = talkFor(day);
  talk.current = null; talk.over = true; saveTalk(day, talk); trouble[day] = '';
  showLens(day); if (day > 1) redraw();
}

async function draftSummary(day) {
  const untouched = () => { const area = $('summary'); return dayNumber === day && area && !area.value.trim() ? area : null; };
  if (!untouched()) return;
  let fresh = false;
  busy[day] = 'Drafting your five lines…'; trouble[day] = notes[day] = ''; paintBusy(day);
  gemini.notify = text => { busy[day] = text; paintBusy(day); };
  try {
    const draft = await draftLines({gemini, context: contextFor(day), said: talkFor(day).said});
    const area = untouched();                       // you may have started typing while it worked
    if (area) { area.value = draft.lines; dayRec.summary = draft.lines; commit(); notes[day] = 'Drafted by Gemini. Change anything before you finish the day.'; }
    // the closing line is drafted only while it is still empty
    const talk = talkFor(day);
    if (draft.carry && !String(talk.carry || '').trim()) { talk.carry = draft.carry; saveTalk(day, talk); fresh = true; }
  } catch (error) { trouble[day] = error.message; }
  gemini.notify = null; busy[day] = ''; paintBusy(day);
  // the lens card shows the closing line, so it is drawn again once the waiting status is gone
  if (fresh) showLens(day);
}
// the drafting status sits above the five lines
function paintBusy(day) {
  const slot = dayNumber === day && $('draftNote');
  if (!slot) return;
  slot.textContent = busy[day] || trouble[day] || notes[day] || '';
  slot.className = 'caption ' + (trouble[day] && !busy[day] ? 'msg problem' : 'muted');
}

// the lens as the file names it; a skill name falls back to plain words
const lensLabel = name => String(name || '').replace(/^lens[- ]/i, '').replace(/-/g, ' ').trim().replace(/^./, c => c.toUpperCase());
const lensTag = name => name ? node('p', {class: 'muted caption lens-tag'}, 'Lens: ' + lensLabel(name)) : null;

// the closing step: one line to take out of the day, in their own words
function carryField(day) {
  const talk = talkFor(day);
  return node('div', {class: 'carry'},
    node('label', {for: 'carry' + day}, 'What do you take from today into 2027? One line.'),
    node('textarea', {id: 'carry' + day, maxlength: 240, rows: 2, placeholder: 'In your own words. You can leave it empty.', value: talk.carry || '',
      oninput: e => { const t = talkFor(day); t.carry = e.target.value; saveTalk(day, t); }}));
}

function renderLens(host, day) {
  const talk = talkFor(day), turn = talk.current;
  const parts = [node('h2', null, 'Questions to think with'),
    node('p', {class: 'muted'}, 'Four questions, one at a time. Each builds on what you wrote and answered, today and on the days before.'),
    node('p', {class: 'muted caption'}, 'Gemini requests left today: ' + gemini.usage.map(u => `${u.model} ${Math.max(0, u.rpd - u.used)} of ${u.rpd}`).join(' · ') + '.'),
    talk.said.map(s => [lensTag(s.lens), node('p', {class: 'bubble'}, s.q), s.a ? node('p', {class: 'bubble mine'}, s.a) : node('p', {class: 'muted caption'}, 'Set aside.')])];

  if (busy[day]) parts.push(loader(busy[day]));
  else if (trouble[day]) parts.push(node('p', {class: 'msg problem', role: 'status'}, trouble[day]),
    node('div', {class: 'row'}, button('Try again', () => { trouble[day] = ''; askNext(day); }), button('Skip the questions', () => skipTalk(day), 'pill small quiet')));
  else if (turn) parts.push(
    turn.kind === 'question' && lensTag(turn.lens), node('p', {class: 'bubble'}, asked(turn)),
    node('textarea', {'data-k': 'reply' + day, 'aria-label': 'Your answer', placeholder: 'Answer in your own words', maxlength: 2000, value: replies[day] || '', oninput: e => { replies[day] = e.target.value; }}),
    node('div', {class: 'row between'},
      node('span', {class: 'row tight'}, turn.kind === 'question' && button('Skip this question', () => answerLens(day, ''), 'pill small quiet')),
      button('Send', () => { const text = (replies[day] || '').trim(); if (text) answerLens(day, text); })));
  else if (talk.over) parts.push(node('p', {class: 'muted'}, 'That is the last question for today.'), carryField(day));
  else parts.push(node('div', {class: 'row'}, button('Try again', () => askNext(day))));

  // so you can see exactly what leaves this browser
  const sent = node('pre');
  parts.push(node('details', {class: 'sent', ontoggle: () => { sent.textContent = contextFor(day); }},
    node('summary', null, 'What Gemini receives'), sent,
    node('p', {class: 'muted caption'}, 'Also your lens files and your answers here. Money figures from day 6 are left out.')));
  host.replaceChildren(...parts.flat(Infinity).filter(Boolean));
}

/* ---------- the shell around a day ---------- */
let dayRec, dayNumber;
const commit = () => store.set('day' + dayNumber, dayRec);
// redraw the activity after a choice, keeping keyboard focus where it was
function redraw() {
  const key = document.activeElement && document.activeElement.dataset.k;
  const parts = ACTIVITIES[dayNumber](dayRec);
  const on = questionsOn(), talk = talkFor(dayNumber);
  const extra = [];
  if (on && !talk.begun) extra.push(node('article', {class: 'card extra'},
    node('h2', null, 'When the activity is done'),
    node('p', {class: 'muted'}, 'Four questions follow, drawn from everything you have written so far.'),
    node('div', {class: 'row'}, button('Ask me the questions', () => beginTalk(dayNumber), 'pill primary'))));
  if (on && talk.begun) { const lens = node('article', {class: 'card lens extra'}); renderLens(lens, dayNumber); extra.push(lens); }
  if (talkDone(dayNumber) && (talk.begun || !on)) extra.push(summaryCard());
  $('dayMain').replaceChildren(...parts.flat().filter(Boolean), ...extra, finishRow());
  if (key) { const next = $('dayMain').querySelector(`[data-k="${CSS.escape(key)}"]`); if (next) next.focus({preventScroll: true}); }
}
const change = () => { commit(); redraw(); };

function summaryCard() {
  return node('article', {class: 'card summary extra'},
    node('h2', null, 'Your day in five lines'),
    node('p', {class: 'muted'}, !GUEST && gemini.on ? 'Write them yourself, or correct a draft from Gemini. Nothing is replaced once you have typed.' : 'Write them in your own words, one short line each.'),
    node('p', {id: 'draftNote', class: 'caption muted', role: 'status'}),
    bullets('summary', 'Up to five lines', dayRec.summary, v => { dayRec.summary = v.split('\n').slice(0, 5).join('\n'); commit(); }, 5));
}
function finishRow() {
  const waiting = !talkDone(dayNumber);
  return node('div', null, node('div', {class: 'finish'},
    node('a', {class: 'pill', href: '#home'}, 'Back home'),
    button(`Finish day ${dayNumber}`, () => { dayRec.done = true; commit(); store.flush(); location.hash = '#home'; }, 'pill primary', waiting ? {disabled: true, title: 'Answer the four questions first.'} : {})),
    waiting && node('p', {class: 'muted caption hint-finish', role: 'status'}, 'To finish the day, answer the four questions above, or skip them.'));
}

function renderDay(n) {
  const [name, date, tense] = DAYS[n - 1];
  dayNumber = n; dayRec = record(n);
  $('dEyebrow').textContent = `Day ${n} · ${date.replace('Dec', 'December')} · ${tense} · ${PHASES[n - 1].phase}`;
  $('dTitle').textContent = name;
  $('dIntro').textContent = INTROS[n - 1];
  monthStrip($('dStrip'));
  redraw();
}

/* ---------- day 2: card sort ---------- */
function moments() {
  const seen = {};
  return data.months.flatMap((m, i) => m.note.split('\n').map(t => t.replace(/^\s*•\s*/, '').trim()).filter(Boolean)
    .map(text => {
      const base = `${i}:${text}`, n = seen[base] = (seen[base] || 0) + 1;   // the same line twice in one month stays two cards
      return {id: n > 1 ? `${base}#${n}` : base, text, from: MONTHS[i]};
    }));
}
function balance(gains, costs) {
  const NS = 'http://www.w3.org/2000/svg';
  const make = (tag, attrs, text) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text) n.textContent = text; return n; };
  const svg = make('svg', {class: 'beam', viewBox: '0 0 520 170', role: 'img', 'aria-label': `Balance: ${gains} gains and ${costs} costs`});
  const arm = make('g', {class: 'arm'});
  arm.append(make('line', {x1: 90, y1: 46, x2: 430, y2: 46}));
  for (const [x, label] of [[90, `Gains ${gains}`], [430, `Costs ${costs}`]]) {
    arm.append(make('line', {x1: x, y1: 46, x2: x, y2: 86}), make('path', {class: 'pan', d: `M${x - 62} 86h124q-8 34-62 34t-62-34z`}), make('text', {x, y: 108}, label));
  }
  arm.style.transform = `rotate(${Math.max(-9, Math.min(9, (costs - gains) * 1.6))}deg)`;
  svg.append(make('path', {class: 'post', d: 'M254 46h12v108h-12zM214 154h92v10h-92z'}), arm);
  return svg;
}
function day2(r) {
  const sorted = new Map(r.items.map(i => [i.id, i]));
  const waiting = moments().filter(m => !sorted.has(m.id));
  const next = waiting[0];
  const sortAs = (m, sort) => { r.items.push({...m, sort, top: false}); change(); };
  const kept = side => r.items.filter(i => i.sort === side || i.sort === 'both');
  const leftOut = r.items.filter(i => i.sort === 'skip');

  const pile = (side, title) => {
    const list = kept(side), topKey = side === 'gain' ? 'topGain' : 'topCost';
    const starred = list.filter(i => i[topKey]).length;
    const box = node('div', {class: 'pile'},
      node('h3', null, title),
      node('p', {class: 'muted caption'}, `Mark up to 5 that matter most. ${starred} marked.`),
      node('ul', null, list.map(i => node('li', {class: i[topKey] ? 'top' : null},
        node('span', null, i.text, i.sort === 'both' ? ' (both)' : ''),
        node('span', {class: 'row tight'},
          button(i[topKey] ? 'Top ✓' : 'Mark as top', () => { i[topKey] = !i[topKey]; change(); }, 'pill small quiet', {'aria-pressed': String(!!i[topKey]), disabled: !i[topKey] && starred >= 5, 'data-k': side + 'top' + i.id}),
          button('Sort again', () => { r.items.splice(r.items.indexOf(i), 1); change(); }, 'pill small quiet', {'aria-label': 'Sort again: ' + i.text}))))));
    box.ondragover = e => { if (next) { e.preventDefault(); box.classList.add('over'); } };
    box.ondragleave = () => box.classList.remove('over');
    box.ondrop = e => { e.preventDefault(); if (next) sortAs(next, side); };
    return box;
  };

  let addText = '', addArea = AREAS[0], addSide = 'gain';
  const add = () => { if (!addText.trim()) return; r.items.push({id: 'a:' + Date.now(), text: addText.trim(), from: addArea, sort: addSide}); change(); };

  return [
    card(next ? 'Sort this moment' : 'All moments sorted',
      next ? node('div', {class: 'moment', draggable: 'true', ondragstart: e => e.dataTransfer.setData('text/plain', next.id)}, next.text, node('small', null, `${next.from} · ${waiting.length} left. Drag it to a side, or use the buttons.`))
        : node('p', {class: 'muted'}, moments().length ? 'Add anything that is missing below.' : 'Day 1 has no notes yet. You can add moments here instead.'),
      next && node('div', {class: 'row sorts'}, [['gain', 'Gain'], ['both', 'Both'], ['cost', 'Cost'], ['skip', 'Leave out']].map(([k, t]) => button(t, () => sortAs(next, k), 'pill', {'data-k': 'sort' + k}))),
      balance(kept('gain').length, kept('cost').length),
      node('div', {class: 'two'}, pile('gain', 'Gains'), pile('cost', 'Costs')),
      leftOut.length > 0 && node('details', {class: 'left-out'}, node('summary', null, `Left out (${leftOut.length})`),
        node('ul', null, leftOut.map(i => node('li', null, node('span', null, i.text), button('Bring back', () => { r.items.splice(r.items.indexOf(i), 1); change(); }, 'pill small quiet', {'aria-label': 'Bring back: ' + i.text})))))),
    node('article', {class: 'card extra'},
      node('h2', null, 'What is missing?'),
      node('p', {class: 'muted'}, 'Think through each part of life.'),
      field('missing', 'A gain or cost not on a card', '', v => { addText = v; }),
      node('div', {class: 'two'},
        node('div', null, node('label', {for: 'area'}, 'Life area'), node('select', {id: 'area', onchange: e => { addArea = e.target.value; }}, AREAS.map(a => node('option', null, a)))),
        node('div', null, node('label', {for: 'side'}, 'It was a'), node('select', {id: 'side', onchange: e => { addSide = e.target.value; }}, [['gain', 'Gain'], ['cost', 'Cost'], ['both', 'Both']].map(([v, t]) => node('option', {value: v}, t))))),
      node('div', {class: 'row end'}, button('Add it', add))),
    node('article', {class: 'card extra'},
      node('h2', null, 'The view from outside'),
      node('p', {class: 'muted'}, 'A kind friend watched your whole year and reads these two lists. What would they say?'),
      field('outside', 'Their reply, as you imagine it', r.outside, v => { r.outside = v; commit(); }, {rows: 4}))
  ];
}

/* ---------- day 3: battery ---------- */
function day3(r) {
  const gauges = node('div', {class: 'gauges'});
  const drawGauges = () => gauges.replaceChildren(...AREAS.map(a => {
    const level = (r.areas[a] || {}).level || 0;
    const fill = (cls, on) => node('span', {class: cls, style: `height:${on ? Math.abs(level) / 3 * 50 : 0}%`});
    return node('div', {class: 'gauge'}, node('div', {class: 'cell', role: 'img', 'aria-label': `${a}: ${LEVELS[level + 3]}`}, fill('charge', level > 0), fill('drain', level < 0)), a);
  }));
  drawGauges();
  const rows = AREAS.map((a, i) => {
    const answered = !!r.areas[a], now = r.areas[a] || {level: 0, why: ''};
    let touched = false;
    const shown = () => answered || touched ? LEVELS[Number(slider.value) + 3] : 'Not answered yet';
    const out = node('output', {for: 'lv' + i}, answered ? LEVELS[now.level + 3] : 'Not answered yet');
    const slider = node('input', {id: 'lv' + i, type: 'range', min: -3, max: 3, step: 1, value: now.level, 'aria-valuetext': answered ? LEVELS[now.level + 3] : 'Not answered yet'});
    const why = node('input', {type: 'text', maxlength: 300, value: now.why, placeholder: 'The last time this drained or charged you', 'aria-label': `The last time ${a} drained or charged you`});
    const keep = () => { r.areas[a] = {level: Number(slider.value), why: why.value}; commit(); };
    slider.oninput = () => { touched = true; keep(); out.textContent = shown(); slider.setAttribute('aria-valuetext', out.textContent); drawGauges(); };
    why.oninput = () => { touched = true; keep(); out.textContent = shown(); };
    return node('div', {class: 'area'}, node('label', {for: 'lv' + i}, a), node('div', null, slider, out), why);
  });
  return [
    card('Your energy map', node('p', {class: 'muted'}, 'Above the dashed line charges you, below it drains you.'), gauges),
    card('Part by part', node('p', {class: 'muted'}, 'Slide left for drains, right for charges. Then name the last real time it happened.'), rows),
    node('article', {class: 'card extra'}, node('h2', null, 'Open loops'), node('p', {class: 'muted'}, 'Unfinished things that still take up room.'),
      bullets('loops', 'One per line', r.loops, v => { r.loops = v; commit(); }))
  ];
}

/* ---------- day 4: then and now ---------- */
// Gemini suggests patterns from the answers above. They are shown first and only go into empty boxes if you say so.
function patternTools(r) {
  const note = node('p', {class: 'muted caption', role: 'status'}), preview = node('div', {class: 'draft-preview'});
  const ask = button('Suggest patterns with Gemini', async () => {
    ask.disabled = true; note.className = 'muted caption'; note.textContent = '';
    preview.replaceChildren(loader('Reading your 2023 and 2026 answers…'));
    gemini.notify = text => preview.replaceChildren(loader(text));
    try {
      const found = await draftPatterns({gemini, questions: QUESTIONS, answers: r.answers});
      if (!found.length) { preview.replaceChildren(); note.textContent = 'Gemini found no clear pattern. Write your own.'; }
      else {
        const empty = r.patterns.filter(p => !p.text.trim()).length;
        note.textContent = empty ? 'Suggestions only. They go into empty boxes, never over your own words.' : 'All three boxes already have your words, so nothing can be added.';
        preview.replaceChildren(node('ul', null, found.map(p => node('li', null, p.text, ' ', node('span', {class: 'muted'}, `“${p.quote}”`)))),
          node('div', {class: 'row'}, empty ? button('Add to empty boxes', () => {
            const slots = r.patterns.filter(p => !p.text.trim());
            found.slice(0, slots.length).forEach((p, i) => { slots[i].text = p.text; });
            change();
          }, 'pill primary small') : null, button('Discard', () => { preview.replaceChildren(); note.textContent = ''; }, 'pill small quiet')));
      }
    } catch (error) { preview.replaceChildren(); note.className = 'msg problem'; note.textContent = error.message; }
    gemini.notify = null; ask.disabled = false;
  }, 'pill small');
  return node('div', null, ask, note, preview);
}
function day4(r) {
  const answer = (q, when, label) => {
    const key = `${q}:${when}`;
    return node('textarea', {'data-k': key, 'aria-label': `${QUESTIONS[q]} ${label}`, value: r.answers[key] || '', maxlength: 2000, oninput: e => { r.answers[key] = e.target.value; commit(); }});
  };
  return [
    card('Two of you',
      node('p', {class: 'muted'}, 'Start from something real: an old note, photo or message from 2023. What does it show about you then?'),
      field('real', 'Something real from 2023', r.real, v => { r.real = v; commit(); }, {rows: 3}),
      node('div', {class: 'pair-head'}, node('h3', null, 'You in 2023'), node('h3', null, 'You in 2026')),
      QUESTIONS.map((q, i) => [node('p', {class: 'question'}, q), node('div', {class: 'two'}, answer(i, 'then', '2023'), answer(i, 'now', '2026'))])),
    card('Three patterns',
      node('p', {class: 'muted'}, 'What keeps happening? Decide what to do with each.'),
      node('p', {class: 'muted caption hint'}, 'Keep: it works, carry on. Revise: change how you do it. Retire: stop doing it.'),
      !GUEST && gemini.on && patternTools(r),
      r.patterns.map((p, i) => node('div', {class: 'pattern'},
        field('pattern' + i, `Pattern ${i + 1}`, p.text, v => { p.text = v; commit(); }),
        node('div', {class: 'row', role: 'group', 'aria-label': `What to do with pattern ${i + 1}`},
          ['Keep', 'Revise', 'Retire'].map(v => button(v, () => { p.verdict = p.verdict === v ? '' : v; change(); }, 'pill small quiet', {'aria-pressed': String(p.verdict === v), 'data-k': `v${i}${v}`})))))),
    !GUEST && gemini.on && missingCard(r)
  ];
}

// what the first four days never touch: a program finds the gaps, Gemini picks one and asks, you answer with a real moment
const writtenSoFar = () => [
  ...data.months.map(m => [m.headline, m.note].filter(Boolean).join('. ')),
  ...data.surprises,
  ...record(2).items.map(i => i.text), record(2).outside,
  ...Object.values(record(3).areas).map(a => a.why), record(3).loops,
  ...Object.values(record(4).answers), record(4).real, ...record(4).patterns.map(p => p.text)
].map(t => String(t || '').replace(/[•]/g, ' ').trim()).filter(Boolean);
function missingCard(r) {
  const note = node('p', {class: 'muted caption', role: 'status'});
  const ask = node('button', {type: 'button', class: 'pill small', 'data-k': 'missing'}, r.missing ? 'Ask about something else' : 'Ask what is missing');
  ask.onclick = async () => {
    ask.disabled = true; note.className = 'muted caption'; note.replaceChildren(loader('Looking at what days 1 to 4 leave out…'));
    gemini.notify = text => note.replaceChildren(loader(text));
    try {
      const found = await draftMissing({gemini, months: data.months, texts: writtenSoFar(), skip: r.missing ? [r.missing.id] : []});
      if (!found) { note.textContent = 'Gemini found nothing clearly missing. That is fine.'; ask.disabled = false; return; }
      r.missing = {...found, a: ''}; change();
    } catch (error) { note.className = 'msg problem'; note.textContent = error.message; ask.disabled = false; }
  };
  return card('What is missing?',
    node('p', {class: 'muted'}, 'A part of life, or a month, that your answers never touch. Gemini asks one question about it.'),
    r.missing && node('div', null,
      node('p', null, node('strong', null, r.missing.question)),
      node('p', {class: 'muted caption'}, `You wrote “${r.missing.quote}”, and ${r.missing.id.startsWith('month:') ? `there are no notes for ${r.missing.label}` : `nothing about ${r.missing.label}`}.`),
      field('missingA', 'Your answer, with a real moment if there is one', r.missing.a, v => { r.missing.a = v; commit(); }, {rows: 3})),
    ask, note);
}

/* ---------- day 5: values knockout ---------- */
const pairsOf = words => words.flatMap((a, i) => words.slice(i + 1).map(b => [a, b]));
// Gemini reads the 2029 paragraph and suggests values. They stay here until you add or dismiss them.
let valueIdeas = [];
function valueTools(r) {
  const note = node('p', {class: 'muted caption', role: 'status'}), preview = node('div', {class: 'draft-preview'});
  const ask = button(valueIdeas.length ? 'Suggest again' : 'Suggest values from what I wrote', async () => {
    ask.disabled = true; note.className = 'muted caption'; note.textContent = '';
    preview.replaceChildren(loader('Reading what you wrote about 2029…'));
    gemini.notify = text => preview.replaceChildren(loader(text));
    try {
      valueIdeas = await draftValues({gemini, vision: r.vision});
      if (!valueIdeas.length) { preview.replaceChildren(); note.textContent = 'Gemini found no clear value. Add your own words.'; }
      else { gemini.notify = null; redraw(); return; }
    } catch (error) { preview.replaceChildren(); note.className = 'msg problem'; note.textContent = error.message; }
    gemini.notify = null; ask.disabled = false;
  }, 'pill small');
  const open = valueIdeas.filter(v => !r.words.some(w => w.toLowerCase() === v.word.toLowerCase()));
  if (open.length) {
    note.textContent = r.words.length >= 8 ? 'You have eight words, the most there can be. Remove one to add another.' : 'Suggestions only. Add the ones that feel true.';
    preview.replaceChildren(node('ul', {class: 'ideas'}, open.map(v => node('li', null,
      node('strong', null, v.word), ' ', node('span', {class: 'muted'}, `“${v.quote}”`), ' ',
      button('Add', () => { if (r.words.length < 8) { r.words.push(v.word); change(); } }, 'pill small quiet', {disabled: r.words.length >= 8, 'aria-label': 'Add ' + v.word})))),
      node('div', {class: 'row'}, button('Dismiss', () => { valueIdeas = []; redraw(); }, 'pill small quiet')));
  }
  return node('div', null, ask, note, preview);
}
function day5(r) {
  let word = '';
  const addWord = () => {
    const w = word.trim();
    if (!w || r.words.includes(w) || r.words.length >= 8) return;
    r.words.push(w); change(); const next = $('word'); if (next) next.focus();
  };
  const input = field('word', 'Add a word (up to 8 in all)', '', v => { word = v; }, {maxlength: 30});
  input[1].onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addWord(); } };
  const pairs = pairsOf(r.words), open = pairs.filter(([a, b]) => !r.asked.includes(`${a}|${b}`));
  const pick = (winner, [a, b]) => { r.asked.push(`${a}|${b}`); r.wins[winner] = (r.wins[winner] || 0) + 1; change(); };
  const ranked = [...r.words].sort((a, b) => (r.wins[b] || 0) - (r.wins[a] || 0));
  return [
    card('Your best possible 2029',
      node('p', {class: 'muted'}, 'An ordinary good day, three years from now. Where are you, who is there, what are you doing?'),
      field('vision', 'Write freely', r.vision, v => { r.vision = v; commit(); }, {rows: 6})),
    card('The words in it',
      node('p', {class: 'muted'}, 'Pick the words that matter from what you wrote.'),
      !GUEST && gemini.on && valueTools(r),
      input, node('div', {class: 'row end'}, button('Add word', addWord)),
      node('ul', {class: 'words'}, r.words.map(w => node('li', null, button(`${w} ✕`, () => {
        r.words = r.words.filter(x => x !== w); r.keep = r.keep.filter(x => x !== w); r.asked = r.asked.filter(k => !k.split('|').includes(w)); delete r.wins[w]; change();
      }, 'pill small quiet', {'aria-label': 'Remove ' + w}))))),
    pairs.length > 0 && card(open.length ? 'Which matters more?' : 'Every pair compared',
      open.length ? [node('p', {class: 'muted caption'}, `Pair ${pairs.length - open.length + 1} of ${pairs.length}`),
        node('div', {class: 'versus'}, button(open[0][0], () => pick(open[0][0], open[0]), 'choice', {'data-k': 'left'}), node('span', {class: 'muted'}, 'or'), button(open[0][1], () => pick(open[0][1], open[0]), 'choice', {'data-k': 'right'}))]
        : node('div', {class: 'row'}, button('Compare again', () => { r.asked = []; r.wins = {}; change(); }, 'pill small quiet'))),
    r.words.length >= 3 && card('Keep three to five',
      node('p', {class: 'muted'}, `In the order your choices put them. ${r.keep.length} kept.`),
      node('div', {class: 'row'}, ranked.map(w => button(w, () => { r.keep = r.keep.includes(w) ? r.keep.filter(x => x !== w) : [...r.keep, w]; change(); }, 'pill', {'aria-pressed': String(r.keep.includes(w)), disabled: !r.keep.includes(w) && r.keep.length >= 5, 'data-k': 'keep' + w}))),
      field('regret', 'The regret test: “At 80, I would regret not…”', r.regret, v => { r.regret = v; commit(); }))
  ];
}

/* ---------- day 6: 100 tokens ---------- */
// how sure the person is that a prediction will come true; 10 % to 90 %
function sureSelect(c, i) {
  const select = node('select', {id: 'sure' + i, 'data-k': 'sure' + i, 'aria-label': 'How sure are you?'},
    node('option', {value: ''}, 'Choose'), ...[10, 20, 30, 40, 50, 60, 70, 80, 90].map(n => node('option', {value: String(n)}, `${n} % sure`)));
  select.value = c.sure ? String(c.sure) : '';
  select.onchange = () => { c.sure = select.value ? Number(select.value) : ''; commit(); };
  return select;
}
function day6(r) {
  const spent = () => r.options.reduce((sum, o) => sum + o.tokens, 0);
  const left = 100 - spent();
  const MAX_OPTIONS = 5;
  let name = '';
  const addName = n => { n = n.trim(); if (!n || r.options.length >= MAX_OPTIONS || r.options.some(o => o.name.toLowerCase() === n.toLowerCase())) return false; r.options.push({name: n, tokens: 0, cost: ''}); return true; };
  const addOption = () => { if (addName(name)) { change(); const next = $('option'); if (next) next.focus(); } };
  const input = field('option', 'Something to give your time to in 2027', '', v => { name = v; }, {maxlength: 80});
  input[1].onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addOption(); } };
  const give = (o, by) => { o.tokens = Math.max(0, Math.min(o.tokens + by, o.tokens + (100 - spent()))); change(); };
  const chosen = r.commitments.map(c => c.option);
  const values = (record(5).keep || []).filter(v => !r.options.some(o => o.name.toLowerCase() === v.toLowerCase()));
  // fill up to three commitments with the options that got the most tokens, never removing one already chosen
  const topThree = () => {
    const free = r.options.filter(o => o.tokens > 0 && !chosen.includes(o.name)).sort((x, y) => y.tokens - x.tokens);
    free.slice(0, 3 - chosen.length).forEach(o => r.commitments.push({option: o.name, why: '', step: '', date: '', sign: ''}));
    change();
  };
  const canFill = chosen.length < 3 && r.options.some(o => o.tokens > 0 && !chosen.includes(o.name));
  return [
    card('Spend your tokens',
      node('p', {class: 'muted'}, 'Spread 100 tokens of time and energy across what you want to focus on in 2027. More tokens means more focus.'),
      node('p', {class: 'left', role: 'status'}, `${left} left`),
      values.length > 0 && r.options.length < MAX_OPTIONS && node('div', {class: 'row'}, button('Add my values', () => { values.forEach(addName); change(); }, 'pill small', {'data-k': 'addvalues'}),
        node('span', {class: 'muted caption'}, values.join(', '))),
      input, node('div', {class: 'row end'}, node('span', {class: 'muted caption'}, `${r.options.length} of ${MAX_OPTIONS} options`), button('Add option', addOption, 'pill', {disabled: r.options.length >= MAX_OPTIONS})),
      r.options.map((o, i) => node('div', {class: 'option'},
        node('strong', null, o.name),
        node('span', {class: 'row tight'},
          button('−5', () => give(o, -5), 'pill small quiet', {'aria-label': `5 fewer for ${o.name}`, disabled: !o.tokens, 'data-k': 'less' + i}),
          button('+5', () => give(o, 5), 'pill small quiet', {'aria-label': `5 more for ${o.name}`, disabled: !left, 'data-k': 'more' + i}),
          button('Remove', () => { r.options.splice(i, 1); r.commitments = r.commitments.filter(c => c.option !== o.name); change(); }, 'pill small quiet')),
        node('span', {class: 'count'}, String(o.tokens)),
        node('div', {class: 'bar', 'aria-hidden': 'true'}, node('span', {style: `width:${o.tokens}%`}))))),
    card('Up to three commitments',
      r.options.length ? node('div', {class: 'row'}, r.options.map(o => button(o.name, () => {
        if (chosen.includes(o.name)) r.commitments = r.commitments.filter(c => c.option !== o.name);
        else r.commitments.push({option: o.name, why: '', step: '', date: '', sign: ''});
        change();
      }, 'pill', {'aria-pressed': String(chosen.includes(o.name)), disabled: !chosen.includes(o.name) && chosen.length >= 3, 'data-k': 'c' + o.name}))) : node('p', {class: 'muted'}, 'Add options above, then choose from them.'),
      canFill && node('div', {class: 'row'}, button('Use my top three', topThree, 'pill small', {'data-k': 'topthree'}), node('span', {class: 'muted caption'}, 'The options with the most tokens.')),
      r.commitments.map((c, i) => node('div', {class: 'commit'}, node('h3', null, c.option),
        node('div', {class: 'two'},
          node('div', null, field('step' + i, 'First step', c.step, v => { c.step = v; commit(); })),
          node('div', null, field('date' + i, 'By when', c.date, v => { c.date = v; commit(); }, {type: 'date'}))),
        field('predict' + i, 'By 27 June 2027, this will be true:', c.predict || '', v => { c.predict = v; commit(); }, {rows: 2, maxlength: 300, placeholder: 'Something you could check, like “I have run 10 km without stopping”'}),
        node('label', {for: 'sure' + i}, 'How sure are you?'),
        sureSelect(c, i)))),
    card('Not doing in 2027', bullets('notdoing', 'What you are saying no to', r.notdoing, v => { r.notdoing = v; commit(); }))
  ];
}

/* ---------- day 7: the letter ---------- */
function envelope(open) {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 -46 220 180'); svg.setAttribute('class', 'envelope' + (open ? ' open' : '')); svg.setAttribute('aria-hidden', 'true');
  for (const [tag, attrs] of [['rect', {class: 'body', x: 10, y: 20, width: 200, height: 110, rx: 8}], ['path', {class: 'flap', d: 'M10 20L110 82 210 20z'}], ['circle', {class: 'seal', cx: 110, cy: 78, r: 14}]]) {
    const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); svg.append(n);
  }
  return svg;
}
function day7(r) {
  const commitments = record(6).commitments;
  const rows = commitments.length ? commitments.map(c => c.option) : ['Your plan'];
  const art = envelope(!r.sealed);
  return [
    node('article', {class: 'card letter'},
      node('h2', null, 'Imagine it is June 2027'),
      node('p', {class: 'muted'}, 'Your plan did not happen. Write to yourself in December: what got in the way?'),
      node('p', {class: 'muted caption'}, 'This letter is private. It stays on this page and is not part of your report or the print.'),
      field('letter', 'Dear me,', r.letter, v => { r.letter = v; commit(); }, {rows: 8, maxlength: 6000})),
    card('When it gets in the way',
      node('p', {class: 'muted'}, commitments.length ? 'One obstacle and one plan for each commitment.' : 'Day 6 has no commitments yet, so plan for the year as a whole.'),
      rows.map((name, i) => {
        const p = r.plans[name] || {obstacle: '', iff: '', then: ''};
        const keep = (k, v) => { p[k] = v; r.plans[name] = p; commit(); };
        return node('div', {class: 'commit'}, node('h3', null, name),
          field('obstacle' + i, 'The likeliest obstacle', p.obstacle, v => keep('obstacle', v)),
          node('div', {class: 'two'},
            node('div', null, field('iff' + i, 'If…', p.iff, v => keep('iff', v))),
            node('div', null, field('then' + i, 'then I will…', p.then, v => keep('then', v)))));
      })),
    card(null, art,
      node('p', {class: 'muted centre'}, r.sealed ? 'Sealed. It stays on this page, and you can open the seal again any time.' : 'Seal the letter when it says what you mean.'),
      node('div', {class: 'row centre'},
        button(r.sealed ? 'Open the seal' : 'Seal the letter', () => {
          r.sealed = !r.sealed; commit(); art.classList.toggle('open', !r.sealed);
          setTimeout(redraw, reduced() ? 150 : 700);
        }, 'pill', {'data-k': 'seal'}),
        node('a', {class: 'pill', href: '#report'}, 'See your report')))
  ];
}

const ACTIVITIES = {2: day2, 3: day3, 4: day4, 5: day5, 6: day6, 7: day7};

/* ---------- the report ---------- */
function renderReport() {
  const [two, four, five, six, seven] = [2, 4, 5, 6, 7].map(record);
  const own = {sentence: '', text: '', ...store.get('report')};
  const keep = patch => store.set('report', {...store.get('report'), ...patch});
  const draftBox = node('div', {class: 'report-actions draft-tools'});
  const talks = store.get('talk') || {};
  const asks = [1, 2, 3, 4, 5, 6, 7].map(n => [n, ((talks[n] || {}).said || []).filter(t => t.a)]).filter(([, said]) => said.length);
  const carries = [1, 2, 3, 4, 5, 6, 7].map(n => [n, String((talks[n] || {}).carry || '').trim()]).filter(([, t]) => t);
  const blank = day => node('p', {class: 'blank-line'}, `Left blank. Day ${day} fills this.`);
  const list = (items, day, tag = 'ul') => items.length ? node(tag, null, items.map(i => node('li', null, i))) : blank(day);
  const section = (title, ...body) => [node('h3', null, title), ...body];
  const top = (side, key) => two.items.filter(i => (i.sort === side || i.sort === 'both') && i[key]).slice(0, 3).map(i => i.text);
  const lines = text => text.split('\n').map(t => t.replace(/^\s*•\s*/, '').trim()).filter(Boolean);
  const strip = node('ol', {class: 'months', 'aria-label': 'The weather of your twelve months'});
  monthStrip(strip);

  $('sheet').replaceChildren(...[
    node('h2', null, 'Seven days on 2026'),
    strip,
    node('label', {class: 'sr', for: 'sentence'}, '2026 in one sentence'),
    node('input', {id: 'sentence', type: 'text', maxlength: 300, autocomplete: 'off', placeholder: '2026 in one sentence', value: own.sentence, oninput: e => keep({sentence: e.target.value})}),
    own.text ? reportText(own, keep) : null,
    draftBox,
    carries.length ? section('What I take into 2027', node('ul', null, carries.map(([n, t]) => node('li', null, node('strong', null, `Day ${n}: `), t)))) : null,
    node('div', {class: 'two'},
      node('div', null, section('Top gains', list(top('gain', 'topGain'), 2))),
      node('div', null, section('Top costs', list(top('cost', 'topCost'), 2)))),
    section('Three patterns', list(four.patterns.filter(p => p.text).map(p => p.verdict ? `${p.verdict}: ${p.text}` : p.text), 4)),
    section('What I value', five.keep.length ? node('p', null, five.keep.join(' · ')) : blank(5)),
    section('Commitments for 2027', six.commitments.length ? six.commitments.map(c => {
      const p = seven.plans[c.option] || {};
      return node('div', null, node('p', null, node('strong', null, c.option)), node('ul', null, [
        c.why && `Why: ${c.why}`,
        c.step && `First step: ${c.step}${c.date ? ` (by ${new Date(c.date + 'T12:00').toLocaleDateString('en-GB', {day: 'numeric', month: 'long', year: 'numeric'})})` : ''}`,
        p.obstacle && `Obstacle: ${p.obstacle}`,
        (p.iff || p.then) && `If ${p.iff}, then I will ${p.then}`,
        c.predict && `By 27 June 2027: ${c.predict}${c.sure ? ` (${c.sure} % sure)` : ''}`,
        c.sign && `Working if: ${c.sign}`
      ].filter(Boolean).map(t => node('li', null, t))));
    }) : blank(6)),
    section('Not doing in 2027', list(lines(six.notdoing), 6)),
    section('Beyond 2027', five.regret ? node('p', null, `At 80, I would regret not ${five.regret.replace(/^at 80,? i would regret not\s*/i, '')}`) : blank(5)),
    asks.length ? section('Questions and my answers', asks.map(([n, said]) => [node('h4', null, `Day ${n}, ${CHAT_DAYS[n - 1]}`), said.map(t => node('div', {class: 'qa'}, node('p', {class: 'q'}, (t.lens ? `[${lensLabel(t.lens)}] ` : '') + t.q), node('p', null, t.a)))])) : null,
    four.missing && four.missing.a ? section('What my answers left out', node('p', null, node('strong', null, four.missing.question)), node('p', null, four.missing.a)) : null,
    section('Reviews', node('ul', null, node('li', null, '31 January 2027, 15 minutes'), node('li', null, '27 June 2027, 45 minutes')), predictionCheck(six))
  ].flat(Infinity).filter(Boolean));
  if (gemini.on && !GUEST) reportDraftTools(draftBox, own, keep);
}

// on 27 June: mark each prediction right, partly right or wrong, next to how sure you were
function predictionCheck(six) {
  const rows = six.commitments.filter(c => c.predict);
  if (!rows.length) return null;
  return node('div', {class: 'check'}, node('h4', null, 'Check my predictions on 27 June'),
    rows.map((c, i) => {
      const select = node('select', {id: 'result' + i, 'aria-label': `How it went: ${c.option}`},
        ...[['', 'Not checked yet'], ['right', 'Right'], ['partly', 'Partly'], ['wrong', 'Wrong']].map(([v, t]) => node('option', {value: v}, t)));
      select.value = c.result || '';
      select.onchange = () => { const now = record(6); const hit = now.commitments.find(x => x.option === c.option); if (hit) { hit.result = select.value; store.set('day6', now); } };
      return node('div', {class: 'check-row'}, node('p', null, node('strong', null, c.option), ': ', c.predict, c.sure ? ` (${c.sure} % sure)` : ''), select);
    }));
}

// the report text: your own words, kept as paragraphs; edit them in place
function reportText(own, keep) {
  const wrap = node('div', {class: 'report-text'});
  const show = () => {
    wrap.replaceChildren(...own.text.split('\n\n').filter(Boolean).map(t => node('p', null, t)),
      node('div', {class: 'report-actions'}, button('Edit this text', edit, 'pill small quiet')));
  };
  const edit = () => {
    const area = node('textarea', {rows: 14, maxlength: 12000, 'aria-label': 'Report text', value: own.text});
    area.oninput = () => { own.text = area.value; keep({text: area.value}); };
    wrap.replaceChildren(area, node('div', {class: 'report-actions'}, button('Done', () => { own.text = area.value.trim(); keep({text: own.text}); own.text ? show() : renderReport(); }, 'pill small')));
    area.focus();
  };
  show();
  return wrap;
}

// Gemini writes a draft from the whole week. It is shown first and only kept if you say so.
function reportDraftTools(box, own, keep) {
  const note = node('p', {class: 'muted caption', role: 'status'});
  const ask = button(own.text ? 'Draft again with Gemini' : 'Draft my report with Gemini', async () => {
    ask.disabled = true; note.className = 'muted caption'; note.textContent = '';
    preview.replaceChildren(loader('Reading all seven days and your answers…'));
    gemini.notify = text => preview.replaceChildren(loader(text));
    try {
      const draft = await draftReport({gemini, get: id => store.get(id)});
      note.textContent = own.text || own.sentence ? 'Here is a draft. Keeping it replaces your sentence and text above.' : 'Here is a draft. Nothing is saved until you keep it.';
      preview.replaceChildren(node('p', null, node('strong', null, draft.sentence)), ...draft.text.split('\n\n').map(t => node('p', null, t)),
        node('div', {class: 'row'}, button('Keep this draft', () => { keep(draft); renderReport(); }, 'pill primary small'), button('Discard', () => { preview.replaceChildren(); note.textContent = ''; }, 'pill small quiet')));
    } catch (error) { preview.replaceChildren(); note.className = 'msg problem'; note.textContent = error.message; }
    gemini.notify = null; ask.disabled = false;
  }, 'pill small');
  const preview = node('div', {class: 'draft-preview'});
  box.replaceChildren(ask, note, preview);
}
