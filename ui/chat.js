import { loadUsage } from './connections.js';
import { api, apiRequest, loadFromServer } from './lib/api.js';
import { h, ic, openDialog } from './lib/dom.js';
import { t } from './lib/i18n.js';
import { logoOf, provTile } from './lib/logos.js';
import { chatBlocked, chatMessage as message, chatSource, dayTime, usageRows } from './lib/rail.js';
import { accountName, aiPlan, get, planTitle, planWho } from './lib/records.js';
import { S } from './state.js';

// ---------- chat: one assistant for the whole app, opened from the corner button ----------
// It runs on one ChatGPT account at a time through Codex: the one with the most quota left, unless the person picks another.
// The server keeps the conversation; this tab holds its key.
export { chatBlocked, chatSource };
const KEY = 'stacktally:chat';
let c = null; // the conversation
let panel = null; // the open dialog

function remember() {
  try { sessionStorage.setItem(KEY, JSON.stringify(c?.id && !c.over ? { id: c.id, source: c.source, accountId: c.accountId, models: c.models, model: c.model, files: c.files, sent: c.sent, noData: c.noData } : {})); } catch { /* private mode: the chat ends with the page */ }
}
function recall() {
  try { return JSON.parse(sessionStorage.getItem(KEY) || '{}'); } catch { return {}; }
}
const fresh = (source, accountId) => ({ source, accountId, id: null, models: [], model: null, files: 0, seq: 0, turns: [], busy: false, over: null, error: null,
  share: null, preview: false, sent: null, noData: false, picking: false, draft: '' });

async function post(action, body) {
  const r = await api('/api/chat/' + action, { method: 'POST', body }).catch(() => null);
  if (r?._status === 200) return r;
  const code = action === 'open' && r?.code === 'unsafe' ? 'unsafe_open' : r?.code || 'unavailable'; // before a chat starts it is the setup that is unsafe, not an answer
  throw Object.assign(new Error(message(code)), { code: r?.code || 'offline' });
}

// ---------- which account the chat runs on ----------
// Every account that can chat now, the most quota left first. Left = 100 minus the tightest window's use.
export function chatAccounts() {
  return usageRows(true).filter(r => chatSource(r.a.id) && !chatBlocked(r))
    .map(r => ({ row: r, source: chatSource(r.a.id), left: r.tight?.value == null ? null : Math.max(0, 100 - r.tight.value) }))
    .sort((x, y) => (y.left ?? -1) - (x.left ?? -1));
}
// Why nobody can chat. Linked accounts that are all out of quota say when the first comes back.
export function noneText() {
  const linked = usageRows(true).filter(r => chatSource(r.a.id));
  if (!linked.length) return t('chat.none');
  const back = Math.min(...linked.flatMap(r => (r.u.windows || []).filter(w => w.state === 'limit' && w.resetsAt > Date.now()).map(w => w.resetsAt)));
  return t('chat.all_out') + (Number.isFinite(back) ? ' ' + t('ai.back_at', { when: dayTime(back) }) + '.' : '');
}

// ---------- events from the server ----------
export function applyEvent(c, e) {
  if (e.seq <= c.seq) return; // a reconnect can repeat what was already shown
  c.seq = e.seq;
  if (e.type === 'user') {
    c.turns.push({ question: e.text, answer: '', shared: e.shared, end: null });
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
export async function openChat(trigger) {
  if (!c) {
    const kept = recall();
    c = kept.id ? Object.assign(fresh(kept.source, kept.accountId), kept) : fresh(null, null);
  }
  const best = chatAccounts()[0];
  // A conversation whose account can no longer chat gives way to the best one.
  if (!c.id && best) Object.assign(c, { source: best.source.id, accountId: best.row.a.id });
  const dialog = openDialog(trigger, 'chat');
  panel = { dialog };
  dialog.addEventListener('close', () => { if (panel?.dialog === dialog) panel = null; });
  dialog.addEventListener('click', onClick);
  dialog.addEventListener('submit', e => { e.preventDefault(); submit(); });
  dialog.addEventListener('input', e => { if (e.target.name === 'text') { c.draft = e.target.value; grow(e.target); } });
  dialog.addEventListener('change', e => { if (e.target.name === 'model') { c.model = e.target.value; remember(); } });
  dialog.addEventListener('keydown', e => {
    if (e.target.name === 'text' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
  });
  dialog.innerHTML = frame(c);
  dialog.showModal();
  paint(c);
  dialog.querySelector('textarea').focus();
  if (!c.source) return;
  if (c.id && !c.busy && !c.over) { c.busy = true; paint(c); await follow(c); }
  if (!c.id || c.over === 'gone') await start(c);
}
async function start(c, source, accountId) {
  if (c.opening) return;
  Object.assign(c, { ...fresh(source || c.source, accountId || c.accountId), draft: c.draft, noData: c.noData, opening: true });
  paint(c);
  try {
    const r = await post('open', { source: c.source });
    Object.assign(c, { id: r.chat, models: r.models, files: r.instructionFiles, model: (r.models.find(m => m.isDefault) || r.models[0])?.id });
    remember();
  } catch (e) { c.error = e.message; }
  c.opening = false;
  paint(c);
}
async function submit(text) {
  const field = panel.dialog.querySelector('textarea');
  text = (text ?? field.value).trim();
  if (!text || c.busy || !c.id || c.over) return;
  c.busy = true; c.error = c.stream = null;
  paint(c);
  try {
    // The data goes with the first question, and again whenever it changed since. What goes is exactly what "See what is sent" shows.
    const data = c.noData ? null : await post('share', {});
    const attach = data && data.digest !== c.sent;
    const body = { chat: c.id, text, model: c.model, request: crypto.randomUUID(), ...(attach ? { share: data.digest } : {}) };
    // One retry after a lost reply: the request id makes the server answer with the turn it already started.
    await post('send', body).catch(e => { if (e.code !== 'offline') throw e; return post('send', body); });
    if (attach) c.sent = data.digest;
    Object.assign(c, { draft: '' });
    field.value = ''; grow(field);
  } catch (e) {
    Object.assign(c, { busy: false, error: e.message });
    if (['chat_gone', 'link_changed'].includes(e.code)) c.over = e.code;
    paint(c);
    return;
  }
  await follow(c);
}
async function onClick(e) {
  const rec = e.target.closest('[data-rec]');
  if (rec) {
    // A record named in an answer opens in its own panel; the chat stays where it was.
    const [col, ...id] = rec.dataset.rec.split(':');
    panel.dialog.close();
    const { render } = await import('./render.js');
    S.drawer = { c: col, id: id.join(':') }; S.q = ''; render();
    return;
  }
  const el = e.target.closest('[data-chat]'), action = el?.dataset.chat;
  if (!action || !c) return;
  if (action === 'stop') { c.stopping = true; paint(c); await post('stop', { chat: c.id }).catch(() => {}); c.stopping = false; }
  if (action === 'new') {
    if (c.id && !c.over) await post('close', { chat: c.id }).catch(() => {});
    await start(c);
  }
  if (action === 'pick') c.picking = !c.picking;
  if (action === 'use') {
    c.picking = false;
    const pick = chatAccounts().find(x => x.source.id === el.dataset.v);
    if (pick && pick.source.id !== c.source) {
      if (c.id && !c.over) await post('close', { chat: c.id }).catch(() => {});
      await start(c, pick.source.id, pick.row.a.id);
    }
  }
  if (action === 'ask') { paint(c); await submit(el.dataset.q); return; }
  if (action === 'see') {
    if (c.preview) c.preview = false;
    else { try { c.share = await post('share', {}); c.preview = true; } catch (err) { c.error = err.message; } }
  }
  if (action === 'nodata') { c.noData = !c.noData; c.preview = false; remember(); }
  if (action === 'connect') { panel.dialog.close(); location.hash = '#/ai'; return; }
  paint(c);
  if (action !== 'stop' && panel) panel.dialog.querySelector('textarea').focus();
}

// ---------- drawing: the composer stays in place so typing is never interrupted ----------
function grow(field) { field.style.height = 'auto'; field.style.height = Math.min(field.scrollHeight + 5, 180) + 'px'; }
function frame(c) {
  return '<header class="chat-h"><span class="chat-ic">' + ic('chat') + '</span><div><h2 id="local-title">' + h(t('chat.title')) + '</h2></div>' +
    '<button class="btn sm" data-chat="new">' + ic('plus') + h(t('chat.new')) + '</button><button class="x" data-dismiss aria-label="' + h(t('shell.close')) + '">×</button></header>' +
    '<div data-part="who"></div>' +
    '<div class="chat-b" data-part="log" tabindex="0" aria-label="' + h(t('chat.log')) + '"></div><p class="sr" role="status" data-part="status"></p>' +
    '<form class="chat-f"><div data-part="note"></div><textarea name="text" rows="1" maxlength="32000" aria-label="' + h(t('chat.ask')) + '" placeholder="' + h(t('chat.ask')) + '">' + h(c.draft) + '</textarea>' +
    '<div class="row"><select name="model" class="fsel" aria-label="' + h(t('chat.model')) + '"></select>' +
    '<button class="btn pri" data-part="go"></button></div></form>';
}
const leftText = x => x.left == null ? t('chat.no_number') : t('chat.left', { n: x.left });
function accountChip(x, attrs, more) {
  const a = x.row.a;
  return '<button type="button" class="chat-acct" ' + attrs + '>' + provTile(a.providerId, a.platform) + '<b>' + h([accountName(a), aiPlan(a)].filter(Boolean).join(' · ')) + '</b><small>' + h(leftText(x)) + '</small>' +
    (more ? ic('chev_d') : '') + '</button>';
}
export function whoHtml(c) {
  const list = chatAccounts(), mine = list.find(x => x.source.id === c.source);
  if (!mine && !c.id) {
    return '<div class="chat-who none"><p>' + h(noneText()) + '</p><button type="button" class="btn sm" data-chat="connect">' + h(t('chat.connect')) + '</button></div>';
  }
  const a = get('accounts', c.accountId), here = mine || { row: { a }, left: null };
  return '<div class="chat-who">' + (a ? accountChip(here, 'data-chat="pick" aria-expanded="' + c.picking + '"' + (list.length > 1 ? '' : ' disabled'), list.length > 1) : '') +
    (c.picking ? '<div class="chat-pick"><p>' + h(t('chat.switch_new')) + '</p>' + list.map(x => accountChip(x, 'data-chat="use" data-v="' + h(x.source.id) + '"' + (x.source.id === c.source ? ' aria-current="true"' : ''))).join('') + '</div>' : '') + '</div>';
}
// Plans and domains named in an answer, in the order they appear: at most three, matched on this computer.
export function recordsIn(text) {
  const low = String(text || '').toLowerCase(), found = [];
  const add = (col, rec, name, label) => { const at = name && name.length >= 4 ? low.indexOf(name.toLowerCase()) : -1; if (at >= 0) found.push({ col, rec, name, label, at }); };
  const plans = S.db.subscriptions.filter(s => s.status !== 'canceled').map(s => ({ s, w: planWho(s), title: planTitle(s) }));
  // An answer may name the plan in full, or only its account or its AI when no other plan shares that.
  plans.forEach(({ s, w, title }) => [title, s.name, ...['name', 'plan'].filter(k => plans.filter(p => p.w[k] === w[k]).length === 1).map(k => w[k])]
    .forEach(name => add('subscriptions', s, name, title)));
  S.db.domains.forEach(d => add('domains', d, d.name, d.name));
  // A longer name that contains a shorter one wins the place ("ChatGPT Pro" over "ChatGPT").
  return found.sort((x, y) => x.at - y.at || y.name.length - x.name.length)
    .filter((x, i, all) => !all.some((o, j) => j !== i && o.at <= x.at && o.at + o.name.length >= x.at + x.name.length && o.name.length > x.name.length))
    .filter((x, i, all) => all.findIndex(o => o.rec === x.rec) === i).slice(0, 3);
}
const recChip = x => '<button type="button" class="chat-rec" data-rec="' + h(x.col + ':' + x.rec.id) + '">' + logoOf(x.col, x.rec) + '<span>' + h(x.label) + '</span></button>';
const count = n => Number(n).toLocaleString(document.documentElement.lang || undefined);
function turnHtml(turn, last, c) {
  const { end } = turn, running = last && c.busy && !end;
  const state = !end ? '' : end.status === 'interrupted' ? t('chat.stopped') : end.status === 'lost' ? t('chat.lost') :
    end.status === 'refused' ? t('chat.not_sent') + ' ' + message(end.code) : end.status === 'failed' ? message(end.code || 'failed') : '';
  const recs = end && turn.answer ? recordsIn(turn.answer) : [];
  return '<div class="chat-q">' + h(turn.question) + '</div>' + (turn.shared ? '<small class="chat-tag">' + h(t('chat.with_data')) + '</small>' : '') +
    (turn.answer || running ? '<div class="chat-ar"><span class="chat-ic">' + ic('ai') + '</span><div class="chat-a' + (running ? ' on' : '') + '">' + h(turn.answer || t('chat.thinking')) + '</div></div>' : '') +
    (recs.length ? '<div class="chat-recs">' + recs.map(recChip).join('') + '</div>' : '') +
    (state ? '<p class="chat-s' + (end.status === 'interrupted' ? '' : ' ai-error') + '">' + h(state) + '</p>' : '') +
    (end?.tokens ? '<small class="chat-n">' + h(t('chat.tokens', { total: count(end.tokens.total), input: count(end.tokens.input), cached: count(end.tokens.cached), output: count(end.tokens.output) })) + '</small>' : '');
}
const SUGGEST = ['chat.s_renew', 'chat.s_quota', 'chat.s_card'];
export function logHtml(c) {
  if (c.opening) return '<p class="chat-s">' + h(t('chat.opening')) + '</p>';
  const a = get('accounts', c.accountId), provider = get('providers', a?.providerId)?.name || 'OpenAI';
  const intro = '<div class="chat-i"><p>' + h(t('chat.private', { provider })) + '</p>' + (c.files ? '<p>' + h(t('chat.files')) + '</p>' : '') + '</div>' +
    (c.id && !c.over ? '<div class="chat-sug">' + SUGGEST.map(k => '<button type="button" class="chat-q-s" data-chat="ask" data-q="' + h(t(k)) + '">' + h(t(k)) + '</button>').join('') + '</div>' : '');
  return (c.turns.length || !c.id ? '' : intro) + c.turns.map((turn, i) => turnHtml(turn, i === c.turns.length - 1, c)).join('') +
    (c.over ? '<p class="chat-s ai-error">' + h(message(c.over)) + '</p><button type="button" class="btn" data-chat="new">' + h(t('chat.new')) + '</button>' : '') +
    (c.error ? '<p class="chat-s ai-error" role="alert">' + h(c.error) + '</p>' + (c.id ? '' : '<button type="button" class="btn" data-chat="new">' + h(t('chat.again')) + '</button>') : '');
}
// What the assistant reads, said every time, with the exact text one click away.
export function noteHtml(c) {
  const a = get('accounts', c.accountId), provider = get('providers', a?.providerId)?.name || 'OpenAI';
  return '<div class="chat-share"><span>' + h(c.noData ? t('chat.nodata_on') : t('chat.reads', { provider })) + '</span>' +
    (c.noData ? '' : '<button type="button" class="linkbtn" data-chat="see" aria-expanded="' + c.preview + '">' + h(t(c.preview ? 'chat.hide' : 'chat.see')) + '</button>') +
    '<button type="button" class="linkbtn" data-chat="nodata">' + h(t(c.noData ? 'chat.withdata' : 'chat.nodata')) + '</button>' +
    (c.preview && c.share ? '<p>' + h(t('chat.exact')) + '</p><pre>' + h(c.share.text) + '</pre>' : '') + '</div>';
}
function paint(c) {
  if (!panel || !c) return;
  const part = name => panel.dialog.querySelector('[data-part=' + name + ']'), log = part('log');
  const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
  part('who').innerHTML = whoHtml(c);
  log.innerHTML = c.source || c.id ? logHtml(c) : '';
  if (atEnd || c.turns.at(-1)?.answer === '') log.scrollTop = log.scrollHeight;
  part('note').innerHTML = c.source || c.id ? noteHtml(c) : '';
  // Said once per change, not once per word.
  const end = c.turns.at(-1)?.end, status = c.busy ? t('chat.thinking') : end?.status === 'completed' ? t('chat.done') : '';
  if (part('status').textContent !== status) part('status').textContent = status;
  panel.dialog.querySelector('.chat-h [data-chat=new]').disabled = !c.source;
  const go = part('go'), off = !c.id || !!c.over || c.opening;
  go.type = c.busy ? 'button' : 'submit';
  if (c.busy) go.dataset.chat = 'stop'; else delete go.dataset.chat;
  go.innerHTML = (c.busy ? '' : ic('send')) + h(t(c.busy ? 'chat.stop' : 'chat.send'));
  go.disabled = off || !!c.stopping;
  const select = panel.dialog.querySelector('select'), options = c.models.map(m => '<option value="' + h(m.id) + '">' + h(m.name) + '</option>').join('');
  if (select.dataset.for !== options) { select.innerHTML = options; select.dataset.for = options; }
  select.value = c.model || '';
  select.disabled = off || c.busy;
}
// The corner button on every page.
export const chatFab = () => '<button type="button" class="chat-fab" data-act="chat" aria-label="' + h(t('chat.open_label')) + '"><span class="chat-ic">' + ic('chat') + '</span>' + h(t('chat.open')) + '</button>';
