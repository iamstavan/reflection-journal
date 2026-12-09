'use strict';
// The lens skills are read from your private lens-skills repository when needed.
// Only the read-only token and the lens names are kept here, never the lens text.

const KEY_LENSES = 'journal:lenses';
const LENS_REPO = 'lens-skills';
// in the page these come from store.js; the tests load it as a module
const {github: ghAsk, fromBase64: unpack, SaveError: Problem} = typeof require === 'function' ? require('./store.js') : {github, fromBase64, SaveError};

function createLenses({storage, fetchFn = (...a) => fetch(...a)}) {
  const read = () => { try { return JSON.parse(storage.getItem(KEY_LENSES)); } catch { return null; } };
  let loaded = null;                   // the lens text, in memory only until the page is closed

  async function list(token) {
    const ask = path => ghAsk(fetchFn, token, path);
    const who = await ask('/user');
    if (!who.ok) throw new Problem('auth', 'GitHub did not accept this token. Copy all of it again, or create a new one.');
    const base = `/repos/${(await who.json()).login}/${LENS_REPO}/git`;
    const tree = await ask(`${base}/trees/HEAD?recursive=1`);
    if (!tree.ok) throw new Problem('auth', `This token cannot read ${LENS_REPO}. Edit it, select that repository and set Contents to “Read-only”.`);
    const files = (await tree.json()).tree.filter(f => f.type === 'blob' && /(^|\/)SKILL\.md$/.test(f.path));
    if (!files.length) throw new Problem('problem', `No SKILL.md files were found in ${LENS_REPO}.`);
    const skills = await Promise.all(files.map(async file => {
      const blob = await ask(`${base}/blobs/${file.sha}`);
      if (!blob.ok) throw new Problem('problem', `${file.path} could not be read.`);
      const text = unpack((await blob.json()).content);
      const named = text.match(/^name:\s*["']?([^"'\r\n]+)/m);
      return {name: (named ? named[1] : file.path.split('/').slice(-2)[0]).trim(), text};
    }));
    return skills.sort((a, b) => a.name.localeCompare(b.name));
  }

  return {
    get names() { return (read() || {}).names || []; },
    async connect(pasted) {
      const token = String(pasted || '').trim();
      if (!token) throw new Problem('auth', 'Paste your second token first.');
      if (!token.startsWith('github_pat_')) throw new Problem('auth', 'That is not a fine-grained token. It starts with github_pat_.');
      loaded = await list(token);
      const names = loaded.map(s => s.name);
      storage.setItem(KEY_LENSES, JSON.stringify({token, names}));
      return names;
    },
    // read afresh on each visit, so changes in the repository apply
    async texts() {
      const saved = read();
      if (!saved) throw new Problem('auth', 'Load your lenses in setup first.');
      return loaded || (loaded = await list(saved.token));
    },
    forget() { loaded = null; storage.removeItem(KEY_LENSES); }
  };
}

if (typeof module !== 'undefined') module.exports = {createLenses};
