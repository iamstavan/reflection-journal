'use strict';
// Gemini is optional. The key stays in this browser, travels only in a header,
// and each call sends only what the current step needs.

const KEY_GEMINI = 'journal:gemini';
const DEFAULT_MODEL = 'gemini-3.8-flash';

function createGemini({storage, fetchFn = (...a) => fetch(...a)}) {
  const read = () => { try { return JSON.parse(storage.getItem(KEY_GEMINI)) || {}; } catch { return {}; } };
  const write = value => storage.setItem(KEY_GEMINI, JSON.stringify(value));

  async function call(key, model, action, body) {
    let res;
    try {
      res = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}${action}`, {
        method: body ? 'POST' : 'GET',
        referrerPolicy: 'origin',              // lets you restrict the key to this website's address
        headers: {'x-goog-api-key': key, ...(body ? {'Content-Type': 'application/json'} : {})},
        ...(body ? {body: JSON.stringify(body)} : {})
      });
    } catch { throw new Error('Could not reach Gemini. Check your connection.'); }
    if (res.ok) return res.json();
    if (res.status === 404) throw new Error(`Gemini has no model called “${model}”. Check the model name.`);
    if (res.status === 429) throw new Error('Gemini’s limit is reached. Check your credits and spend cap in AI Studio.');
    if (res.status >= 500) throw new Error('Gemini is busy. Try again in a moment.');
    const why = ((await res.json().catch(() => ({}))).error || {}).message || '';
    if (res.status === 400 && body && why && !/api key/i.test(why)) throw new Error(`Gemini refused the request: ${why.slice(0, 200)}`);
    throw new Error('Gemini did not accept this key. Check that all of it was copied and that its restrictions allow this website.');
  }

  return {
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
      const answer = await call(read().key, this.model, ':generateContent', {
        systemInstruction: {parts: [{text: [
          'You title one month of a private journal, like a chapter in a good memoir.',
          'Pick the most particular detail or tension in the notes and make a fresh, vivid title of two to six words: an image, a contrast or gentle wordplay, not a summary or a list.',
          'Invent no people, places or events. No praise, no advice, no diagnosis, no exclamation marks.',
          'Avoid stock phrases such as “new beginnings”, “journey” or “balance”.',
          weather ? `The writer called this month’s weather “${weather}”. Let that set the tone without naming it.` : '',
          'Reply with the title alone.'
        ].filter(Boolean).join(' ')}]},
        contents: [{role: 'user', parts: [{text: notes}]}]
      });
      const text = (((answer.candidates || [])[0] || {}).content || {parts: []}).parts.map(p => p.text || '').join('');
      const title = text.trim().split('\n')[0].replace(/^["'“]+|["'”.]+$/g, '').slice(0, 120);
      if (!title) throw new Error('Gemini gave no title. Type your own.');
      return title;
    },

    // an answer in a fixed shape, for the lens questions and the draft
    async json(system, text, schema) {
      const answer = await call(read().key, this.model, ':generateContent', {
        systemInstruction: {parts: [{text: system}]},
        contents: [{role: 'user', parts: [{text}]}],
        generationConfig: {responseMimeType: 'application/json', responseSchema: schema}
      });
      const parts = (((answer.candidates || [])[0] || {}).content || {}).parts || [];
      try { return JSON.parse(parts.filter(p => !p.thought).map(p => p.text || '').join('')) || {}; }
      catch { throw new Error('Gemini’s answer could not be read.'); }
    },

    forget() { storage.removeItem(KEY_GEMINI); }
  };
}

if (typeof module !== 'undefined') module.exports = {createGemini, DEFAULT_MODEL};
