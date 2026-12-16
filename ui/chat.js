import { loadUsage } from './connections.js';
import { api, apiRequest, loadFromServer } from './lib/api.js';
import { h, ic, openDialog } from './lib/dom.js';
import { has, t } from './lib/i18n.js';
import { provTile } from './lib/logos.js';
import { accountName, usageRows } from './lib/rail.js';
import { get } from './lib/records.js';
import { S } from './state.js';

// ---------- chat panel: one conversation per linked account, kept by the server; this tab holds its key ----------
const KEY = 'stacktally:chats';
const chats = new Map(); // source id -> conversation
let panel = null; // the open dialog and the conversation it shows

const CHAT_TOOLS = ['codex'];
export function chatSource(accountId) {
  return S.usage?.sources.find(s => s.accountId === accountId && s.on && CHAT_TOOLS.includes(s.adapter)) || null;
}
// Why Chat is not offered on this account: shown on the card, so nobody has to guess.
export function chatBlocked(row) {
  const source = S.usage?.sources.find(s => s.accountId === row.a.id);
  if (source?.adapter === 'claude-code') return t('chat.no_claude');
  if (!source || source.code === 'unlinked') return t('chat.no_link');
  if (!source.on) return t('chat.no_paused');
  if (['identity_changed', 'logged_out', 'not_subscription', 'not_installed', 'unsupported_version'].includes(source.code)) return message(source.code);
  return row.u.state === 'limit' && !row.u.stale ? t('chat.no_quota') : '';
}
function message(code) {
  const own = 'chat.error.' + code, shared = 'ai.error.' + code;
  return t(has(own) ? own : has(shared) ? shared : 'chat.error.unavailable', { tool: 'Codex' });
}

function remember() {
  const kept = {};
  for (const [id, c] of chats) if (c.id && !c.over) kept[id] = { id: c.id, accountId: c.accountId, models: c.models, model: c.model, files: c.files };
  try { sessionStorage.setItem(KEY, JSON.stringify(kept)); } catch { /* private mode: the chat ends with the page */ }
}
function recall(source) {
  try { return JSON.parse(sessionStorage.getItem(KEY) || '{}')[source] || null; } catch { return null; }
}
const fresh = (source, accountId) => ({ source, accountId, id: null, models: [], model: null, files: 0, seq: 0, turns: [], busy: false, over: null, error: null, share: null, preview: false, shared: false, draft: '' });

async function post(action, body) {
  const r = await api('/api/chat/' + action, { method: 'POST', body }).catch(() => null);
  if (r?._status === 200) return r;
  throw Object.assign(new Error(message(r?.code || 'unavailable')), { code: r?.code || 'offline' });
}

// ---------- events from the server ----------
export function applyEvent(c, e) {
  if (e.seq <= c.seq) return; // a reconnect can repeat what was already shown
  c.seq = e.seq;
  if (e.type === 'user') {
    c.turns.push({ question: e.text, answer: '', shared: e.shared, end: null });
    if (e.shared) c.shared = true;
    return;
  }
  const turn = c.turns.at(-1);
  if (e.type === 'text' && turn) turn.answer += e.text;
  if (e.type === 'end' && turn) { turn.end = e; c.busy = false; }
  if (e.type === 'closed') { c.over = e.code; c.busy = false; }
}
async function follow(c) {
  const mine = c.stream = {}; // a question sent meanwhile has its own reader
  for (let misses = 0; ;) {
    const from = c.seq;
    try {
      const r = await apiRequest('/api/chat/stream', { method: 'POST', body: { chat: c.id, after: c.seq } });
      if (r.status === 404) { c.over ||= 'gone'; c.busy = false; break; }
      if (!r.ok) throw new Error();
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      for (let rest = ''; ;) {
        const { value, done } = await reader.read();
        if (done) break;
        const lines = (rest + value).split('\n');
        rest = lines.pop();
        for (const line of lines) if (line) applyEvent(c, JSON.parse(line));
        paint(c);
      }
      // The server ends the stream once the turn is over and the new quota is in.
      break;
    } catch {
      // Reading again never sends the question again.
      if (c.seq > from) misses = 0;
      if (++misses > 5) { c.error = t('chat.offline'); break; }
      await new Promise(resolve => setTimeout(resolve, 400 * misses));
    }
  }
  if (c.stream === mine) c.busy = false;
  remember();
  paint(c);
  await loadUsage();
  if (!S.pending.length && !S.saving) await loadFromServer(true);
  paint(c);
}

// ---------- actions ----------
export async function openChat(trigger, accountId) {
  const source = chatSource(accountId);
  if (!source) return;
  let c = chats.get(source.id);
  if (!c || c.accountId !== accountId) {
    c = fresh(source.id, accountId);
    const kept = recall(source.id);
    if (kept?.accountId === accountId) Object.assign(c, { id: kept.id, models: kept.models, model: kept.model, files: kept.files });
    chats.set(source.id, c);
  }
  const dialog = openDialog(trigger, 'chat');
  panel = { dialog, c };
  dialog.addEventListener('close', () => { if (panel?.dialog === dialog) panel = null; });
  dialog.addEventListener('click', onClick);
  dialog.addEventListener('submit', e => { e.preventDefault(); submit(); });
  dialog.addEventListener('input', e => { if (e.target.name === 'text') { c.draft = e.target.value; grow(e.target); } });
  dialog.addEventListener('change', e => { if (e.target.name === 'model') { panel.c.model = e.target.value; remember(); } });
  dialog.addEventListener('keydown', e => {
    if (e.target.name === 'text' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
  });
  dialog.innerHTML = frame(c);
  dialog.showModal();
  paint(c);
  dialog.querySelector('textarea').focus();
  if (c.id && !c.busy) { c.busy = true; paint(c); await follow(c); }
  if (!c.id || c.over === 'gone') await start(c);
}
async function start(c) {
  if (c.opening) return;
  Object.assign(c, { ...fresh(c.source, c.accountId), draft: c.draft, opening: true });
  paint(c);
  try {
    const r = await post('open', { source: c.source });
    Object.assign(c, { id: r.chat, models: r.models, files: r.instructionFiles, model: (r.models.find(m => m.isDefault) || r.models[0])?.id });
    remember();
  } catch (e) { c.error = e.message; }
  c.opening = false;
  paint(c);
}
async function submit() {
  const { c, dialog } = panel, field = dialog.querySelector('textarea'), text = field.value.trim();
  if (!text || c.busy || !c.id || c.over) return;
  c.busy = true; c.error = c.stream = null;
  paint(c);
  const body = { chat: c.id, text, model: c.model, request: crypto.randomUUID(), ...(c.share ? { share: c.share.digest } : {}) };
  try {
    // One retry after a lost reply: the request id makes the server answer with the turn it already started.
    await post('send', body).catch(e => { if (e.code !== 'offline') throw e; return post('send', body); });
    Object.assign(c, { share: null, preview: false, draft: '' });
    field.value = ''; grow(field);
  } catch (e) {
    Object.assign(c, { busy: false, error: e.message });
    if (e.code === 'share_changed') c.share = null;
    if (['chat_gone', 'link_changed'].includes(e.code)) c.over = e.code;
    paint(c);
    return;
  }
  await follow(c);
}
async function onClick(e) {
  const action = e.target.closest('[data-chat]')?.dataset.chat, c = panel?.c;
  if (!action || !c) return;
  if (action === 'stop') { c.stopping = true; paint(c); await post('stop', { chat: c.id }).catch(() => {}); c.stopping = false; }
  if (action === 'new') {
    if (c.id && !c.over) await post('close', { chat: c.id }).catch(() => {});
    await start(c);
  }
  if (action === 'share') {
    try { c.share = await post('share', {}); c.preview = true; } catch (err) { c.error = err.message; }
  }
  if (action === 'unshare') Object.assign(c, { share: null, preview: false });
  if (action === 'preview') c.preview = !c.preview;
  paint(c);
  if (action !== 'stop') panel?.dialog.querySelector('textarea').focus();
}

// ---------- drawing: the composer stays in place so typing is never interrupted ----------
function grow(field) { field.style.height = 'auto'; field.style.height = Math.min(field.scrollHeight + 5, 180) + 'px'; }
function frame(c) {
  const a = get('accounts', c.accountId);
  return '<header class="chat-h">' + provTile(a.providerId, a.platform) + '<div><h2 id="local-title">' + h(accountName(a)) + '</h2><small data-part="quota"></small></div>' +
    '<button class="btn sm" data-chat="new">' + ic('plus') + h(t('chat.new')) + '</button><button class="x" data-dismiss aria-label="' + h(t('shell.close')) + '">×</button></header>' +
    '<div class="chat-b" data-part="log" tabindex="0" aria-label="' + h(t('chat.log')) + '"></div><p class="sr" role="status" data-part="status"></p>' +
    '<form class="chat-f"><div data-part="note"></div><textarea name="text" rows="1" maxlength="32000" aria-label="' + h(t('chat.ask')) + '" placeholder="' + h(t('chat.ask')) + '">' + h(c.draft) + '</textarea>' +
    '<div class="row"><select name="model" class="fsel" aria-label="' + h(t('chat.model')) + '"></select><button type="button" class="btn sm" data-chat="share">' + h(t('chat.share')) + '</button>' +
    '<button class="btn pri" data-part="go"></button></div></form>';
}
const count = n => Number(n).toLocaleString(document.documentElement.lang || undefined);
function turnHtml(turn, last, c) {
  const { end } = turn, running = last && c.busy && !end;
  const state = !end ? '' : end.status === 'interrupted' ? t('chat.stopped') : end.status === 'lost' ? t('chat.lost') :
    end.status === 'refused' ? t('chat.not_sent') + ' ' + message(end.code) : end.status === 'failed' ? message(end.code || 'failed') : '';
  return '<div class="chat-q">' + h(turn.question) + '</div>' + (turn.shared ? '<small class="chat-tag">' + h(t('chat.with_data')) + '</small>' : '') +
    (turn.answer || running ? '<div class="chat-a' + (running ? ' on' : '') + '">' + h(turn.answer || t('chat.thinking')) + '</div>' : '') +
    (state ? '<p class="chat-s' + (end.status === 'interrupted' ? '' : ' ai-error') + '">' + h(state) + '</p>' : '') +
    (end?.tokens ? '<small class="chat-n">' + h(t('chat.tokens', { total: count(end.tokens.total), input: count(end.tokens.input), cached: count(end.tokens.cached), output: count(end.tokens.output) })) + '</small>' : '');
}
export function logHtml(c) {
  if (c.opening) return '<p class="chat-s">' + h(t('chat.opening')) + '</p>';
  const a = get('accounts', c.accountId), provider = get('providers', a?.providerId)?.name || 'OpenAI';
  const intro = '<div class="chat-i"><p>' + h(t('chat.private', { provider })) + '</p>' + (c.files ? '<p>' + h(t('chat.files')) + '</p>' : '') + '</div>';
  return (c.turns.length ? '' : intro) + c.turns.map((turn, i) => turnHtml(turn, i === c.turns.length - 1, c)).join('') +
    (c.over ? '<p class="chat-s ai-error">' + h(message(c.over)) + '</p><button type="button" class="btn" data-chat="new">' + h(t('chat.new')) + '</button>' : '') +
    (c.error ? '<p class="chat-s ai-error" role="alert">' + h(c.error) + '</p>' + (c.id ? '' : '<button type="button" class="btn" data-chat="new">' + h(t('chat.again')) + '</button>') : '');
}
export function noteHtml(c) {
  if (c.share) {
    return '<div class="chat-share"><b>' + h(t('chat.attached')) + '</b><button type="button" class="linkbtn" data-chat="preview" aria-expanded="' + c.preview + '">' + h(t(c.preview ? 'chat.hide' : 'chat.show')) +
      '</button><button type="button" class="linkbtn" data-chat="unshare">' + h(t('chat.remove')) + '</button>' + (c.preview ? '<p>' + h(t('chat.exact')) + '</p><pre>' + h(c.share.text) + '</pre>' : '') + '</div>';
  }
  return c.shared && !c.over ? '<p class="chat-keep">' + h(t('chat.shared')) + '</p>' : '';
}
function paint(c) {
  if (panel?.c !== c) return;
  const part = name => panel.dialog.querySelector('[data-part=' + name + ']'), log = part('log');
  const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
  log.innerHTML = logHtml(c);
  if (atEnd || c.turns.at(-1)?.answer === '') log.scrollTop = log.scrollHeight;
  part('note').innerHTML = noteHtml(c);
  const row = usageRows(true).find(r => r.a.id === c.accountId), w = row?.tight;
  part('quota').textContent = w?.value == null || w.expected ? t('chat.no_number') : t(row.u.stale ? 'chat.quota_old' : 'chat.quota', { pct: Number(Math.max(0, 100 - w.value).toFixed(1)) });
  // Said once per change, not once per word.
  const end = c.turns.at(-1)?.end, status = c.busy ? t('chat.thinking') : end?.status === 'completed' ? t('chat.done') : '';
  if (part('status').textContent !== status) part('status').textContent = status;
  const go = part('go'), off = !c.id || !!c.over || c.opening;
  go.type = c.busy ? 'button' : 'submit';
  if (c.busy) go.dataset.chat = 'stop'; else delete go.dataset.chat;
  go.textContent = t(c.busy ? 'chat.stop' : 'chat.send');
  go.disabled = off || !!c.stopping;
  panel.dialog.querySelector('.chat-f [data-chat=share]').disabled = off || c.busy || !!c.share;
  const select = panel.dialog.querySelector('select'), options = c.models.map(m => '<option value="' + h(m.id) + '">' + h(m.name) + '</option>').join('');
  if (select.dataset.for !== options) { select.innerHTML = options; select.dataset.for = options; }
  select.value = c.model || '';
  select.disabled = off || c.busy;
}
