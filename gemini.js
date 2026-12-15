'use strict';
// Gemini is optional. The key stays in this browser, travels only in a header,
// and each call sends only what the current step needs.

const KEY_GEMINI = 'journal:gemini';
const DEFAULT_MODEL = 'gemini-3.8-flash';
const THIRD_MODEL = 'gemini-3.5-flash-lite';
// the free daily allowance starts again at midnight Pacific time; 08:00 UTC is a safe stand-in
const nextReset = now => { const d = new Date(now); d.setUTCHours(8, 0, 0, 0); return d.getTime() <= now ? d.getTime() + 86400000 : d.getTime(); };

const tag = (error, kind, status) => { error.kind = kind; error.status = status; return error; };
const pause = ms => new Promise(r => setTimeout(r, ms));

function createGemini({storage, backup = null, meter = null, fetchFn = (...a) => fetch(...a)}) {
  const read = () => { try { return JSON.parse(storage.getItem(KEY_GEMINI)) || {}; } catch { return {}; } };
  const write = value => storage.setItem(KEY_GEMINI, JSON.stringify(value));

  async function call(key, model, action, body) {
    let res;
    if (meter && body) meter.take(model);          // checking a model name is not counted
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
    if (res.status === 429) {
      // which limit was hit: the message does not always say, so the wording is kept in full
      const daily = /per ?day|daily|PerDay/i.test(detail), minute = /per ?minute|PerMinute/i.test(detail), tokens = /token/i.test(detail);
      const kind = daily ? 'daily limit' : minute ? `limit per minute${tokens ? ' (tokens)' : ''}` : 'limit (the message does not say which)';
      const limit = tag(new Error(`Gemini’s ${kind} is reached for ${model}.${detail ? ` Google says: ${detail.slice(0, 400)}` : ''}`), 'busy', res.status);
      limit.daily = daily; throw limit;
    }
    if (res.status >= 500) throw tag(new Error(`Gemini is busy (error ${res.status}${detail ? `: ${detail.slice(0, 140)}` : ''}). Try again in a moment.`), 'busy', res.status);
    const why = detail;
    if (res.status === 400 && body && why && !/api key/i.test(why)) throw tag(new Error(`Gemini refused the request: ${why.slice(0, 200)}`), 'bad', 400);
    throw new Error('Gemini did not accept this key. Check that all of it was copied and that its restrictions allow this website.');
  }

  // a busy or missing model is not the end: the next one answers. A model whose daily allowance is used up is
  // left alone until it starts again, and no model is asked twice for one request.
  let tell = () => {};
  const spent = () => read().spent || {};
  const rest = (model, until) => write({...read(), spent: {...spent(), [model]: until}});
  const resting = model => (spent()[model] || 0) > Date.now();
  const why = error => error.kind === 'missing' ? 'not found' : error.daily ? 'daily limit reached' : error.status === 429 ? 'rate limit reached' :
    error.status ? `busy (error ${error.status})` : /too long/.test(error.message) ? 'too slow' : 'not answering';
  const chain = () => { const first = read().model || DEFAULT_MODEL, second = read().backup || DEFAULT_MODEL; return [first, second, THIRD_MODEL].filter((m, i, list) => list.indexOf(m) === i); };
  async function ask(action, body, plain) {
    let order = chain().filter(m => !resting(m));
    if (!order.length) {
      // a pause of a minute is not the end of the day
      const wait = Math.min(...chain().map(m => (spent()[m] || 0) - Date.now()));
      throw tag(new Error(wait < 5 * 60000 ? `Gemini’s limit was just reached. Try again in ${Math.max(1, Math.ceil(wait / 1000))} seconds.` : 'Every Gemini model has used its free allowance for today. It starts again tomorrow.'), 'busy', 429);
    }
    if (meter) {
      // models at their daily or per-minute limit are left out; if only the minute is full everywhere, wait for it
      let ready = order.filter(m => meter.check(m).ok);
      if (!ready.length) {
        const waits = order.map(m => meter.check(m)).filter(c => c.reason === 'minute').map(c => c.wait);
        if (!waits.length) throw tag(new Error(`Every Gemini model has reached its limit for today (${order.map(m => `${m} ${meter.used(m)} of ${meter.limitOf(m).rpd}`).join(', ')}). It starts again tomorrow.`), 'budget');
        const ms = Math.min(...waits); tell(`Waiting ${Math.ceil(ms / 1000)}s for Gemini’s limit per minute…`); await pause(ms + 250);
        ready = order.filter(m => meter.check(m).ok);
        if (!ready.length) throw tag(new Error('Gemini’s limit per minute is full. Try again in a minute.'), 'budget');
      }
      order = ready;
    }
    let last;
    for (let i = 0; i < order.length; i++) {
      try {
        try { return await call(read().key, order[i], action, body); }
        catch (error) {
          // some models fail on a fixed answer shape (or an unsupported schema keyword); try the same request once in words instead
          const schemaReject = error.status === 400 && /schema|propertyOrdering|response_schema/i.test(error.message);
          if (!plain || (!schemaReject && (error.kind !== 'busy' || !(error.status >= 500)))) throw error;
          return await call(read().key, order[i], action, plain);
        }
      } catch (error) {
        last = error;
        // a model whose own limit is full is passed over, like a busy one
        if (error.kind === 'limit') last = tag(new Error(error.message), 'budget');
        else if (error.kind !== 'busy' && error.kind !== 'missing') throw error;
        if (error.status === 429) rest(order[i], error.daily ? nextReset(Date.now()) : Date.now() + 60000);
        if (i < order.length - 1) { tell(`${order[i]}: ${error.kind === 'limit' ? 'its limit is full' : why(error)}. Trying ${order[i + 1]}…`); await pause(error.kind === 'limit' ? 0 : 1500); }
      }
    }
    throw last;
  }

  // when every Gemini model has failed, the backup provider (if there is one) gets the same request
  async function withBackup(tryGemini, tryBackup) {
    try { return await tryGemini(); }
    catch (error) {
      if (!backup || !backup.hasKey || (error.kind !== 'busy' && error.kind !== 'missing' && error.kind !== 'budget')) throw error;
      tell('Gemini is not answering. Trying OpenRouter…');
      try { return await tryBackup(); }
      catch (second) { throw new Error(`${error.message} The backup, OpenRouter, failed too: ${second.message}`); }
    }
  }

  return {
    set notify(fn) { tell = fn || (() => {}); },
    get backup() { return read().backup || DEFAULT_MODEL; },
    setBackup(model) { const name = String(model || '').trim() || DEFAULT_MODEL; if (/^[\w.-]+$/.test(name)) write({...read(), backup: name}); },
    // what is left of today's allowance across the models in line, and per model for display
    get left() { return meter ? chain().filter(m => !resting(m)).reduce((n, m) => n + meter.left(m), 0) : Infinity; },
    get usage() { return meter ? chain().map(m => ({model: m, used: meter.used(m), rpd: meter.limitOf(m).rpd, rpm: meter.limitOf(m).rpm})) : []; },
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
      const contents = [{role: 'user', parts: [{text}]}];
      const answer = await ask(':generateContent', {
        systemInstruction: {parts: [{text: system}]}, contents,
        generationConfig: {responseMimeType: 'application/json', responseSchema: schema}
      }, {
        systemInstruction: {parts: [{text: `${system}\nReply with JSON only, shaped like this schema: ${JSON.stringify(schema)}`}]}, contents,
        generationConfig: {responseMimeType: 'application/json'}
      });
      const parts = (((answer.candidates || [])[0] || {}).content || {}).parts || [];
      const raw = parts.filter(p => !p.thought).map(p => p.text || '').join('').trim();
      try { return JSON.parse(raw) || {}; }
      catch {
        // if a model wrapped JSON in code fences or extra text, recover the outermost object instead of wasting a retry
        const start = raw.indexOf('{'), end = raw.lastIndexOf('}');
        if (start !== -1 && end > start) {
          try { return JSON.parse(raw.slice(start, end + 1)) || {}; } catch {}
        }
        throw new Error('Gemini’s answer could not be read.');
      }
    },

    forget() { storage.removeItem(KEY_GEMINI); }
  };
}

if (typeof module !== 'undefined') module.exports = {createGemini, DEFAULT_MODEL};
