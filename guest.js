'use strict';
// The guest demo is an empty journal for showing someone. It lives in this tab only,
// so your own entries and keys are neither read nor changed, and nothing is sent anywhere.

const KEY_GUEST = 'journal:guest';
const GUEST_PREFIX = 'guest:';

function wipeGuest() {
  Object.keys(sessionStorage).filter(k => k.startsWith(GUEST_PREFIX)).forEach(k => sessionStorage.removeItem(k));
}
// always empty: starting, or starting over
function startGuest() {
  wipeGuest();
  sessionStorage.setItem(KEY_GUEST, '1');
  history.replaceState(null, '', location.pathname + '#home');
  location.reload();
}
function endGuest() {
  wipeGuest();
  sessionStorage.removeItem(KEY_GUEST);
  history.replaceState(null, '', location.pathname);
  location.reload();
}

// a link ending in ?guest opens the demo straight away
if (new URLSearchParams(location.search).has('guest')) {
  wipeGuest();
  sessionStorage.setItem(KEY_GUEST, '1');
  history.replaceState(null, '', location.pathname + '#home');
}
const GUEST = sessionStorage.getItem(KEY_GUEST) === '1';

// everything the journal keeps goes through here
const vault = !GUEST ? localStorage : {
  getItem: k => sessionStorage.getItem(GUEST_PREFIX + k),
  setItem: (k, v) => sessionStorage.setItem(GUEST_PREFIX + k, v),
  removeItem: k => sessionStorage.removeItem(GUEST_PREFIX + k)
};
