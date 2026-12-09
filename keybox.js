'use strict';
// Your keys, sealed with a passphrase, so a new browser needs one passphrase instead of three keys.
// The sealed file (keys.json) is public. Only the passphrase protects what is inside it.

const KEYBOX_KEYS = ['journal:github', 'journal:lenses', 'journal:gemini', 'journal:backup'];
const KEYBOX_ITER = 600000;
const KEYBOX_MIN = 14;

const kbText = s => btoa(String.fromCharCode(...s));
const kbBytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function kbKey(passphrase, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name: 'PBKDF2', hash: 'SHA-256', salt, iterations}, base,
    {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
}

// items: {storageKey: stringValue}
async function sealKeys(passphrase, items) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await kbKey(passphrase, salt, KEYBOX_ITER);
  const plain = new TextEncoder().encode(JSON.stringify(items));
  const data = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv}, key, plain));
  return {v: 1, iter: KEYBOX_ITER, salt: kbText(salt), iv: kbText(iv), data: kbText(data)};
}

// throws 'wrong' for a wrong passphrase or a damaged file
async function openKeys(passphrase, box) {
  try {
    if (!box || box.v !== 1 || !(box.iter >= 100000 && box.iter <= 2000000)) throw 0;
    const key = await kbKey(passphrase, kbBytes(box.salt), box.iter);
    const plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv: kbBytes(box.iv)}, key, kbBytes(box.data));
    const items = JSON.parse(new TextDecoder().decode(plain));
    const out = {};
    for (const k of KEYBOX_KEYS) if (typeof items[k] === 'string') out[k] = items[k];
    return out;
  } catch { throw new Error('wrong'); }
}

if (typeof module !== 'undefined') module.exports = {sealKeys, openKeys, KEYBOX_KEYS, KEYBOX_MIN};
