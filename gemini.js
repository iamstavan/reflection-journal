'use strict';
// Gemini is optional. The key stays in this browser, travels only in a header,
// and each call sends only what the current step needs.

const KEY_GEMINI = 'journal:gemini';
const DEFAULT_MODEL = 'gemini-3.8-flash';

const tag = (error, kind, status) => { error.kind = kind; error.status = status; return error; };
const pause = ms => new Promise(r => setTimeout(r, ms));

function createGemini({storage, backup = null, fetchFn = (...a) => fetch(...a)}) {
  const read = () => { try { return JSON.parse(storage.getItem(KEY_GEMINI)) || {}; } catch { return {}; } };
  const write = value => storage.setItem(KEY_GEMINI, JSON.stringify(value));

  async function call(key, model, action, body) {
    let res;
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 45000);
    try {
      res = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}${action}`, {
        method: body ? 'POST' : 'GET',
        signal: stop.signal,
        referrerPolicy: 'origin',              // lets you restrict the key to this website's address
        headers: {'x-goog-api-key': key, ...(body ? {'Content-Type': 'application/json'} : {})},
        ...(body ? {body: JSON.stringify(body)} : {})
      });
    } catch { clearTimeout(timer); throw tag(new Error(stop.signal.aborted ? 'Gemini took too long to answer. Try again.' : 'Could not reach Gemini. Check your connection.'), 'busy'); }
    // the timer keeps running while the answer is read, so a stalled body cannot hang the page
    if (res.ok) {
      try { return await res.json(); }
      catch { throw tag(new Error(stop.signal.aborted ? 'Gemini took too long to answer. Try again.' : 'Gemini’s answer could not be read.'), 'busy'); }
      finally { clearTimeout(timer); }
    }
    clearTimeout(timer);
    if (res.status === 404) throw tag(new Error(`Gemini has no model called “${model}”. Check the model name.`), 'missing');
    const detail = (((await res.json().catch(() => ({}))) || {}).error || {}).message || '';
    if (res.status === 429) throw tag(new Error(`Gemini’s limit is reached. Check your credits and spend cap in AI Studio.${detail ? ` (${detail.slice(0, 140)})` : ''}`), 'busy', res.status);
    if (res.status >= 500) throw tag(new Error(`Gemini is busy (error ${res.status}${detail ? `: ${detail.slice(0, 140)}` : ''}). Try again in a moment.`), 'busy', res.status);
    const why = detail;
    if (res.status === 400 && body && why && !/api key/i.test(why)) throw new Error(`Gemini refused the request: ${why.slice(0, 200)}`);
    throw new Error('Gemini did not accept this key. Check that all of it was copied and that its restrictions allow this website.');
  }

  // a busy or missing model is not the end: the backup model answers, then the first one is tried again
  let tell = () => {};
  async function ask(action, body) {
    const first = read().model || DEFAULT_MODEL, second = read().backup || DEFAULT_MODEL;
    const order = second !== first ? [first, second, first] : [first, first];
    let last;
    for (let i = 0; i < order.length; i++) {
      try { return await call(read().key, order[i], action, body); }
      catch (error) {
        last = error;
        if (error.kind !== 'busy' && error.kind !== 'missing') throw error;
        if (i < order.length - 1) { tell(order[i + 1] !== order[i] ? `Gemini is busy. Trying ${order[i + 1]}…` : 'Gemini is busy. Trying again…'); await pause(1500); }
      }
    }
    throw last;
  }

  // when every Gemini model has failed, the backup provider (if there is one) gets the same request
  async function withBackup(tryGemini, tryBackup) {
    try { return await tryGemini(); }
    catch (error) {
      if (!backup || !backup.hasKey || (error.kind !== 'busy' && error.kind !== 'missing')) throw error;
      tell('Gemini is not answering. Trying OpenRouter…');
      try { return await tryBackup(); }
      catch (second) { throw new Error(`${error.message} The backup, OpenRouter, failed too: ${second.message}`); }
    }
  }

  return {
    set notify(fn) { tell = fn || (() => {}); },
    get backup() { return read().backup || DEFAULT_MODEL; },
    setBackup(model) { const name = String(model || '').trim() || DEFAULT_MODEL; if (/^[\w.-]+$/.test(name)) write({...read(), backup: name}); },
    get hasKey() { return !!read().key; },
    get on() { const s = read(); return !!s.key && s.on !== false; },
    get model() { return read().model || DEFAULT_MODEL; },

    async connect(pasted, model) {
      const key = String(pasted || '').trim(), name = String(model || '').trim() || DEFAULT_MODEL;
      if (!key) throw new Error('Paste your Gemini key first, or skip AI.');
      if (!/^[\w.-]+$/.test(name)) throw new Error('A model name has only letters, numbers, dots and dashes.');
      await call(key, name, '');
      write({key, model: name, on: true});
    },
    setOn(on) { write({...read(), on}); },
    setModel(model) {
      const name = String(model || '').trim() || DEFAULT_MODEL;
      if (/^[\w.-]+$/.test(name)) write({...read(), model: name});
    },

    async title(notes, weather) {
      const system = [
        'You title one month of a private journal, like a chapter in a good memoir.',
        'Pick the most particular detail or tension in the notes and make a fresh, vivid title of two to six words: an image, a contrast or gentle wordplay, not a summary or a list.',
        'Invent no people, places or events. No praise, no advice, no diagnosis, no exclamation marks.',
        'Avoid stock phrases such as “new beginnings”, “journey” or “balance”.',
        weather ? `The writer called this month’s weather “${weather}”. Let that set the tone without naming it.` : '',
        'Reply with the title alone.'
      ].filter(Boolean).join(' ');
      const text = await withBackup(async () => {
        const answer = await ask(':generateContent', {systemInstruction: {parts: [{text: system}]}, contents: [{role: 'user', parts: [{text: notes}]}]});
        return (((answer.candidates || [])[0] || {}).content || {parts: []}).parts.map(p => p.text || '').join('');
      }, () => backup.text(system, notes));
      const title = text.trim().split('\n')[0].replace(/^["'“]+|["'”.]+$/g, '').slice(0, 120);
      if (!title) throw new Error('Gemini gave no title. Type your own.');
      return title;
    },

    // an answer in a fixed shape, for the lens questions and the draft
    json(system, text, schema) { return withBackup(() => this.geminiJson(system, text, schema), () => backup.json(system, text, schema)); },
    async geminiJson(system, text, schema) {
      let answer;
      try {
        answer = await ask(':generateContent', {
          systemInstruction: {parts: [{text: system}]},
          contents: [{role: 'user', parts: [{text}]}],
          generationConfig: {responseMimeType: 'application/json', responseSchema: schema}
        });
      } catch (error) {
        if (error.kind !== 'busy' || !(error.status >= 500)) throw error;
        // some models fail on a fixed answer shape; ask for the same JSON in words instead
        answer = await ask(':generateContent', {
          systemInstruction: {parts: [{text: `${system}\nReply with JSON only, shaped like this schema: ${JSON.stringify(schema)}`}]},
          contents: [{role: 'user', parts: [{text}]}],
          generationConfig: {responseMimeType: 'application/json'}
        });
      }
      const parts = (((answer.candidates || [])[0] || {}).content || {}).parts || [];
      try { return JSON.parse(parts.filter(p => !p.thought).map(p => p.text || '').join('')) || {}; }
      catch { throw new Error('Gemini’s answer could not be read.'); }
    },

    forget() { storage.removeItem(KEY_GEMINI); }
  };
}

if (typeof module !== 'undefined') module.exports = {createGemini, DEFAULT_MODEL};
