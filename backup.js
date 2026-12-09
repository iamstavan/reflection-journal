'use strict';
// A last resort when every Gemini model has failed: OpenRouter. The key stays in this browser, travels only in a header,
// and the request asks OpenRouter to use only providers that neither keep nor train on what they receive.

const KEY_BACKUP = 'journal:backup';
const BACKUP_MODEL = 'meta-llama/llama-3.3-70b-instruct:free';

function createBackup({storage, fetchFn = (...a) => fetch(...a)}) {
  const read = () => { try { return JSON.parse(storage.getItem(KEY_BACKUP)) || {}; } catch { return {}; } };
  const write = value => storage.setItem(KEY_BACKUP, JSON.stringify(value));

  async function chat(system, text, model) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 60000);
    let res, answer;
    try {
      res = await fetchFn('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        signal: stop.signal,
        referrerPolicy: 'origin',
        headers: {Authorization: `Bearer ${read().key}`, 'Content-Type': 'application/json'},
        body: JSON.stringify({
          model,
          messages: [{role: 'system', content: system}, {role: 'user', content: text}],
          provider: {data_collection: 'deny'}
        })
      });
      if (!res.ok) {
        const why = (((await res.json().catch(() => ({}))) || {}).error || {}).message || '';
        if (res.status === 401) throw new Error('OpenRouter did not accept the key.');
        throw new Error(`OpenRouter answered with error ${res.status}${why ? `: ${String(why).slice(0, 140)}` : ''}.`);
      }
      answer = await res.json();
    } catch (error) {
      if (stop.signal.aborted) throw new Error('OpenRouter took too long to answer.');
      if (error.message && error.message.startsWith('OpenRouter')) throw error;
      throw new Error('Could not reach OpenRouter.');
    } finally { clearTimeout(timer); }
    const out = (((answer.choices || [])[0] || {}).message || {}).content;
    if (!out || !String(out).trim()) throw new Error('OpenRouter gave an empty answer.');
    return String(out);
  }

  return {
    get hasKey() { return !!read().key; },
    get model() { return read().model || BACKUP_MODEL; },

    async connect(pasted, model) {
      const key = String(pasted || '').trim(), name = String(model || '').trim() || BACKUP_MODEL;
      if (!key) throw new Error('Paste your OpenRouter key first, or skip the backup.');
      if (!/^[\w./:-]+$/.test(name)) throw new Error('That is not a model name. Copy it from openrouter.ai/models.');
      write({key, model: name});
      try { await chat('Reply with the single word ok.', 'ok?', name); }
      catch (error) { storage.removeItem(KEY_BACKUP); throw error; }
    },
    setModel(model) {
      const name = String(model || '').trim() || BACKUP_MODEL;
      if (/^[\w./:-]+$/.test(name)) write({...read(), model: name});
    },

    text: (system, text) => chat(system, text, read().model || BACKUP_MODEL),

    // the same fixed shape as the Gemini call: described in words, then found in the answer
    async json(system, text, schema) {
      const out = await chat(`${system}\nReply with JSON only, no other text, shaped like this schema: ${JSON.stringify(schema)}`, text, read().model || BACKUP_MODEL);
      const start = out.indexOf('{'), end = out.lastIndexOf('}');
      try { return JSON.parse(out.slice(start, end + 1)) || {}; }
      catch { throw new Error('OpenRouter’s answer could not be read.'); }
    },

    forget() { storage.removeItem(KEY_BACKUP); }
  };
}

if (typeof module !== 'undefined') module.exports = {createBackup, BACKUP_MODEL};
