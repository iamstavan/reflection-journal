'use strict';
// Gemini's free limits, kept per model: requests per minute and requests per day. Every request takes one from its
// model before it is sent, failed ones and fallbacks included, because a failed call can still use up the quota.
// The day starts again at midnight Pacific time. OpenRouter is not counted here.

const KEY_METER = 'journal:requests';
const LIMITS = {
  'gemini-4-hydrogen': {rpm: 5, rpd: 20},
  'gemini-3.8-flash': {rpm: 5, rpd: 20},
  'gemini-3.5-flash-lite': {rpm: 15, rpd: 500}
};
const FALLBACK_LIMIT = {rpm: 5, rpd: 20};        // a model that is not listed gets the smallest allowance

function createMeter({storage, limits = LIMITS, now = () => Date.now()}) {
  const quotaDay = () => new Date(now() - 8 * 3600000).toISOString().slice(0, 10);        // midnight Pacific (UTC-8)
  const limitOf = model => limits[model] || FALLBACK_LIMIT;
  const readAll = () => { try { return JSON.parse(storage.getItem(KEY_METER)) || {}; } catch { return {}; } };
  const read = model => {
    const v = readAll()[model] || {};
    return {day: quotaDay(), n: v.day === quotaDay() ? v.n || 0 : 0, recent: (v.recent || []).filter(t => now() - t < 60000)};
  };
  const write = (model, v) => storage.setItem(KEY_METER, JSON.stringify({...readAll(), [model]: v}));
  const meter = {
    limitOf,
    used: model => read(model).n,
    left: model => Math.max(0, limitOf(model).rpd - read(model).n),
    // can this model take a request now? if only the minute is full: how long until it can
    check(model) {
      const v = read(model), {rpm, rpd} = limitOf(model);
      if (v.n >= rpd) return {ok: false, reason: 'day', wait: 0};
      if (v.recent.length >= rpm) return {ok: false, reason: 'minute', wait: Math.max(0, 60000 - (now() - v.recent[0]))};
      return {ok: true};
    },
    take(model) {
      const c = meter.check(model);
      if (!c.ok) {
        const {rpm, rpd} = limitOf(model);
        const error = new Error(c.reason === 'day' ? `${model} has used its ${rpd} requests for today.` : `${model} is at its limit of ${rpm} requests a minute.`);
        error.kind = 'limit'; error.reason = c.reason; error.wait = c.wait; throw error;
      }
      const v = read(model); v.n++; v.recent.push(now()); write(model, v);
    }
  };
  return meter;
}

if (typeof module !== 'undefined') module.exports = {createMeter, LIMITS};
