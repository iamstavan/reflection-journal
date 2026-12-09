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

function lensContext(day, get, energy) {
  const earlier = [];
  for (let n = 1; n < day; n++) {
    const text = [dayText(n, get), dayTalk(n, get) && `Questions that day and their answers\n${dayTalk(n, get)}`].filter(Boolean).join('\n');
    if (text) earlier.push(`Day ${n}, ${CHAT_DAYS[n - 1]}\n${text}`);
  }
  return [
    `Today is day ${day} of 7: ${CHAT_DAYS[day - 1]}.`,
    energy ? `Energy today: ${energy} of 5.` : '',
    `TODAY'S PAGE\n${dayText(day, get) || 'Nothing written yet.'}`,
    earlier.length ? `EARLIER DAYS\n${earlier.join('\n\n')}` : ''
  ].filter(Boolean).join('\n\n').slice(0, 24000);
}

const talkText = said => said.map(s => `You: ${s.q}\nThem: ${s.a || '(set this lens aside)'}`).join('\n');
const bare = text => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const TURN_SCHEMA = {type: 'OBJECT', required: ['kind'], properties: {
  kind: {type: 'STRING', enum: ['question', 'listen', 'done']},
  skill: {type: 'STRING'}, lens: {type: 'STRING'}, question: {type: 'STRING'}, reply: {type: 'STRING'}
}};

async function nextTurn({gemini, skills, context, said, dropped}) {
  if (said.length >= TALK_MAX) return {kind: 'done'};
  const listening = said.some(s => s.listen);
  const system = [
    'You are the quiet questioner in a private reflection journal. This is not therapy.',
    'Choose the next lens from the skill files below, based on what this person wrote today, how they just replied, their energy, and what they wrote on earlier days. The strongest fit goes first.',
    'Ask exactly one question. Build it on one particular thing they wrote, quoting or naming it, and let it follow from their last reply. Where an earlier day connects or contradicts, say so. Make it fresh and concrete, never generic. Invent nothing.',
    'Keep it short: one sentence, under 30 words, with one idea only. Never join several observations with "yet", "but" or dashes. Do not assume the answer: never write that one thing is "crowding out", "hiding" or "causing" another, and do not tell them what they feel or forget. Ask whether and how, in a way they can answer honestly with "no".',
    'The question must make sense on its own, with no explanation around it. Say what you mean in plain words: name the thing they wrote and the day or month it came from. Do not put the lens, the skill or any method in the question text; the screen shows the lens name beside it. Use no jargon from the skill files.',
    'Match the tone to their energy and the weather of what they wrote: lighter and slower when it is low or stormy.',
    'Never tell them what to want, never flatter, never diagnose, give no advice.',
    'If their words show a hard day, use kind "listen": two plain sentences in "reply" that show you heard, with no lens and no advice.',
    'Four questions are asked every day, so always ask the next one. Use "done" only when you are listening.',
    'For a question give "skill" (the skill name exactly), "lens" (a lens name exactly as that file writes it) and "question".',
    dropped.length ? `Never use these lenses again: ${dropped.join(', ')}.` : '',
    listening ? 'You are listening now: use only "listen" or "done".' : '',
    'SKILL FILES', ...skills.map(s => `### ${s.name}\n${s.text}`)
  ].filter(Boolean).join('\n');
  const text = context + (said.length ? `\n\nTHE CONVERSATION SO FAR\n${talkText(said)}` : '');

  let why = '';
  const began = Date.now();
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt && Date.now() - began > 120000) throw new Error('Gemini and the backup are both too slow right now. Try again in a few minutes.');
    const out = await gemini.json(system, text + (why ? `\n\nYOUR LAST ANSWER WAS REJECTED: ${why} Answer again and keep to every rule.` : ''), TURN_SCHEMA);
    if (out.kind === 'done' && listening) return {kind: 'done'};
    if (out.kind === 'listen' && String(out.reply || '').trim()) return {kind: 'listen', reply: String(out.reply).trim().slice(0, 400)};
    // the rules are checked here too, not only asked for
    const question = String(out.question || '').trim(), said_lens = String(out.lens || '').trim();
    // which skill it drew on only matters for setting a lens aside, so a close match is enough
    const skill = skills.find(s => s.name === out.skill) || skills.find(s => bare(s.name) === bare(out.skill)) ||
      skills.find(s => bare(out.skill) && (bare(s.name).includes(bare(out.skill)) || bare(out.skill).includes(bare(s.name)))) ||
      skills.find(s => bare(said_lens) && bare(s.text).includes(bare(said_lens)));
    const lens = said_lens && skill && bare(skill.text).includes(bare(said_lens)) ? said_lens : skill ? skill.name : '';
    if (out.kind !== 'question') why = 'Use kind "question" (or "listen" only for a hard day).';
    else if (listening) why = 'You are listening now, so use "listen".';
    else if (!skill) why = `"skill" must be one of: ${skills.map(s => s.name).join(', ')}.`;
    else if (dropped.some(d => bare(d) === bare(lens))) why = 'That lens was set aside. Pick another.';
    else if (/\b(lens(es)?|skills?)\b/i.test(question)) why = 'Do not put the word lens or skill in the question. The screen shows the lens name beside it.';
    else if (question.length > 600) why = 'The question was too long. Keep it under 600 characters.';
    else if ((question.match(/\?/g) || []).length !== 1) why = 'Ask exactly one question, with one question mark.';
    else return {kind: 'question', skill: skill.name, lens, question};
  }
  throw new Error(`Gemini did not keep to the rules after four tries. Last problem: ${why} Try again.`);
}

const DRAFT_SCHEMA = {type: 'OBJECT', required: ['lines'], properties: {lines: {type: 'ARRAY', items: {type: 'STRING'}}}};

async function draftLines({gemini, context, said}) {
  const out = await gemini.json([
    'Draft the record of one day in a private journal: up to five short lines, in the first person, as its owner.',
    'Use their own words and particular details from today and from their replies, and note where it connects to an earlier day. Let the tone fit their energy and the weather of what they wrote. Vivid but plain, never generic.',
    'Invent nothing. No advice, no praise, no diagnosis.'
  ].join(' '), context + (said.length ? `\n\nTODAY'S CONVERSATION\n${talkText(said)}` : ''), DRAFT_SCHEMA);
  const lines = (Array.isArray(out.lines) ? out.lines : []).map(t => String(t).replace(/^\s*[•*-]\s*/, '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 5);
  if (!lines.length) throw new Error('Gemini gave no lines. Write your own.');
  return lines.map(t => '• ' + t).join('\n');
}

// the whole week, for the report: every day's page, five lines, questions and answers
function weekText(get) {
  const days = [];
  for (let n = 1; n <= 7; n++) {
    const text = [dayText(n, get), dayTalk(n, get) && `Questions and their answers\n${dayTalk(n, get)}`].filter(Boolean).join('\n');
    if (text) days.push(`Day ${n}, ${CHAT_DAYS[n - 1]}\n${text}`);
  }
  return days.join('\n\n').slice(0, 40000);
}

const REPORT_SCHEMA = {type: 'OBJECT', required: ['sentence', 'paragraphs'], properties: {
  sentence: {type: 'STRING'}, paragraphs: {type: 'ARRAY', items: {type: 'STRING'}}
}};

async function draftReport({gemini, get}) {
  const week = weekText(get);
  if (!week) throw new Error('There is nothing written yet to build a report from.');
  const out = await gemini.json([
    'Write the report of a seven-day reflection on 2026, in the first person, as the person who wrote the material below.',
    '"sentence": 2026 in one sentence, at most 25 words. "paragraphs": four to six short paragraphs that follow the week from the year map to the letter.',
    'Use their own words and particular details, and bring in what they answered to the questions. Show where days connect or contradict each other. Plain and vivid, never generic.',
    'Invent nothing. No advice, no praise, no diagnosis. Leave out money figures.'
  ].join(' '), week, REPORT_SCHEMA);
  const sentence = String(out.sentence || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const paragraphs = (Array.isArray(out.paragraphs) ? out.paragraphs : []).map(t => String(t).replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 8);
  if (!sentence || !paragraphs.length) throw new Error('Gemini gave no report. Try again.');
  return {sentence, text: paragraphs.join('\n\n')};
}

if (typeof module !== 'undefined') module.exports = {lensContext, nextTurn, draftLines, draftReport, TALK_MAX};
