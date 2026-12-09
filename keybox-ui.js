'use strict';
// The passphrase step of setup, and the passphrase prompt when the site opens.

const KEY_UNLOCKED = 'journal:unlocked';   // this tab only: asked once per visit

function bindKeybox() {
  const form = $('keyForm'), pass = $('kbPass'), again = $('kbPass2'), msg = $('kbMsg'), seal = $('kbSeal'), reveal = $('kbReveal');
  let sealed = false;
  const say = (kind, text) => { msg.className = 'msg'; void msg.offsetWidth; msg.className = 'msg ' + kind; msg.textContent = text; };
  const hide = () => { pass.type = 'password'; reveal.textContent = 'Show'; reveal.setAttribute('aria-pressed', 'false'); };
  function reset() {
    sealed = false; pass.value = ''; again.value = ''; hide();
    msg.textContent = ''; msg.className = 'msg'; $('kbUpload').hidden = true;
    seal.textContent = 'Seal my keys'; seal.disabled = false;
  }
  reveal.onclick = () => {
    if (pass.type !== 'password') return hide();
    pass.type = 'text'; reveal.textContent = 'Hide'; reveal.setAttribute('aria-pressed', 'true');
  };
  const fromHash = () => { if (location.hash === '#setup/passphrase') reset(); };
  addEventListener('hashchange', fromHash); fromHash();
  form.onsubmit = async e => {
    e.preventDefault();
    if (sealed) { location.hash = '#day1'; return; }
    const items = {};
    KEYBOX_KEYS.forEach(k => { const v = localStorage.getItem(k); if (v) items[k] = v; });
    if (!Object.keys(items).length) return say('problem', 'There are no keys in this browser yet. Go back and add them first.');
    if (pass.value.length < KEYBOX_MIN) return say('problem', `Use at least ${KEYBOX_MIN} characters.`);
    if (pass.value !== again.value) return say('problem', 'The two passphrases are different.');
    seal.disabled = true; seal.textContent = 'Sealing…';
    try {
      const box = await sealKeys(pass.value, items);
      const url = URL.createObjectURL(new Blob([JSON.stringify(box)], {type: 'application/json'}));
      const a = document.createElement('a');
      a.href = url; a.download = 'keys.json'; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      pass.value = ''; again.value = ''; hide();
      sealed = true; sessionStorage.setItem(KEY_UNLOCKED, '1');
      $('kbUpload').hidden = false;
      say('good', 'Sealed. keys.json is in your Downloads folder. Upload it as below, then carry on.');
      seal.disabled = false; seal.textContent = 'Continue to the first month';
      seal.focus();
    } catch {
      seal.disabled = false; seal.textContent = 'Seal my keys';
      say('problem', 'This browser could not seal the file.');
    }
  };
}

// each visit: if the site has a keys file, ask for the passphrase once
async function offerUnlock() {
  if (GUEST || sessionStorage.getItem(KEY_UNLOCKED)) return;
  let box;
  try {
    const r = await fetch('keys.json', {cache: 'no-store'});
    if (!r.ok) return;
    box = await r.json();
  } catch { return; }
  if (!box || box.v !== 1) return;
  const dialog = $('unlock'), pass = $('unlockPass'), err = $('unlockErr'), go = $('unlockGo');
  const done = () => { sessionStorage.setItem(KEY_UNLOCKED, '1'); dialog.close(); };
  $('unlockLater').onclick = done;
  dialog.addEventListener('cancel', e => { e.preventDefault(); done(); });
  go.onclick = async () => {
    go.disabled = true; err.textContent = 'Unlocking…';
    try {
      const items = await openKeys(pass.value, box);
      if (!Object.keys(items).length) throw new Error('wrong');
      // the file wins when its key is new to this browser; your own toggles are kept otherwise
      const changed = Object.entries(items).filter(([k, v]) => keyIsNew(localStorage.getItem(k), v));
      changed.forEach(([k, v]) => localStorage.setItem(k, v));
      sessionStorage.setItem(KEY_UNLOCKED, '1');
      pass.value = '';
      if (changed.length) location.reload(); else dialog.close();
    } catch { err.textContent = 'That passphrase does not open the keys file.'; go.disabled = false; pass.select(); }
  };
  pass.onkeydown = e => { if (e.key === 'Enter') go.click(); };
  dialog.showModal(); pass.focus();
}

function keyIsNew(localRaw, fileRaw) {
  if (!localRaw) return true;
  try {
    const a = JSON.parse(localRaw), b = JSON.parse(fileRaw);
    return (a.token ?? a.key) !== (b.token ?? b.key);
  } catch { return true; }
}
