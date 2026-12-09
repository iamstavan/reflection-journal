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

let opening = true;                       // the first seconds after the site opens
setTimeout(() => { opening = false; }, 20000);

async function fetchBox() {
  try {
    const r = await fetch('keys.json', {cache: 'no-store'});
    if (!r.ok) return null;
    const box = await r.json();
    return box && box.v === 1 ? box : null;
  } catch { return null; }
}

// resolves once the keys are in; reloads first if they changed. Resolves false if the passphrase is forgotten.
function askPassphrase(box) {
  return new Promise(resolve => {
    const dialog = $('unlock'), pass = $('unlockPass'), err = $('unlockErr'), go = $('unlockGo');
    dialog.addEventListener('cancel', e => e.preventDefault());
    $('unlockLater').onclick = () => { dialog.close(); resolve(false); };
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
        if (changed.length) return location.reload();
        dialog.close(); resolve(true);
      } catch { err.textContent = 'That passphrase does not open the keys file.'; go.disabled = false; pass.select(); }
    };
    pass.onkeydown = e => { if (e.key === 'Enter') go.click(); };
    dialog.showModal(); pass.focus();
  });
}

const setupAt = step => { location.hash = step === 'welcome' ? '#welcome' : '#setup/' + step; };

// every time the site opens: passphrase if all is set up, setup if something is missing or has expired
async function openSite() {
  if (GUEST) return;
  const box = await fetchBox();
  if (box && !sessionStorage.getItem(KEY_UNLOCKED)) {
    if (!await askPassphrase(box)) return setupAt('saving');
  }
  const has = k => !!localStorage.getItem(k);
  const missing = !has('journal:github') ? 'saving' : !has('journal:lenses') ? 'lenses' : !box ? 'passphrase' : null;
  if (missing) return setupAt(!has('journal:github') && !has('journal:lenses') && !box ? 'welcome' : missing);
  // a lens token that GitHub no longer accepts
  lenses.texts().catch(error => { if (error.kind === 'auth') setupAt('lenses'); });
}

function keyIsNew(localRaw, fileRaw) {
  if (!localRaw) return true;
  try {
    const a = JSON.parse(localRaw), b = JSON.parse(fileRaw);
    return (a.token ?? a.key) !== (b.token ?? b.key);
  } catch { return true; }
}
