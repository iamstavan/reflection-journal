'use strict';
// Saving. Every entry is kept in this browser first, then written to your private
// repository as entries/<id>.json. Nothing here knows who you are: the owner comes from the token.

const DATA_REPO = 'reflection-journal-data';
const KEY_GITHUB = 'journal:github';
const KEY_ENTRIES = 'journal:entries';

class SaveError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }   // kind: auth | offline | problem
}

function toBase64(text) {
  let raw = '';
  for (const byte of new TextEncoder().encode(text)) raw += String.fromCharCode(byte);
  return btoa(raw);
}
function fromBase64(b64) {
  return new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0)));
}
// same content, whatever order the keys are in
function canon(value) {
  if (Array.isArray(value)) return '[' + value.map(canon).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canon(value[k])).join(',') + '}';
  return JSON.stringify(value);
}
const copy = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));

async function github(fetchFn, token, path, options = {}) {
  let res;
  try {
    res = await fetchFn('https://api.github.com' + path, {
      ...options,
      cache: 'no-store',                       // GitHub otherwise lets browsers reuse answers for a minute
      headers: {Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28'}
    });
  } catch {
    throw new SaveError('offline', 'Could not reach GitHub. Check your connection and try again.');
  }
  const limited = res.status === 429 || (res.status === 403 && (res.headers.get('x-ratelimit-remaining') === '0' || res.headers.get('retry-after')));
  if (limited || res.status >= 500) throw new SaveError('offline', 'GitHub is busy. It will be tried again.');
  return res;
}

function createStore({storage, fetchFn = (...a) => fetch(...a), delay = 2000, retry = [5000, 15000, 60000], onStatus = () => {}, onChange = () => {}, onConflict = () => {}}) {
  const read = key => { try { return JSON.parse(storage.getItem(key)); } catch { return null; } };
  let account = read(KEY_GITHUB);              // {token, owner}
  let entries = read(KEY_ENTRIES) || {};       // id -> {value, sha, dirty}
  let conflicts = {};                          // id -> {theirs, sha}
  let broken = new Set();                      // ids whose file on GitHub cannot be read: never overwritten
  let blocked = null;                          // an auth problem: stop until it is fixed
  let timer = null, retryTimer = null, attempts = 0, generation = 0;
  let queue = Promise.resolve();               // GitHub writes must go one at a time
  let status = {state: account ? 'idle' : 'local', detail: ''};

  function say(state, detail = '') { status = {state, detail}; onStatus(status); }
  function persist(id) {
    const all = read(KEY_ENTRIES) || {};       // only touch this entry, so a second tab is not undone
    if (entries[id]) all[id] = entries[id]; else delete all[id];
    try { storage.setItem(KEY_ENTRIES, JSON.stringify(all)); return true; }
    catch { say('unstored', 'This browser is blocking storage, so a closed tab would lose unsaved text.'); return false; }
  }
  const unsaved = () => Object.keys(entries).filter(id => entries[id].dirty);
  function settle() {
    if (!account) return say('local');
    if (blocked) return say('auth', blocked);
    if (Object.keys(conflicts).length) return say('conflict', 'Two versions need your choice.');
    if (broken.size) return say('problem', `A file on GitHub could not be read: ${[...broken].join(', ')}. It was left alone.`);
    say(unsaved().length ? 'pending' : 'saved');
  }

  const repo = () => `/repos/${account.owner}/${DATA_REPO}`;
  const filePath = id => `${repo()}/contents/entries/${id}.json`;
  const call = (path, options) => github(fetchFn, account.token, path, options);

  function refused(res) {
    if (res.status === 401) return new SaveError('auth', 'GitHub no longer accepts your token. Paste a new one in Settings.');
    if (res.status === 403) return new SaveError('auth', 'Your token may not write here. It needs Contents: read and write.');
    if (res.status === 404) return new SaveError('auth', `Your token cannot see ${DATA_REPO}. Check the token in Settings.`);
    return new SaveError('problem', `GitHub answered ${res.status}.`);
  }

  async function readFile(id) {
    const res = await call(filePath(id));
    if (res.status === 404) return null;
    if (!res.ok) throw refused(res);
    const file = await res.json();
    try {
      const value = JSON.parse(fromBase64(file.content));
      if (!value || typeof value !== 'object') throw new Error('not an entry');
      return {sha: file.sha, value};
    } catch { return {sha: file.sha, invalid: true}; }
  }

  function clash(id, remote) {
    conflicts[id] = {theirs: remote.value, sha: remote.sha};
    onConflict(id, copy(entries[id].value), copy(remote.value));
  }

  async function push(id, gen, tries = 0) {
    const entry = entries[id];
    if (!entry || !entry.dirty || conflicts[id] || broken.has(id)) return;
    const sent = canon(entry.value);
    const res = await call(filePath(id), {method: 'PUT', body: JSON.stringify({
      message: `Save ${id}`, content: toBase64(JSON.stringify(entry.value, null, 2) + '\n'), ...(entry.sha ? {sha: entry.sha} : {})
    })});
    if (gen !== generation) return;
    if (res.ok) {
      const {content} = await res.json(), now = entries[id];
      now.sha = content.sha;
      now.dirty = canon(now.value) !== sent;   // typed more while it was on its way
      persist(id);
      return;
    }
    if (res.status !== 409 && res.status !== 422) throw refused(res);
    // the file changed since we last saw it
    const remote = await readFile(id);
    if (gen !== generation) return;
    const now = entries[id];
    if (!remote) now.sha = undefined;
    else if (remote.invalid) { broken.add(id); return; }
    else if (canon(remote.value) === canon(now.value)) { now.sha = remote.sha; now.dirty = false; persist(id); return; }
    else if (remote.sha !== now.sha) { clash(id, remote); return; }
    if (tries >= 2) throw new SaveError('offline', 'GitHub did not take the change. It will be tried again.');
    return push(id, gen, tries + 1);
  }

  async function pushAll(gen) {
    for (const id of unsaved()) {
      if (gen !== generation) return;
      say('saving');
      await push(id, gen);
    }
  }

  async function pull(gen) {
    const found = await call(repo());
    if (!found.ok) throw refused(found);
    if (!(await found.json()).private) throw new SaveError('auth', `${DATA_REPO} is public. Make it private on GitHub; nothing is saved until then.`);
    const listed = await call(`${repo()}/contents/entries`);
    if (!listed.ok && listed.status !== 404) throw refused(listed);
    const files = listed.ok ? await listed.json() : [];
    const seen = new Set(), changed = [];
    for (const file of files) {
      if (!file.name.endsWith('.json')) continue;
      const id = file.name.slice(0, -5), local = entries[id];
      seen.add(id);
      if (local && local.sha === file.sha) { broken.delete(id); continue; }
      const remote = await readFile(id);
      if (gen !== generation) return;
      if (!remote) continue;
      if (remote.invalid) { broken.add(id); continue; }
      broken.delete(id);
      const now = entries[id];                 // may have been typed into meanwhile
      if (now && now.dirty && canon(now.value) !== canon(remote.value)) { clash(id, remote); continue; }
      if (!now || canon(now.value) !== canon(remote.value)) changed.push(id);
      entries[id] = {value: remote.value, sha: remote.sha, dirty: false};
      delete conflicts[id];
      persist(id);
    }
    // saved once, but no longer on GitHub: put it back rather than lose it
    for (const id of Object.keys(entries)) {
      if (!seen.has(id) && entries[id].sha) { entries[id] = {value: entries[id].value, dirty: true}; persist(id); }
    }
    if (changed.length) onChange(changed);
  }

  // run one job after the previous one, and turn failures into a status
  function run(job) {
    const gen = generation;
    queue = queue.then(async () => {
      if (!account || gen !== generation) return;
      try {
        await job(gen);
        if (gen !== generation) return;
        attempts = 0;
        settle();
      } catch (error) {
        if (gen !== generation) return;
        if (error.kind === 'auth') { blocked = error.message; settle(); return; }
        say(error.kind === 'problem' ? 'problem' : 'offline', error.message);
        clearTimeout(retryTimer);
        retryTimer = setTimeout(sync, retry[Math.min(attempts++, retry.length - 1)]);
        if (retryTimer.unref) retryTimer.unref();
      }
    });
    return queue;
  }

  function sync() {
    blocked = null;
    clearTimeout(retryTimer);
    return run(async gen => { await pull(gen); await pushAll(gen); });
  }
  function flush() {
    clearTimeout(timer); timer = null;
    return run(async gen => { if (!blocked) await pushAll(gen); });
  }

  return {
    get status() { return status; },
    get connected() { return !!account; },
    get owner() { return account && account.owner; },
    ids: () => Object.keys(entries),
    unsaved,
    get: id => copy(entries[id] && entries[id].value),

    set(id, value) {
      const old = entries[id];
      if (old && canon(old.value) === canon(value)) return;
      entries[id] = {value: copy(value), sha: old && old.sha, dirty: true};
      if (!persist(id)) return;
      if (!account) return say('local');
      if (blocked) return say('auth', blocked);
      say('pending');
      clearTimeout(timer);
      timer = setTimeout(flush, delay);
      if (timer.unref) timer.unref();
    },

    // check a pasted token properly before keeping it
    async connect(pasted) {
      const token = String(pasted || '').trim();
      if (!token) throw new SaveError('auth', 'Paste your token first. GitHub shows it once, right after you create it.');
      if (!token.startsWith('github_pat_')) throw new SaveError('auth', 'That is not a fine-grained token. Create one under “Fine-grained tokens”; it starts with github_pat_.');
      const who = await github(fetchFn, token, '/user');
      if (!who.ok) throw new SaveError('auth', 'GitHub did not accept this token. Copy all of it again, or create a new one.');
      const owner = (await who.json()).login;
      const base = `/repos/${owner}/${DATA_REPO}`;
      const found = await github(fetchFn, token, base);
      if (!found.ok) throw new SaveError('auth', `This token cannot see ${DATA_REPO}. Create that repository, then edit the token and select it.`);
      if (!(await found.json()).private) throw new SaveError('auth', `${DATA_REPO} is public, so anyone could read it. Make it private, then check again.`);
      // the only way to know a token can write is to write
      const marker = await github(fetchFn, token, `${base}/contents/journal.json`);
      const sha = marker.ok ? (await marker.json()).sha : undefined;
      const wrote = await github(fetchFn, token, `${base}/contents/journal.json`, {method: 'PUT', body: JSON.stringify({
        message: 'Check that saving works', content: toBase64(JSON.stringify({journal: 'Seven days on 2026', checked: new Date().toISOString()}, null, 2) + '\n'), ...(sha ? {sha} : {})
      })});
      if (!wrote.ok) throw new SaveError('auth', 'This token can read but not write. Edit it and set Contents to “Read and write”.');

      generation++;
      account = {token, owner};
      conflicts = {}; broken = new Set(); blocked = null;
      try { storage.setItem(KEY_GITHUB, JSON.stringify(account)); }
      catch { throw new SaveError('problem', 'This browser is blocking storage, so the token cannot be kept.'); }
      await sync();
    },

    sync, flush,

    resolve(id, keep) {
      const c = conflicts[id];
      if (!c) return Promise.resolve();
      delete conflicts[id];
      if (keep === 'theirs') {
        entries[id] = {value: c.theirs, sha: c.sha, dirty: false};
        persist(id);
        onChange([id]);
      } else {
        entries[id] = {value: entries[id].value, sha: c.sha, dirty: true};
        persist(id);
      }
      return flush();
    },

    // another tab of this browser saved something
    reload() {
      account = read(KEY_GITHUB);
      entries = read(KEY_ENTRIES) || {};
      settle();
    },

    // deletes every entry, here and on GitHub. The GitHub copies go first, so if that fails nothing local is lost.
    async clearAll() {
      if (account) {
        const list = await call(`${repo()}/contents/entries`);
        if (list.status !== 404) {
          if (!list.ok) throw refused(list);
          for (const file of await list.json()) {
            if (file.type && file.type !== 'file') continue;
            const gone = await call(`${repo()}/contents/entries/${file.name}`, {method: 'DELETE', body: JSON.stringify({message: `Remove ${file.name}`, sha: file.sha})});
            if (!gone.ok && gone.status !== 404) throw refused(gone);
          }
        }
      }
      generation++;
      clearTimeout(timer); clearTimeout(retryTimer);
      const ids = Object.keys(entries);
      entries = {}; conflicts = {}; broken = new Set();
      try { storage.setItem(KEY_ENTRIES, '{}'); } catch { /* storage blocked: nothing was kept anyway */ }
      settle();
      onChange(ids);
      return ids.length;
    },

    // removes the token, and every entry that is already safe on GitHub
    forget() {
      generation++;
      clearTimeout(timer); clearTimeout(retryTimer);
      account = null; conflicts = {}; broken = new Set(); blocked = null;
      storage.removeItem(KEY_GITHUB);
      for (const id of Object.keys(entries)) {
        if (!entries[id].dirty) { delete entries[id]; persist(id); }
      }
      say('local');
      return unsaved().length;
    }
  };
}

if (typeof module !== 'undefined') module.exports = {createStore, github, toBase64, fromBase64, SaveError, DATA_REPO};
