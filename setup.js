'use strict';
// Setup walkthrough, the connection part of Settings, and the "which version?" question.

const SETUP_STEPS = ['welcome', 'saving', 'lenses', 'gemini', 'passphrase'];
const SETUP_HEADS = {
  welcome: ['Welcome', 'Seven days on 2026', 'A private journal of your year. Setting it up takes about ten minutes, once on each device.'],
  saving: ['Setup · step 2 of 5', 'A home for your journal', 'Your entries go to a private GitHub repository that only you can open.'],
  lenses: ['Setup · step 3 of 5', 'Your lenses', 'The questions come from your own lens-skills repository, read when needed.'],
  gemini: ['Setup · step 4 of 5', 'A helper, if you want one', 'Gemini can suggest titles, patterns and values, ask lens questions and draft your day. An optional OpenRouter backup covers it when Gemini is busy. The journal works fully without any of it.'],
  passphrase: ['Setup · step 5 of 5', 'One passphrase for next time', 'So you never paste the keys again.']
};

function showSetupStep(step) {
  const at = SETUP_STEPS.indexOf(step), [eyebrow, title, intro] = SETUP_HEADS[step];
  $('setupEyebrow').textContent = eyebrow;
  $('setupTitle').textContent = title;
  $('setupIntro').textContent = intro;
  [...$('setupSteps').children].forEach((li, i) => {
    li.classList.toggle('done', i < at);
    if (i === at) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
  });
  document.querySelectorAll('[data-step]').forEach(n => { n.hidden = n.dataset.step !== step; });
}

// one key form: check on submit, say what to fix, then offer to carry on
function keyForm({form, input, reveal, msg, button, label, check, next}) {
  let good = false, run = 0;
  function reset() {
    run++; good = false; button.disabled = false; button.textContent = label;
    msg.textContent = ''; msg.className = 'msg'; input.removeAttribute('aria-invalid');
  }
  function say(kind, text) {
    msg.className = 'msg'; void msg.offsetWidth; msg.className = 'msg ' + kind; msg.textContent = text;
    if (kind === 'problem') input.setAttribute('aria-invalid', 'true');
  }
  const hide = () => { input.type = 'password'; reveal.textContent = 'Show'; reveal.setAttribute('aria-pressed', 'false'); };
  input.addEventListener('input', reset);
  reveal.onclick = () => {
    if (input.type !== 'password') return hide();
    input.type = 'text'; reveal.textContent = 'Hide'; reveal.setAttribute('aria-pressed', 'true');
  };
  form.onsubmit = async e => {
    e.preventDefault();
    if (good) return next();
    reset();
    const mine = run;
    button.disabled = true; button.textContent = 'Checking…';
    try {
      const done = await check(input.value);
      if (mine !== run) return;
      good = true; input.value = ''; hide();   // the key is kept now; no need to leave it on screen
      button.disabled = false; button.textContent = 'Continue';
      say('good', done);
      chime(5);
      button.focus();
    } catch (error) {
      if (mine !== run) return;
      button.disabled = false; button.textContent = label;
      say('problem', error.message);
      input.focus();
    }
  };
  return () => { input.value = ''; hide(); reset(); };
}

function bindSetup({store, lenses, gemini, backup}) {
  const leave = [
    keyForm({
      form: $('savingForm'), input: $('token'), reveal: $('reveal'), msg: $('tokenMsg'), button: $('check'), label: 'Check and save',
      async check(value) {
        await store.connect(value);
        if (store.status.state === 'offline') return 'Token saved. GitHub stopped answering, so syncing will be tried again.';
        return `Connected to ${store.owner}/${DATA_REPO}.`;
      },
      next: () => { location.hash = '#setup/lenses'; }
    }),
    keyForm({
      form: $('lensForm'), input: $('lensToken'), reveal: $('lensReveal'), msg: $('lensMsg'), button: $('lensCheck'), label: 'Load lenses',
      async check(value) {
        const saving = readJson(KEY_GITHUB);
        if (saving && saving.token === value.trim()) throw new Error('That is your saving token. Make a second one that can only read lens-skills.');
        const names = await lenses.connect(value);
        $('lensList').replaceChildren(...names.map(name => el('li', '', name)));
        return names.length === 7 ? 'All seven lenses are ready.' : `Found ${names.length} lenses. You expected seven, so check the repository.`;
      },
      next: () => { location.hash = '#setup/gemini'; }
    }),
    keyForm({
      form: $('aiForm'), input: $('aiKey'), reveal: $('aiReveal'), msg: $('aiMsg'), button: $('aiCheck'), label: 'Test the key',
      async check(value) { await gemini.connect(value, $('aiModel').value); return `Gemini answers. Model: ${gemini.model}.`; },
      next: () => { location.hash = '#setup/passphrase'; }
    }),
    keyForm({
      form: $('orForm'), input: $('orKey'), reveal: $('orReveal'), msg: $('orMsg'), button: $('orCheck'), label: 'Test the backup',
      async check(value) { await backup.connect(value, $('orModel').value); return `OpenRouter answers. Model: ${backup.model}.`; },
      next: () => { location.hash = '#setup/passphrase'; }
    })
  ];
  $('skipAi').onclick = () => { gemini.setOn(false); location.hash = '#setup/passphrase'; };

  return {
    enter(step) {
      showSetupStep(step);
      leave.forEach(reset => reset());
      $('aiModel').value = gemini.model; $('orModel').value = backup.model;
      $('lensList').replaceChildren(...lenses.names.map(name => el('li', '', name)));
    },
    leave: () => leave.forEach(reset => reset())
  };
}

/* ---------- settings: what is connected, and forgetting it ---------- */
function bindConnections({store, lenses, gemini, backup, refresh, close}) {
  const ask = $('forgetAsk');
  function render() {
    $('savingState').textContent = store.connected ? `Connected to ${store.owner}/${DATA_REPO}.` : 'Not connected. Entries stay in this browser.';
    $('lensState').textContent = lenses.names.length ? `${lenses.names.length} lenses ready.` : 'Not loaded.';
    $('ai').checked = gemini.on;
    $('ai').disabled = !gemini.hasKey;
    $('aiState').textContent = gemini.hasKey ? 'Month titles use that month’s notes and weather. Lens questions and drafts use today’s page, your replies and earlier days.' : 'Add a Gemini key in setup to use it.';
    $('model').value = gemini.model; $('backup').value = gemini.backup;
    $('usage').textContent = 'Requests today, per model: ' + gemini.usage.map(u => `${u.model} ${u.used} of ${u.rpd} (${u.rpm} a minute)`).join(' · ') + '. Counted on this device only.';
    ask.hidden = true; $('settings').classList.remove('asking');
    $('startAgain').open = false;
    $('forget').hidden = !(store.connected || lenses.names.length || gemini.hasKey);
    $('forgetDone').textContent = '';
    $('clearAsk').hidden = true; $('clearAll').hidden = false; $('clearDone').textContent = '';
  }
  $('ai').onchange = e => { gemini.setOn(e.target.checked); refresh(); };
  $('model').onchange = e => { gemini.setModel(e.target.value); e.target.value = gemini.model; };
  $('backup').onchange = e => { gemini.setBackup(e.target.value); e.target.value = gemini.backup; };
  $('goSetup').onclick = () => { close(); location.hash = '#setup/saving'; };
  $('forget').onclick = () => {
    const n = store.unsaved().length;
    $('forgetText').textContent = 'This removes your keys and saved entries from this browser. What is on GitHub stays.' +
      (n ? ` ${n} unsaved ${n === 1 ? 'entry stays' : 'entries stay'} here until you connect again.` : '');
    ask.hidden = false; $('forget').hidden = true; $('settings').classList.add('asking'); $('forgetNo').focus();
  };
  $('forgetNo').onclick = () => { ask.hidden = true; $('settings').classList.remove('asking'); $('forget').hidden = false; $('forget').focus(); };
  $('forgetYes').onclick = () => {
    store.forget(); lenses.forget(); gemini.forget(); backup.forget(); vault.removeItem('journal:talk');
    refresh(); render();
    $('forgetDone').textContent = 'Keys forgotten. To revoke them completely, delete them on GitHub and in AI Studio.';
  };
  // starting again: every entry, on this device and in your private repository
  $('clearAll').onclick = () => {
    $('clearText').textContent = store.connected
      ? `This permanently deletes all your entries here and in ${store.owner}/${DATA_REPO}. It cannot be undone. Your keys and settings stay.`
      : 'This permanently deletes all your entries from this browser. It cannot be undone. Your keys and settings stay.';
    $('clearAsk').hidden = false; $('clearAll').hidden = true; $('settings').classList.add('asking'); $('clearNo').focus();
  };
  $('clearNo').onclick = () => { $('clearAsk').hidden = true; $('settings').classList.remove('asking'); $('clearAll').hidden = false; $('clearAll').focus(); };
  $('clearYes').onclick = async () => {
    $('clearYes').disabled = true; $('clearDone').textContent = 'Deleting…';
    try {
      const n = await store.clearAll();
      ['journal:finished1', 'journal:energy', 'journal:place'].forEach(k => localStorage.removeItem(k));
      vault.removeItem('journal:talk');
      $('clearDone').textContent = `Deleted ${n} ${n === 1 ? 'entry' : 'entries'}. Reloading…`;
      setTimeout(() => { location.hash = '#home'; location.reload(); }, 900);
    } catch (error) {
      $('clearDone').textContent = (error.message || 'Something went wrong.') + ' Nothing was deleted here.';
      $('clearYes').disabled = false;
    }
  };
  return render;
}

/* ---------- two devices changed the same thing ---------- */
function entryText(id, value) {
  if (/^2026-\d\d$/.test(id)) {
    return [`Weather: ${MOODS[value.mood - 1] || 'none'}`, `Title: ${value.headline || 'none'}`, value.note || '(no notes)'].join('\n');
  }
  if (id === 'surprises') return [value.s1, value.s2, value.s3].map((s, i) => `${i + 1}. ${s || ''}`).join('\n');
  return plain(value) || '(empty)';
}
// the other days: every piece of text and number, one per line
function plain(value) {
  if (Array.isArray(value)) return value.map(plain).filter(Boolean).join('\n');
  if (value && typeof value === 'object') return Object.entries(value).map(([k, v]) => { const t = plain(v); return t ? `${k}: ${t}` : ''; }).filter(Boolean).join('\n');
  return value === true ? 'yes' : value === false ? '' : String(value ?? '');
}
const entryName = id => /^2026-\d\d$/.test(id) ? MONTHS[Number(id.slice(5)) - 1] : id === 'surprises' ? 'your three surprises' : id === 'report' ? 'your report' : id.replace('day', 'day ');

function bindConflicts({store}) {
  const dialog = $('conflict'), waiting = new Map();
  let current = null;
  function show() {
    if (dialog.open || !waiting.size) return;
    const [id, theirs] = waiting.entries().next().value;
    current = id;
    $('conflictTitle').textContent = `Two versions of ${entryName(id)}`;
    $('mine').textContent = entryText(id, store.get(id) || {});
    $('theirs').textContent = entryText(id, theirs);
    dialog.showModal();
    $('conflictTitle').focus();
  }
  function choose(keep) {
    waiting.delete(current);
    dialog.close();
    store.resolve(current, keep);
    show();
  }
  $('keepMine').onclick = () => choose('mine');
  $('keepTheirs').onclick = () => choose('theirs');
  dialog.addEventListener('cancel', e => e.preventDefault());   // a choice is needed, nothing is lost by making it
  return (id, theirs) => { waiting.set(id, theirs); show(); };
}
