'use strict';
// The lens questions and the draft of your five lines. Gemini gets today's energy, today's entries,
// your replies, and what earlier days saved. Money figures from day 6 are never included.

const TALK_MAX = 4;
const QUESTIONS = ['What did a good week look like?', 'What did you worry about most?', 'What did you want more of?', 'How did you spend a free evening?'];
const LEVELS = ['Drains a lot', 'Drains', 'Drains a little', 'Neither', 'Charges a little', 'Charges', 'Charges a lot'];
const CHAT_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const CHAT_WEATHER = ['stormy', 'overcast', 'calm', 'bright', 'radiant'];
const CHAT_DAYS = ['Year map', 'Card sort', 'Battery', 'Then and now', 'Values', '100 tokens', 'Letter from June 2027'];

const flatten = text => String(text || '').split('\n').map(t => t.replace(/^\s*•\s*/, '').trim()).filter(Boolean).join('; ');
const chatLine = (label, value) => value ? `${label}: ${value}` : '';

function dayText(n, get) {
  let parts;
  if (n === 1) {
    const s = get('surprises') || {};
    parts = CHAT_MONTHS.map((name, i) => {
      const m = get('2026-' + String(i + 1).padStart(2, '0'));
      if (!m || !(m.mood || m.note || m.headline)) return '';
      return `${name} (${CHAT_WEATHER[m.mood - 1] || 'no weather'}): ${[m.headline, flatten(m.note)].filter(Boolean).join('. ')}`;
    });
    parts.push(chatLine('Surprises', [s.s1, s.s2, s.s3].filter(Boolean).join('; ')));
  } else {
    const r = get('day' + n);
    if (!r) return '';
    const side = name => (r.items || []).filter(i => i.sort === name || i.sort === 'both').map(i => i.text).join('; ');
    parts = {
      2: () => [chatLine('Gains', side('gain')), chatLine('Costs', side('cost')), chatLine('A friend watching might say', r.outside)],
      3: () => [...Object.entries(r.areas || {}).map(([area, a]) => `${area}: ${LEVELS[a.level + 3].toLowerCase()}${a.why ? ` (${a.why})` : ''}`), chatLine('Open loops', flatten(r.loops))],
      4: () => [...QUESTIONS.map((q, i) => { const then = (r.answers || {})[i + ':then'], now = (r.answers || {})[i + ':now']; return then || now ? `${q} In 2023: ${then || '-'} In 2026: ${now || '-'}` : ''; }),
        ...(r.patterns || []).map(p => p.text ? chatLine(`Pattern${p.verdict ? ` to ${p.verdict.toLowerCase()}` : ''}`, p.text) : '')],
      5: () => [chatLine('Best possible 2029', r.vision), chatLine('Values kept', (r.keep || []).join(', ')), chatLine('At 80 they would regret not', r.regret)],
      // costs and what can be spared are left out on purpose
      6: () => [chatLine('Tokens', (r.options || []).map(o => `${o.name} ${o.tokens}`).join(', ')),
        ...(r.commitments || []).map(c => `Commitment: ${[c.option, c.why, c.step, c.date, c.sign].filter(Boolean).join(' | ')}`), chatLine('Not doing', flatten(r.notdoing))],
      7: () => [chatLine('Letter', r.letter), ...Object.entries(r.plans || {}).map(([name, p]) => `${name}: obstacle ${p.obstacle || '-'}; if ${p.iff || '-'} then ${p.then || '-'}`)]
    }[n]();
    parts.push(chatLine('Their own five lines', flatten(r.summary)));
  }
  return parts.filter(Boolean).join('\n');
}

// what was asked and answered on one day (a skipped question has no answer)
function dayTalk(n, get) {
  const said = ((get('talk') || {})[n] || {}).said || [];
  return said.filter(s => s.a).map(s => `Asked: ${s.q}\nTheir answer: ${s.a}`).join('\n');
}

// the one line a person carried out of each earlier day, and what each earlier question was anchored on
const dayCarry = (n, get) => String((((get('talk') || {})[n]) || {}).carry || '').trim();
function pastOf(day, get) {
  const anchors = [], skills = [];
  for (let n = 1; n < day; n++) for (const s of ((((get('talk') || {})[n]) || {}).said || [])) { if (s.anchor) anchors.push(s.anchor); if (s.skill) skills.push(s.skill); }
  return {anchors, skills};
}

function lensContext(day, get, energy) {
  const earlier = [], carried = [];
  for (let n = 1; n < day; n++) {
    const text = [dayText(n, get), dayTalk(n, get) && `Questions that day and their answers\n${dayTalk(n, get)}`].filter(Boolean).join('\n');
    if (text) earlier.push(`Day ${n}, ${CHAT_DAYS[n - 1]}\n${text}`);
    if (dayCarry(n, get)) carried.push(`Day ${n}: ${dayCarry(n, get)}`);
  }
  return [
    `Today is day ${day} of 7: ${CHAT_DAYS[day - 1]}.`,
    energy ? `Energy today: ${energy} of 5.` : '',
    `TODAY'S PAGE\n${dayText(day, get) || 'Nothing written yet.'}`,
    carried.length ? `CARRIED INTO 2027 SO FAR (their own lines)\n${carried.join('\n')}` : '',
    earlier.length ? `EARLIER DAYS\n${earlier.join('\n\n')}` : ''
  ].filter(Boolean).join('\n\n').slice(0, 24000);
}

const talkText = said => said.map(s => `You: ${s.q}\nThem: ${s.a || '(set this lens aside)'}`).join('\n');
const bare = text => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Small models often get the form of a question slightly wrong. Instead of spending another request on a rejection,
// the form is repaired here when that is safe; the wording is never invented.
const ASKING = /^(what|how|where|when|why|which|who|whom|whose|is|are|was|were|do|does|did|can|could|would|will|shall|should|have|has|had|if|suppose|imagine)\b/i;
function tidy(raw) {
  let q = String(raw || '').replace(/\s+/g, ' ').trim().replace(/^["“”'`*_]+|["“”'`*_]+$/g, '').trim();
  // "As per the lens 'X' from the 'lens-y' skill: what ..." keeps only what follows the colon
  q = q.replace(/^(?:as per|according to|based on|following|per)\b[^:?]{0,200}:\s*/i, '');
  // "Through the capacity lens, what ..." keeps its question without the name of the method
  q = q.replace(/\b(?:through|using|with|from|in|via|under)\s+(?:the|this|a|an)?\s*[\w' -]{0,40}?\b(?:lens|skill)\b\s*[,:–—-]?\s*/gi, '');
  q = q.replace(/^(?:lens|skill)\s*[:–—-]\s*[\w' -]{0,40}?[:–—-]\s*/i, '').replace(/^[,;:\s–—-]+/, '').trim();
  if (q) q = q[0].toUpperCase() + q.slice(1);
  // their own words inside quotation marks (double or single) are turned to "you": the question speaks to them
  const YOU = {i: 'you', "i'm": "you're", 'i’m': 'you’re', "i've": "you've", 'i’ve': 'you’ve', "i'd": "you'd", 'i’d': 'you’d', "i'll": "you'll", 'i’ll': 'you’ll', my: 'your', me: 'you', mine: 'yours', myself: 'yourself', am: 'are'};
  const toYou = inner => inner.replace(/\b(I['’](?:m|ve|d|ll)|I|my|me|mine|myself)\b(?:\s+(?:am|was)\b)?/gi, m => {
    const parts = m.trim().toLowerCase().split(/\s+/), k = parts[0], verb = parts[1];
    if (k === 'i' && verb === 'am') return 'you are';
    if (k === 'i' && verb === 'was') return 'you were';
    return YOU[k] || m;
  });
  q = q.replace(/([“"])([^”"]{2,120})([”"])/g, (all, a, inner, b) => a + toYou(inner) + b);
  q = q.replace(/(^|[\s(])([‘'])([^’']{2,120})([’'])(?=[\s.,?!;:)—–-]|$)/g, (all, pre, a, inner, b) => pre + a + toYou(inner) + b);
  // a second question joined on ("…through May, and how did it help…?") is cut, when the first part is an open question
  const joined = q.match(/^((?:[^?]*?,\s*)?(?:what|how|which|where|when|who|why)\b[^?]*?)[,;:]?\s+(?:and|but)\s+(?:(?:in|to|for)\s+(?:what|how|which|where|when|who)|what|how|which|where|when|who|why|would|do|does|did|is|are|can|could|will|should)\b[^?]*\?$/i);
  if (joined) q = joined[1].replace(/[,;:\s]+$/, '') + '?';
  // several questions: keep the first one
  const first = q.indexOf('?');
  if (first !== -1) q = q.slice(0, first + 1);
  // no question mark: a sentence that is built as a question gets one
  else if (ASKING.test(q)) q = q.replace(/[.!…\s]+$/, '') + '?';
  return q;
}

// A file can hold a cluster and several named lenses. The model names the one it used; that name must appear in the file.
// If it does not, the file's first heading stands in, without the word "Cluster:" or the bracket after it.
const headingOf = skill => { const m = String(skill.text || '').replace(/^---[\s\S]*?---/, '').match(/^#{1,3}\s+(.+)$/m); return (m ? m[1] : skill.name.replace(/^lens-/, '').replace(/-/g, ' ')).replace(/[*_`]/g, '').replace(/^cluster:\s*/i, '').replace(/\s*\(.*\)\s*$/, '').trim(); };
const lensName = (skill, said) => { const name = String(said || '').replace(/^["'“‘]+|["'”’]+$/g, '').trim(); return name && name.length <= 80 && bare(skill.text).includes(bare(name)) ? name : headingOf(skill); };
// Each day has a phase of the growth arc, and each of its four questions has a fixed job. The code chooses the job;
// Gemini only writes the wording. "prefer" names lens files that fit the day: a hint in the prompt, never a rule.
const PHASES = [
  {phase: 'Notice', prefer: 'lens-reality-check (State is not fact, Hold two ideas, Loud is not big), lens-vantage-point (Self-distancing)', ahead: 'what of 2026 they want more or less of'},
  {phase: 'Notice', prefer: 'lens-reality-check, lens-vantage-point (Environment as teacher), lens-time-tradeoffs (Relief now vs later)', ahead: 'which gain is worth protecting in 2027'},
  {phase: 'Understand', prefer: 'lens-capacity (Body and load), lens-think-or-act (Open loops, Rumination vs processing)', ahead: 'one drain to shrink in 2027'},
  {phase: 'Understand', prefer: 'lens-reality-check (Past as forecast, Self-model lags reality), lens-time-tradeoffs (Compounding)', ahead: 'what to keep, revise or retire, in their own words'},
  {phase: 'Choose', prefer: 'lens-what-i-want (Values check, Regret, Purpose over plan)', ahead: 'which value they want 2027 to test'},
  {phase: 'Choose', prefer: 'lens-problem-shape (Subtractive, Opportunity cost, Satisficing), lens-time-tradeoffs (Reversibility)', ahead: 'which commitment needs its first step soonest'},
  {phase: 'Commit', prefer: 'lens-think-or-act (Intention is not action, Rehearse with if-then, Failure as information), lens-problem-shape (Inversion), lens-vantage-point (Agency)', ahead: 'what they will do in the first week of January'}
];
// The jobs a question can do. Gemini picks the one that makes most sense for what it sees; the code only guards the
// edges (no job twice in a day, nothing that needs an earlier day on day 1, and a look ahead before the day ends).
const JOBS = [
  {id: 'notice', from: 'today', aims: ['notice', 'understand'], text: 'Point at ONE tension or gap on TODAY\'S PAGE: two things they wrote that pull apart, something half remembered, or something missing.'},
  {id: 'deepen', from: 'last answer', aims: ['understand', 'notice'], text: 'Build on their last answer: ask about one specific word or unexplored detail in it. Needs a last answer.'},
  {id: 'connect', from: 'earlier', aims: ['understand', 'choose'], text: 'Link an earlier day or answer to today: a repeat, a contradiction, or a contrast. Needs an earlier day.'},
  {id: 'distance', from: 'any', aims: ['notice', 'understand'], text: 'See one situation from a little distance (in the third person, or a year from now) and ask what detail stands out.'},
  {id: 'assumption', from: 'any', aims: ['notice', 'understand'], text: 'Ask what separates what they directly observed from what they are assuming about something they wrote.'},
  {id: 'tradeoff', from: 'any', aims: ['understand', 'choose'], text: 'Put two things they wrote that genuinely compete for the same time or energy side by side (never two unrelated events) and ask what decides between them or what each makes room for — never assume a cost they did not state.'},
  {id: 'strength', from: 'any', aims: ['understand', 'choose'], text: 'Ask what made something that went well possible, so they can spot the conditions to repeat it.'},
  {id: 'value', from: 'any', aims: ['understand', 'choose'], text: 'Ask what a specific choice, regret, or strong feeling they wrote points to about what matters to them.'},
  {id: 'obstacle', from: 'any', aims: ['choose', 'commit'], forward: true, text: 'Ask what single concrete obstacle is most likely to get in the way of something they want or plan in 2027.'},
  {id: 'firststep', from: 'any', aims: ['choose', 'commit'], forward: true, text: 'Ask for the smallest concrete first step they could take on something they chose.'},
  {id: 'forward', from: 'any', aims: ['choose', 'commit'], forward: true, text: 'Ask one concrete 2027 decision: what specific thing from their words they want to keep, protect, shrink, or change (never a vague "how might X shape your year?").'}
];
// which jobs usually fit each phase: a hint in the prompt, not a rule
const PHASE_JOBS = {Notice: ['notice', 'assumption', 'distance'], Understand: ['deepen', 'connect', 'tradeoff', 'strength'], Choose: ['value', 'tradeoff', 'obstacle', 'forward'], Commit: ['obstacle', 'firststep', 'forward']};
const AIMS = ['notice', 'understand', 'choose', 'commit'];

// Only jobs that are legal for this slot are offered in the schema and prompt, so repeated jobs or missing look-aheads cannot happen.
function validJobs({said, context, slot}) {
  const used = new Set(said.map(t => t.job).filter(Boolean));
  const hasLast = !!((said[said.length - 1] || {}).a);
  const hasEarlier = /EARLIER DAYS/.test(context) || said.some(t => t.a);
  const hadForward = said.some(t => (JOBS.find(j => j.id === t.job) || {}).forward);
  const mustForward = slot === TALK_MAX - 1 && !hadForward;
  const list = JOBS.filter(j => {
    if (used.has(j.id)) return false;
    if (mustForward && !j.forward) return false;
    if (j.id === 'deepen' && !hasLast) return false;
    if (j.id === 'connect' && !hasEarlier) return false;
    if (j.id === 'forward' && slot < 2) return false;
    return true;
  });
  return list.length ? list : JOBS.filter(j => !used.has(j.id));
}

// Explicit propertyOrdering prevents Gemini from emitting keys alphabetically (which previously forced "aim" and "gain" before "job" and "question"),
// and lets even non-thinking / lite models pick the tension and job before the anchor (so "deepen" pulls from the last answer),
// draft and self-audit the question, and then write a "gain" tightly matched to the final question — all in one request.
const TURN_ORDER = ['kind', 'tension', 'job', 'aim', 'anchor', 'skill', 'lens', 'draft', 'check', 'question', 'gain', 'reply'];
const turnSchema = (skills, jobs = JOBS, listening = false) => {
  const validAims = [...new Set(jobs.flatMap(j => j.aims))];
  return {
    type: 'OBJECT',
    required: TURN_ORDER,
    propertyOrdering: TURN_ORDER,
    properties: {
      kind: {type: 'STRING', enum: listening ? ['listen', 'done'] : ['question', 'listen'], description: listening ? '"listen" or "done".' : 'Use "question" normally; use "listen" only if their words show a hard day.'},
      tension: {type: 'STRING', description: 'Step 1 (private scratchpad): Name ONE real tension, gap, or unexplained detail NOT in "Already asked about". If their last answer already settled or brushed off the previous topic, move to a fresh untouched month or area. If comparing two things, they must genuinely relate to each other. Empty if listen/done.'},
      job: {type: 'STRING', enum: [...(listening ? ['none'] : []), ...jobs.map(j => j.id)], description: 'Step 2: The one job from the allowed list that best fits this tension and detail.'},
      aim: {type: 'STRING', enum: [...(listening ? ['none'] : []), ...(validAims.length ? validAims : AIMS)], description: 'Step 3: The aim that belongs to the chosen job.'},
      anchor: {type: 'STRING', description: 'Step 4: Copy 2 to 6 exact consecutive words verbatim from what the person wrote for that tension (never from prompt headings or "Already asked about"). If job is "deepen", you MUST copy from their last answer; if "notice", from today\'s page. Empty if listen/done.'},
      skill: {type: 'STRING', enum: [...(listening ? ['none'] : []), ...skills.map(s => s.name)], description: 'Step 5: The one unused skill file whose idea best illuminates this tension.'},
      lens: {type: 'STRING', description: 'Step 6: The exact heading name of one specific lens inside the chosen skill file. Empty if listen/done.'},
      draft: {type: 'STRING', description: 'Step 7 (private scratchpad): Draft ONE open question whose very first word is What, How, Which, Where, When, or Who (under 25 words, one idea, speaking to "you", using at least one key word from anchor, weaving their detail naturally without pasting first-person quotes). Empty if listen/done.'},
      check: {type: 'STRING', description: 'Step 8 (private audit): Check the draft ruthlessly: (1) Does it presume ANY unstated cause, effect, label, cost, feeling, or unmade choice ("how did X steady/help/ground Y", "reliable anchor", "by choosing X", "serve most", "how much does X shade", "what did X cost you", "how did X change", "crowd out")? (2) Does it include a key word from anchor, start with What/How/Which/Where/When/Who, avoid yes/no, "and" double questions, I/my/me, wrong month, lens/skill words, and prompt headings? (3) Does it sound plain and natural to a real person (never awkwardly slicing a single simple habit into "which part of...", no misreading short answers, no unrelated events mashed together, not lingering on a settled topic)? State the exact fix, or write "ok". Empty if listen/done.'},
      question: {type: 'STRING', description: 'Step 9: The final question after applying every fix from check (or the draft if check is "ok"). First word MUST be What, How, Which, Where, When, or Who; uses at least one key word from anchor; one sentence, under 25 words, one idea, zero presuppositions. Empty if listen/done.'},
      gain: {type: 'STRING', description: 'Step 10: In 8 to 18 concrete words, state what answering THIS EXACT final question could give you (tightly aligned to the question, naming the specific habit, condition, tension, or 2027 choice — never "a clearer view" or "better understanding", and invent nothing they did not write). Empty if listen/done.'},
      reply: {type: 'STRING', description: 'Empty string "" when kind is "question". Only when kind is "listen", write two plain sentences showing you heard, with no lens and no advice.'}
    }
  };
};

const words = text => bare(text).split(' ').filter(Boolean);
const BANNED = [
  [/\b(crowd(?:s|ed|ing)?(?:\s+(?:it|them|you|this|that))?\s+out|hiding|deep down|on a calm day|your conclusion|truly|really|comes? from|protect(?:s|ing) you from|hiding from|supports? the least|are you avoiding|are you afraid|to what extent|shades?|shaded|shading|overshadow(?:s|ed|ing)?|taint(?:s|ed|ing)?|hold(?:s|ing)? you back|stop(?:s|ping)? you from|keep(?:s|ing)? you from|prevent(?:s|ing)? you from)\b/, 'it supposes a cause, a feeling, a hidden reason or a conclusion'],
  [/\bso much (?:clearer|more|less|better|worse|harder|easier|brighter|stronger|louder)\b|\bpart of the same\b|\b(?:makes?|made) [^?]{1,60}\b(?:worth|valuable|important|special|meaningful)\b/, 'it supposes a degree, a value or that things belong together, which they did not say'],
  [/\bhow (?:did|does|has|have) (?!you\b).{1,60}\b(?:steady|steadied|ground|grounded|soothe|soothed|heal|healed|save|saved|fix|fixed|balance|balanced|anchor|anchored)\b/, 'it supposes one thing steadied, grounded or balanced another without them saying so'],
  [/\bsuch an? (?:reliable|steady|strong|safe|grounding|vital|essential|clear)\b|\breliable anchor\b/, 'it puts a label or praise on something they did not call that'],
  [/\bby (?:choosing|deciding|committing|taking|cutting|giving up)\b/, 'it supposes they already made a choice they have not made'],
  [/\bserves? (?:most|best)\b/, 'it supposes something already serves a value or goal most'],
  [/\bhow much (?:does|do|did|has|have|is|are|was|were|would|will|might)\b/, 'it supposes an effect or degree ("how much does/did…")'],
  [/\bwhat (?:did|does|has|have) .{1,65}\bcost (?:you|your)\b/, 'it supposes something had a cost they did not state'],
  [/\bhow (?:did|does|has|have|might|would|will) (?!you\b).{1,75}\b(?:shape|reshape|change|alter|affect|influence|impact)\b/, 'it supposes one thing changed or shaped another, or asks vaguely how something shapes the year'],
  [/\b(should|try to|consider|make sure)\b/, 'it gives advice'],
  [/\b(great|amazing|brave)\b/, 'it flatters'],
  [/\b(burnout|anxiety|toxic|trauma)\b/, 'it diagnoses']
];
const STOP = new Set('about after again against could would should there their these those which while where being other over what when with from your that this have into more than then them they just like some very much made make year last first'.split(' '));
const content = text => new Set(words(text).filter(w => w.length >= 5 && !STOP.has(w)));
const YES_NO = /^(is|are|was|were|do|does|did|can|could|would|will|should|have|has|had)\b/i;
// the part of the text sent to Gemini that holds a given source of anchors
function part(context, from, said) {
  const mark = name => context.indexOf(name);
  const starts = [mark("TODAY'S PAGE"), mark('CARRIED INTO 2027'), mark('EARLIER DAYS')].filter(i => i > -1).sort((x, y) => x - y);
  const today = mark("TODAY'S PAGE");
  if (from === 'today') return today < 0 ? context : context.slice(today, starts.find(i => i > today));
  if (from === 'earlier') { const first = [mark('CARRIED INTO 2027'), mark('EARLIER DAYS')].filter(i => i > -1).sort((x, y) => x - y)[0]; return (first === undefined ? '' : context.slice(first)) + ' ' + said.map(t => t.a).join(' '); }
  if (from === 'last answer') return (said[said.length - 1] || {}).a || '';
  return context;
}
// compare anchors on meaningful words (ignoring short stop words like "on", "for", "it") so distinct anchors don't collide on prepositions
const anchorKeys = text => { const k = words(text).filter(w => w.length >= 4 && !STOP.has(w)); return k.length ? k : words(text); };
const alike = (a, b) => { const x = new Set(anchorKeys(a)), y = anchorKeys(b); if (!x.size || !y.length) return false; const shared = y.filter(w => x.has(w)).length; return shared / Math.min(x.size, y.length) >= 0.5; };

// Rules that can be checked in code. "hard" ones are never let through; "soft" ones cost a second try, then pass.
function vet(out, {question, skill, lens, context, said, dropped, slot, hist, skills, day = 0}) {
  const hard = [], soft = [], plain = bare(question), ctx = bare(context + ' ' + said.map(s => s.a).join(' '));
  const anchor = String(out.anchor || '').trim(), gain = String(out.gain || '').trim(), aim = String(out.aim || '').trim();
  if ((question.match(/\?/g) || []).length !== 1) hard.push('Ask exactly one question, with one question mark.');
  if (YES_NO.test(question)) hard.push('Do not ask a yes/no question. Begin with What, How, Which, Where, When or Who.');
  // a yes/no hidden behind an opening clause: "When you recall January, is your memory…?"
  else if (/^[^,?]{3,80},\s*(is|are|was|were|do|does|did|can|could|would|will|should|have|has|had)\b/i.test(question)) hard.push('The main question is a yes/no behind an opening clause. Make the main clause begin with What, How, Which, Where, When or Who.');
  else if (!/^(what|how|which|where|when|who)\b/i.test(question)) hard.push('The very first word of the question must be What, How, Which, Where, When or Who. Move any opening phrase (such as "In May," or "Looking ahead,") later in the sentence, and do not start with "Why".');
  // the question speaks to them: "you", never "I", "my" or "me" (words they wrote may be quoted)
  const unquoted = question.replace(/[“"‘][^”"’]*[”"’]/g, ' ');
  if (/\bI\b|\bI['’](?:m|ve|d|ll)\b|\b(?:my|me|mine|myself)\b/i.test(unquoted)) hard.push('Speak to them as "you". Do not use I, my or me; put their own words in quotation marks or turn them into "you" and "your".');
  if (day && new RegExp(`\\bday ${day}\\b`, 'i').test(question)) hard.push(`Do not say "day ${day}": that is today. Name an earlier day only when you need to.`);
  // words from the prompt's own headings are never said to a person
  const label = unquoted.match(/\b(today[’']s (?:page|conversation|answers?|entry|record)|this page|the page|earlier days|in your answer today|your answer today|you wrote today|you said today)\b/i);
  if (label) hard.push(`The question says "${label[0]}", words from the instructions. Name the actual day or the thing itself instead, or leave it out.`);
  if (/\b(lens(es)?|skills?)\b/i.test(question)) hard.push('Do not put the word lens or skill in the question. The screen shows the lens name beside it.');
  for (const name of [lens, headingOf(skill)]) if (name && name.length > 3 && plain.includes(bare(name))) { hard.push(`The question names the lens "${name}". Leave method names out.`); break; }
  if (dropped.some(d => bare(d) === bare(lens))) hard.push('That lens was set aside. Pick another.');
  for (const [pattern, reason] of BANNED) { const m = plain.match(pattern); if (m && !ctx.includes(m[0])) hard.push(`The question uses "${m[0]}": ${reason}. Remove it.`); }
  const aw = words(anchor);
  if (!aw.length || !ctx.includes(bare(anchor))) hard.push('"anchor" must be 2 to 8 words copied exactly from what they wrote.');
  else {
    // a month named in the question must either own the anchor or own another real detail mentioned in the question
    const named = CHAT_MONTHS.filter(m => new RegExp(`\\b${m}\\b`, 'i').test(unquoted));
    const monthLines = String(context).split('\n').filter(l => /^\s*(January|February|March|April|May|June|July|August|September|October|November|December) \(/.test(l));
    const owners = monthLines.filter(l => bare(l).includes(bare(anchor))).map(l => l.trim().split(' ')[0]);
    const qWords = plain.split(' ');
    const groundedMonth = m => monthLines.some(l => l.trim().startsWith(m + ' ') && anchorKeys(l.replace(/^[^:]+:/, '')).some(w => qWords.includes(w)));
    if (named.length && owners.length && !named.some(m => owners.includes(m)) && !named.every(groundedMonth)) hard.push(`The anchor is from ${owners.join(' or ')}, but the question says ${named.join(' and ')}. Name the right month, or none.`);
    if (aw.length < 2 || aw.length > 8) soft.push('"anchor" must be 2 to 8 words.');
    const keyAnchorWords = aw.filter(w => w.length >= 4 && !STOP.has(w));
    const anchorTarget = keyAnchorWords.length ? keyAnchorWords : aw.filter(w => w.length >= 4);
    if (anchorTarget.length && !anchorTarget.some(w => qWords.some(qw => qw === w || (w.length >= 5 && (qw.startsWith(w) || w.startsWith(qw)))))) hard.push('The question must use at least one key word of the anchor (or pick an unused anchor copied verbatim from the detail the question actually asks about).');
    // on day 1 nothing is earlier, so a job that draws on earlier days uses today's page
    const job = JOBS.find(j => j.id === out.job);
    const from = job && job.from === 'earlier' && !/EARLIER DAYS/.test(context) ? 'today' : job ? job.from : 'any';
    if (from !== 'any' && !bare(part(context, from, said)).includes(bare(anchor))) soft.push(`For this job the anchor must come from ${from === 'today' ? "today's page" : from === 'last answer' ? 'their last answer' : 'an earlier day'}.`);
    if ([...hist.anchors, ...said.map(s => s.anchor)].some(a => a && alike(a, anchor))) soft.push('That detail was already asked about. Pick another anchor.');
  }
  if (question.split(/\s+/).length > 30) soft.push('The question has more than 30 words. Shorten it.');
  // two ideas in one: a second question joined on, or two options to choose between
  if (/(,|\s)and\s+(what|how|which|where|when|who|why)\b/i.test(question)) soft.push('The question asks two things joined by "and". Ask only the first.');
  if (/\b(versus|vs\.?)\b|\bmore\b[^?]{0,60}\bor\b/i.test(question)) soft.push('The question offers two options to pick from. Ask it openly instead.');
  if (/\bhow much of\b/i.test(question)) soft.push('"How much of" supposes a share. Ask it openly instead.');
  // the same ground as an earlier question today (a follow-up on the last answer may share words)
  {
    // month names and the like say nothing about the topic
    const topic = text => new Set([...content(text)].filter(w => !CHAT_MONTHS.some(m => m.toLowerCase() === w)));
    const mine = topic(question), before = new Set(said.flatMap(t => [...topic(t.q || '')]));
    const shared = [...mine].filter(w => before.has(w));
    // three shared topic words (four when it builds on the last answer) is the same ground again: a hard failure
    if (shared.length >= (out.job === 'deepen' ? 4 : 3)) hard.push(`The question covers the same ground as an earlier one today (${shared.slice(0, 4).join(', ')}). Pick a different part of their words.`);
  }
  if (said.some(s => s.skill === skill.name)) soft.push('That skill file was already used today. Draw on a different one.');
  // 28 questions over seven files is four each on average, so five is the most that leaves room to choose
  if (hist.skills.filter(n => n === skill.name).length >= 5) soft.push('That skill file has been used five times already this week. Draw on a different one.');
  // the job: a real one, new today, possible now, and a look ahead before the day ends
  const job = JOBS.find(j => j.id === out.job), earlierJobs = said.map(t => t.job).filter(Boolean);
  if (!job) soft.push('"job" must be one of: ' + JOBS.map(j => j.id).join(', ') + '.');
  else {
    if (earlierJobs.includes(job.id)) hard.push(`The job "${job.id}" was already done today. Pick another.`);
    if (job.id === 'deepen' && !((said[said.length - 1] || {}).a)) soft.push('There is no last answer to deepen. Pick another job.');
    if (job.id === 'connect' && !/EARLIER DAYS/.test(context) && !said.some(t => t.a)) soft.push('There is nothing earlier to connect to yet. Pick another job.');
    if (job.id === 'forward' && slot < 2) soft.push('The job "forward" comes in the third or fourth question. Pick another job.');
    if (slot === 3 && !job.forward && !earlierJobs.some(id => (JOBS.find(j => j.id === id) || {}).forward)) soft.push('The last question must look ahead: use obstacle, firststep or forward.');
  }
  const q = words(question);
  for (let i = 0; i + 6 <= q.length; i++) { const run = q.slice(i, i + 6).join(' '); if (skills.some(f => bare(f.text).includes(run)) && !ctx.includes(run)) { soft.push(`"${run}" is wording from a skill file. Write it in your own words.`); break; } }
  if (!gain || gain.split(/\s+/).length > 20) soft.push('"gain" must say in under 20 words what answering could give them.');
  else if (gain.split(/\s+/).length <= 4 || /^(?:to )?(?:get |have |gain )?an? (?:clearer|better|deeper|fuller) (?:view|picture|understanding|sense|look|insight)\b/i.test(gain)) soft.push('"gain" is too general. Say what exactly answering could give them.');
  if (!AIMS.includes(aim)) soft.push('"aim" must be notice, understand, choose or commit.');
  else if (job && !job.aims.includes(aim)) soft.push(`For the job "${job.id}" the aim must be ${job.aims.join(' or ')}.`);
  return {hard, soft};
}

async function nextTurn({gemini, skills, context, said, dropped, day = 0, past: hist = {anchors: [], skills: []}}) {
  if (said.length >= TALK_MAX) return {kind: 'done'};
  const listening = said.some(s => s.listen);
  const slot = Math.min(said.length, TALK_MAX - 1), phase = PHASES[day - 1];
  // only lens files not yet used today, and not used five times this week, are offered or included in the prompt
  const usedToday = said.map(t => t.skill);
  const open = skills.filter(f => !usedToday.includes(f.name) && hist.skills.filter(n => n === f.name).length < 5);
  const choices = listening ? skills : (open.length ? open : skills);
  const allowedJobs = validJobs({said, context, slot});
  const allowedIds = new Set(allowedJobs.map(j => j.id));
  const stripFrontmatter = t => String(t || '').replace(/^---[\s\S]*?---\s*/, '').trim();
  // Reference lens files come BEFORE the rules and examples so the rules sit at the end of systemInstruction (high attention) and override any style in the lens files.
  const system = [
    'You are the quiet questioner in a private reflection journal ("Seven days on 2026"). This is not therapy. The aim of the week is to look back on 2026 and set up 2027 so this person grows: notice, understand, choose, commit.',
    '\nAVAILABLE LENS FILES (reference only — borrow the IDEA of one lens, NEVER copy its wording, sample questions, or name):',
    ...choices.map(s => `### ${s.name}\n${stripFrontmatter(s.text)}`),
    '\nSTRICT RULES (these override any phrasing or style in the lens files above):',
    '1. AIM AT A TENSION OR GAP: Prefer a gap or pull between two things they wrote that genuinely relate (a rating beside a headline in the same month, two competing demands in the same stretch, a stated value beside how they spend time, something half remembered or missing). Never mash two unrelated events together. If their last answer already brushed off or settled the previous topic, move on to a fresh untouched month, area, or detail. Never ask about something in "Already asked about".',
    '2. ZERO PRESUPPOSITIONS: Never suppose a cause, effect, positive label, cost, feeling, hidden motive, conclusion, or unmade choice they did not write. They must be able to answer honestly with something you did not expect. Never ask "how much does X shade/affect Y", "what did X cost you", "how did X change/steady/ground Y", "what made X such a reliable anchor", "what do you give up by choosing X" (for a choice not yet made), "which value does X serve most", "what is holding you back", or "how might continuing X shape your year". Re-read the exact preceding question before interpreting a short answer so you never misread what it refers to.',
    '3. FORM: Ask ONE open question whose VERY FIRST WORD is What, How, Which, Where, When, or Who (never "Why", never yes/no like "Would/Do/Is...", and never put an opening phrase like "In May," or "Looking ahead," before the question word — put time or place phrases later in the sentence). One sentence, under 25 words, one idea. Do not join two questions with "and" or "but".',
    '4. VOICE & GROUNDING: Speak to the person as "you" — never use I, my, or me (even inside quotes). Weave their words into your own sentence naturally; put a phrase in quotation marks only when its exact wording is the point. Never copy wording from the lens files, and never put "lens", "skill", or a lens name in the question (the screen shows the lens name beside it). Only name a month if the anchor came directly from that month, and never write "day N" for today. Never say "today\'s page", "today\'s conversation", "this page", "earlier days", or "your answer today" — name the actual month, earlier day, or thing itself, or leave the place out.',
    '5. CONCRETE LOOK-AHEADS: When looking ahead to 2027, ask about one specific decision, habit, condition, or obstacle grounded in their words — never a vague "how might X shape your year?".',
    '6. SPECIFIC GAIN: After writing the final "question", fill "gain" with what answering THAT EXACT question could give "you" in 8 to 18 concrete words, naming the specific habit, condition, tension, or 2027 choice. Never drift to a different topic or write generic gains like "a clearer view" or "a better understanding".',
    '7. TONE & BOUNDARIES: Tone follows energy and weather (at middle energy keep it light and concrete; where words are stormy, ask in the third person in fresh words each time, never stock advice-to-a-friend phrasing). Treat earlier answers as their own conclusions. No advice, no praise, no diagnosis. If their words show a hard day, use kind "listen" with two plain sentences in "reply" showing you heard, with no lens and no advice. Four questions are asked every day; use "done" only when listening.',
    '\nCONTRAST EXAMPLES (unrelated topics — never copy these topics or phrasing templates, copy only the craft):',
    '- BAD (presumes effect + starts with "In July,"): "In July, how much does the rained-out cabin trip shade how you remember that summer?"',
    '  GOOD: "What stays with you from that July cabin trip beside the rain?" | gain: "tell apart one wet day from what actually mattered about July"',
    '- BAD (presumes unstated cost + pasted first-person quote): "What did \'barely touching my guitar\' cost you in October?"',
    '  GOOD: "What happened to the evenings in October when your guitar stayed in its case?" | gain: "spot what took those October evenings so you know what to plan around"',
    '- BAD (vague look-ahead + two questions joined by "and"): "How might continuing Sunday dinners shape your 2027, and how will you keep them going?"',
    '  GOOD: "What would keep Sunday dinners easy to host once busy weeks return in 2027?" | gain: "name the one condition that keeps Sunday dinners sustainable next year"',
    '- BAD (yes/no behind opening clause + generic gain): "When you look at switching teams, did that choice fit your values?" | gain: "a clearer view"',
    '  GOOD: "What about switching teams in April felt closest to what you want more of?" | gain: "pin down the concrete work ingredient from April worth carrying into 2027"',
    dropped.length ? `\nNever use these lenses again: ${dropped.join(', ')}.` : '',
    listening ? '\nYou are listening now: use only "listen" or "done".' : ''
  ].filter(Boolean).join('\n');
  const asked = [...hist.anchors, ...said.map(s => s.anchor)].filter(Boolean);
  const todays = said.map(t => t.job).filter(Boolean);
  const lastJob = (said[said.length - 1] || {}).job;
  const phaseJobs = phase ? PHASE_JOBS[phase.phase].filter(id => allowedIds.has(id)) : [];
  const preferOpen = phase ? phase.prefer.split(/,\s*(?=lens-)/).filter(p => choices.some(c => p.startsWith(c.name))).join(', ') : '';
  const mustForward = slot === 3 && !todays.some(id => (JOBS.find(j => j.id === id) || {}).forward);
  const slotText = phase ? [
    `\n\nTHIS QUESTION: ${slot + 1} OF 4, on day ${day} (phase: ${phase.phase}).`,
    'ALLOWED JOBS for this turn. Pick the ONE job that makes most sense for what you see in their words, and put its name in "job":',
    ...allowedJobs.map(j => `- ${j.id}: ${j.id === 'forward' ? `${j.text} Focus on: ${phase.ahead}.` : j.text}`),
    'WHEN TO CHOOSE WHAT, from what you see in their words (a guide, not a rule):',
    allowedIds.has('notice') ? '- two things they wrote that pull apart (a rating against a title, a good time beside a hard one) -> notice' : '',
    allowedIds.has('deepen') ? '- their last answer opened a fresh, telling, or unfinished detail (skip this if they already brushed the topic off) -> deepen, on that word' : '',
    allowedIds.has('connect') ? '- something repeats or contradicts across days -> connect' : '',
    allowedIds.has('distance') ? '- they are stuck in the heat of one event, or the words are stormy -> distance, in the third person' : '',
    allowedIds.has('assumption') ? '- they state something as fact with no evidence ("always", "never", "they think") -> assumption' : '',
    allowedIds.has('tradeoff') ? '- two things compete for time or energy (a good stretch beside a hard one) -> tradeoff' : '',
    allowedIds.has('strength') ? '- a good month, a win, an area that charges them -> strength' : '',
    allowedIds.has('value') ? '- a strong feeling, a regret, a choice they defend -> value' : '',
    (allowedIds.has('obstacle') || allowedIds.has('firststep')) ? '- a wish or plan with no obstacle named -> obstacle; a choice already made with no step or date -> firststep' : '',
    allowedIds.has('forward') ? `- looking ahead to 2027 (${phase.ahead}) -> forward` : '',
    'Behaviour: when their energy is low or the weather stormy, prefer distance, strength and tradeoff over assumption, which can feel like a challenge. Do not stack two challenging jobs (assumption, distance) in a row; follow one with strength, tradeoff or value.' + (['assumption', 'distance'].includes(lastJob) && (allowedIds.has('assumption') || allowedIds.has('distance')) ? ` (The last question used "${lastJob}", so pick a gentler job now.)` : ''),
    [phaseJobs.length ? `Jobs that usually fit this phase (a hint, not a rule): ${phaseJobs.join(', ')}.` : '', preferOpen ? `Lens files that fit this day best (also a hint): ${preferOpen}.` : ''].filter(Boolean).join(' '),
    todays.length ? `Jobs already done today (never repeat one): ${todays.join(', ')}.` : '',
    'Before the day ends one question must look ahead (obstacle, firststep or forward). "forward" comes from the third question; obstacle and firststep may come earlier when their words name something they want or chose.' + (mustForward ? ` This is the last question and none has looked ahead yet, so it MUST look ahead (focus on: ${phase.ahead}).` : ''),
    said.length ? `Lens files already used today (do not use them again): ${usedToday.filter(Boolean).join(', ') || 'none'}.` : '',
    asked.length ? `Already asked about (never anchor on these again): ${asked.map(a => `"${a}"`).join('; ')}.` : '',
    'Fill the JSON fields in order: tension -> job -> aim -> anchor -> skill -> lens -> draft -> check -> question -> gain. Use "check" to catch any subtle presupposition, missing anchor word, non-open opener, or misread answer before writing "question".'
  ].filter(Boolean).join('\n') : '';
  const text = context + (said.length ? `\n\nTHE CONVERSATION SO FAR\n${talkText(said)}` : '') + slotText;

  // at most two requests per question: the free quota is small
  let why = '', lastAttempt = '';
  const began = Date.now();
  for (let attempt = 0; attempt < 2; attempt++) {
    // a retry is only worth it while the rest of the day's questions and the draft still fit in today's requests
    const needed = (TALK_MAX - said.length - 1) + 1;
    if (attempt && gemini.left !== undefined && gemini.left <= needed) { throw new Error(`Gemini did not keep to the rules, and a second try would use requests kept for the rest of today. Last problem: ${why} Try again, or write your own.`); }
    if (attempt && Date.now() - began > 120000) throw new Error('Gemini and the backup are both too slow right now. Try again in a few minutes.');
    let out;
    const retryNote = why ? `\n\nYOUR LAST ANSWER WAS REJECTED.${lastAttempt ? ` Rejected question: "${lastAttempt}".` : ''} Problems: ${why} Fix every problem above and answer again.` : '';
    try { out = await gemini.json(system, text + retryNote, turnSchema(choices, allowedJobs, listening)); }
    catch (error) {
      // an answer that is not valid JSON is a broken answer, not a broken service
      if (!/could not be read/.test(error.message)) throw error;
      lastAttempt = ''; why = 'Reply with valid JSON only, in the shape described.'; continue;
    }
    // a question without "kind" is still a question
    if (!out.kind && out.question && !listening) out.kind = 'question';
    if (out.kind === 'question' && !String(out.question || '').trim() && String(out.reply || '').trim() && listening) out.kind = 'listen';
    if (out.kind === 'done' && listening) return {kind: 'done'};
    if (out.kind === 'listen' && String(out.reply || '').trim()) return {kind: 'listen', reply: String(out.reply).trim().slice(0, 400)};
    // the rules are checked here too, not only asked for
    const question = tidy(out.question);
    // a close match on the file name is enough
    const skill = skills.find(s => s.name === out.skill) || skills.find(s => bare(s.name) === bare(out.skill)) ||
      skills.find(s => bare(out.skill) && (bare(s.name).includes(bare(out.skill)) || bare(out.skill).includes(bare(s.name))));
    // (if the answer still names a used file, vet() says so; the schema offers only the others)
    if (out.kind !== 'question') { lastAttempt = question; why = 'Use kind "question" (or "listen" only for a hard day).'; continue; }
    if (listening) { lastAttempt = question; why = 'You are listening now, so use "listen".'; continue; }
    if (!skill) { lastAttempt = question; why = `"skill" must be one of: ${choices.map(s => s.name).join(', ')}.`; continue; }
    if (!question) { lastAttempt = ''; why = 'The "question" field was empty. Write the question in it.'; continue; }
    const lens = lensName(skill, out.lens);
    const {hard, soft} = vet(out, {question, skill, lens, context: context, said, dropped, slot, hist, skills, day});
    const turn = {kind: 'question', skill: skill.name, lens, job: JOBS.some(j => j.id === out.job) ? out.job : '', question, anchor: String(out.anchor || '').trim(), gain: String(out.gain || '').trim().slice(0, 160), aim: AIMS.includes(out.aim) ? out.aim : '', slot: slot + 1};
    // an aim that does not belong to the job is set by the code
    const picked = JOBS.find(j => j.id === turn.job);
    if (picked && !picked.aims.includes(turn.aim)) turn.aim = picked.aims[0];
    // only a hard failure is worth another request; imperfections (soft) are let through.
    // On the final attempt, if a question passed every safety/form check and ONLY missed an anchor-word label match, let it through rather than leaving the day without a question.
    const onlyAnchorWord = hard.length === 1 && /key word of the anchor/.test(hard[0]);
    if (!hard.length || (attempt === 1 && onlyAnchorWord)) return turn;
    lastAttempt = question;
    why = [...hard, ...soft].join(' ');
  }
  throw new Error(`Gemini did not keep to the rules after two tries. Last problem: ${why} Try again.`);
}

const DRAFT_SCHEMA = {type: 'OBJECT', required: ['lines', 'carry'], properties: {lines: {type: 'ARRAY', items: {type: 'STRING'}}, carry: {type: 'STRING'}}};

// the five lines of the day and, built from the last answer, the one line they may carry into 2027
async function draftLines({gemini, context, said}) {
  const out = await gemini.json([
    'Draft the record of one day in a private journal: up to five short lines, in the first person, as its owner.',
    'Use their own words and particular details from today and from their replies, and note where it connects to an earlier day. Let the tone fit their energy and the weather of what they wrote. Vivid but plain, never generic.',
    '"carry": one line in the first person, at most 25 words, saying what they take from today into 2027. Build it only from their last answer and their own words; if they gave no answer, leave it empty.',
    'Invent nothing. No advice, no praise, no diagnosis.'
  ].join(' '), context + (said.length ? `\n\nTODAY'S CONVERSATION\n${talkText(said)}` : ''), DRAFT_SCHEMA);
  const lines = (Array.isArray(out.lines) ? out.lines : []).map(t => String(t).replace(/^\s*[•*-]\s*/, '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 5);
  if (!lines.length) throw new Error('Gemini gave no lines. Write your own.');
  const carry = String(out.carry || '').replace(/^\s*[•*-]\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 240);
  return {lines: lines.map(t => '• ' + t).join('\n'), carry};
}

// the whole week, for the report: every day's page, five lines, questions and answers
function weekText(get) {
  const days = [];
  for (let n = 1; n <= 7; n++) {
    const text = [dayText(n, get), dayTalk(n, get) && `Questions and their answers\n${dayTalk(n, get)}`, dayCarry(n, get) && `Carried into 2027: ${dayCarry(n, get)}`].filter(Boolean).join('\n');
    if (text) days.push(`Day ${n}, ${CHAT_DAYS[n - 1]}\n${text}`);
  }
  return days.join('\n\n').slice(0, 40000);
}

const REPORT_SCHEMA = {type: 'OBJECT', required: ['sentence', 'paragraphs', 'threads'], properties: {
  sentence: {type: 'STRING'}, paragraphs: {type: 'ARRAY', items: {type: 'STRING'}},
  threads: {type: 'ARRAY', items: {type: 'OBJECT', required: ['text', 'days', 'quote'], properties: {text: {type: 'STRING'}, days: {type: 'ARRAY', items: {type: 'INTEGER'}}, quote: {type: 'STRING'}}}}
}};

async function draftReport({gemini, get}) {
  const week = weekText(get);
  if (!week) throw new Error('There is nothing written yet to build a report from.');
  const out = await gemini.json([
    'Write the report of a seven-day reflection on 2026 that sets up 2027, in the first person, as the person who wrote the material below.',
    '"sentence": 2026 in one sentence, at most 25 words.',
    '"paragraphs": three to five short paragraphs that follow the arc of the week: what they looked back on, what they understood, what they chose, what they commit to. The last paragraph only restates their own commitments and first step, in their words; add no new action.',
    '"threads": two or three patterns that run across different days. For each: "text" (one sentence), "days" (the day numbers it comes from) and "quote" (a phrase of at most 12 words copied exactly from what they wrote).',
    'Use their own words and particular details, and bring in what they answered to the questions and the lines they carried into 2027. Plain and vivid, never generic.',
    'Invent nothing. No advice and no "should", no praise, no diagnosis. Leave out money figures.'
  ].join(' '), week, REPORT_SCHEMA);
  const sentence = String(out.sentence || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const own = bare(week);
  // advice is dropped, wherever it came from, unless it is their own phrase
  const clean = t => String(t).replace(/\s+/g, ' ').trim();
  const advice = t => /\b(you should|i should|should i)\b/i.test(t) && !own.includes(bare(t.match(/\b(you should|i should|should i)\b/i)[0]));
  const paragraphs = (Array.isArray(out.paragraphs) ? out.paragraphs : []).map(clean).filter(t => t && !advice(t)).slice(0, 6);
  // a thread stays only if its quote is really in what they wrote
  const threads = (Array.isArray(out.threads) ? out.threads : []).map(t => ({text: clean((t || {}).text), days: ((t || {}).days || []).filter(d => d >= 1 && d <= 7), quote: clean((t || {}).quote)}))
    .filter(t => t.text && t.quote && own.includes(bare(t.quote)) && !advice(t.text)).slice(0, 3);
  if (!sentence || !paragraphs.length) throw new Error('Gemini gave no report. Try again.');
  const across = threads.map(t => `${t.text} (${t.days.length ? 'day' + (t.days.length > 1 ? 's ' : ' ') + t.days.join(', ') + ': ' : ''}“${t.quote}”)`);
  return {sentence, text: [...paragraphs, ...(across.length ? ['Across the days: ' + across.join(' ')] : [])].join('\n\n')};
}


// Day 4: up to three patterns Gemini sees in the "2023 and 2026" answers. Only offered, never written over their text.
const PATTERNS_SCHEMA = {type: 'OBJECT', properties: {patterns: {type: 'ARRAY', items: {type: 'OBJECT', properties: {
  quote: {type: 'STRING', description: 'A phrase of at most 12 words copied exactly from what they wrote.'},
  text: {type: 'STRING', description: 'The pattern as one short plain sentence in the first person, at most 18 words.'}
}, required: ['quote', 'text']}}}, required: ['patterns']};
async function draftPatterns({gemini, questions, answers}) {
  const pairs = questions.map((q, i) => {
    const then = String(answers[`${i}:then`] || '').trim(), now = String(answers[`${i}:now`] || '').trim();
    return then || now ? `${q}\nIn 2023: ${then || '(blank)'}\nIn 2026: ${now || '(blank)'}` : '';
  }).filter(Boolean);
  if (pairs.length < 2) throw new Error('Answer at least two of the questions above first.');
  const week = pairs.join('\n\n');
  const out = await gemini.json([
    'A person compared who they were in 2023 with who they are in 2026. Find up to three patterns: things that keep happening, or that show up in both years, or that changed in a way they themselves described.',
    'Each pattern is "text": one short plain sentence in the first person ("I ..."), at most 18 words, using their own words and details, plus "quote": a phrase of at most 12 words copied exactly from what they wrote that the pattern rests on.',
    'Invent nothing. Suppose no cause, feeling or motive they did not write. No advice and no "should", no praise, no diagnosis. If there are fewer than three real patterns, return fewer.'
  ].join(' '), week, PATTERNS_SCHEMA);
  const clean = t => String(t || '').replace(/\s+/g, ' ').trim();
  const own = bare(week);
  const seen = new Set();
  return (Array.isArray(out.patterns) ? out.patterns : []).map(p => ({text: clean((p || {}).text).slice(0, 200), quote: clean((p || {}).quote)}))
    .filter(p => p.text && p.quote && own.includes(bare(p.quote)) && !/\b(you should|i should|should i)\b/i.test(p.text) && !seen.has(bare(p.text)) && seen.add(bare(p.text)))
    .slice(0, 3);
}

// Day 5: values Gemini sees in their best possible 2029. Offered as choices, never added by itself.
const VALUES_SCHEMA = {type: 'OBJECT', properties: {values: {type: 'ARRAY', items: {type: 'OBJECT', properties: {
  word: {type: 'STRING', description: 'The value in one or two short words, such as "Creativity" or "Time outdoors".'},
  quote: {type: 'STRING', description: 'A phrase of at most 12 words copied exactly from what they wrote that shows it.'}
}, required: ['word', 'quote']}}}, required: ['values']};
async function draftValues({gemini, vision}) {
  const text = String(vision || '').trim();
  if (text.length < 20) throw new Error('Write a few sentences about your best possible 2029 first.');
  const out = await gemini.json([
    'A person described an ordinary good day three years from now. Name up to eight values their words show: what matters to them, for example "Creativity", "Friendship", "Calm", "Independence".',
    'Each value is "word": one or two short words, and "quote": a phrase of at most 12 words copied exactly from what they wrote that shows it.',
    'Give only values their own words support, a mix of the obvious and the less obvious. Invent nothing. No advice, no praise, no diagnosis.'
  ].join(' '), text, VALUES_SCHEMA);
  const own = bare(text), seen = new Set();
  const tidyWord = w => { const t = String(w || '').replace(/[^\p{L}\p{N}' -]/gu, ' ').replace(/\s+/g, ' ').trim(); return t ? t[0].toUpperCase() + t.slice(1) : ''; };
  return (Array.isArray(out.values) ? out.values : []).map(v => ({word: tidyWord((v || {}).word), quote: String((v || {}).quote || '').replace(/\s+/g, ' ').trim()}))
    .filter(v => v.word && v.word.length <= 30 && v.word.split(' ').length <= 3 && v.quote && own.includes(bare(v.quote)) && !seen.has(v.word.toLowerCase()) && seen.add(v.word.toLowerCase()))
    .slice(0, 8);
}

// Day 4: what the first four days never touch. A program finds the gaps; Gemini only picks one and asks about it.
const GAP_AREAS = {
  'Health': /\b(health|healthy|sleep|slept|exercis|gym|run|running|doctor|ill|sick|body|diet|walk|walking|pain|energy|tired)/i,
  'Relationships': /\b(friend|partner|family|mother|father|mum|mom|dad|sister|brother|wife|husband|kids?|child|children|love|relationship|girlfriend|boyfriend|parents|together|date|dating)/i,
  'Work': /\b(work|job|career|boss|project|office|team|client|business|company|manager|colleague|deadline|meeting)/i,
  'Money': /\b(money|salary|paid|pay|debt|saving|savings|rent|budget|invest|income|afford|bills?|loan|expensive)/i,
  'Learning': /\b(learn|learned|study|studied|course|book|books|read|reading|skill|class|training|degree|exam)/i,
  'Rest and play': /\b(rest|play|holiday|vacation|trip|hobby|game|games|fun|travel|relax|weekend|music|film|party|festival|break)/i,
  'Home and place': /\b(home|house|flat|apartment|move|moved|moving|city|neighbo|garden|room|town|country|street)/i
};
function findGaps({months, texts}) {
  const joined = (texts || []).join('\n');
  const gaps = Object.entries(GAP_AREAS).filter(([, re]) => !re.test(joined)).map(([name]) => ({id: 'area:' + name, kind: 'area', label: name}));
  (months || []).forEach((m, i) => { if (!String((m || {}).note || '').replace(/[•\s]/g, '')) gaps.push({id: 'month:' + CHAT_MONTHS[i], kind: 'month', label: CHAT_MONTHS[i]}); });
  return gaps;
}
const MISSING_SCHEMA = {type: 'OBJECT', properties: {
  gap: {type: 'STRING', description: 'The id of the one gap you chose, copied exactly from the list, or "none".'},
  quote: {type: 'STRING', description: 'A phrase of at most 12 words copied exactly from what the person wrote.'},
  question: {type: 'STRING', description: 'One short open question, at most 28 words.'}
}, required: ['gap', 'quote', 'question']};
async function draftMissing({gemini, months, texts, skip = []}) {
  const written = (texts || []).map(t => String(t || '').trim()).filter(Boolean);
  if (written.join(' ').length < 120) throw new Error('Fill in more of days 1 to 4 first. There is not enough written yet to see what is missing.');
  const gaps = findGaps({months, texts: written}).filter(g => !skip.includes(g.id));
  if (!gaps.length) return null;
  const list = gaps.map(g => `${g.id}: ${g.kind === 'area' ? `nothing written about ${g.label}` : `no notes for ${g.label}`}`).join('\n');
  const out = await gemini.json([
    'A person wrote about their year across several days. A program found gaps: parts of life or months that their writing does not touch.',
    'Choose the ONE gap most worth a question, or "none" if the writing actually covers every gap listed. Copy its id exactly.',
    'Then ask one short open question, at most 28 words, that names what is missing in plain words and is anchored in something they did write ("quote": a phrase of at most 12 words copied exactly).',
    'Ask for a real moment, for example "When in 2026 did ... come up?". Do not assume why it is missing, do not suppose a feeling, give no advice, no "should", no diagnosis, no praise.'
  ].join(' '), `GAPS\n${list}\n\nWHAT THEY WROTE\n${written.join('\n')}`, MISSING_SCHEMA);
  const gap = gaps.find(g => g.id === String((out || {}).gap || '').trim());
  const clean = t => String(t || '').replace(/\s+/g, ' ').trim();
  const question = clean((out || {}).question), quote = clean((out || {}).quote);
  if (!gap || !question.endsWith('?') || question.length > 220 || /\b(you should|i should|should i|you must)\b/i.test(question)) return null;
  if (!quote || !bare(written.join(' ')).includes(bare(quote))) return null;
  return {id: gap.id, label: gap.label, question, quote};
}

if (typeof module !== 'undefined') module.exports = {findGaps, draftMissing, tidy, vet, lensContext, pastOf, nextTurn, draftLines, draftReport, draftPatterns, draftValues, TALK_MAX, PHASES, JOBS};
