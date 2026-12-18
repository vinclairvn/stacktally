import { newId } from './editor.js';
import { api, commit, flushEdits, loadFromServer, uiEvidence } from './lib/api.js';
import { statusChip } from './lib/chips.js';
import { h, ic, openDialog, sectionHead } from './lib/dom.js';
import { has, t } from './lib/i18n.js';
import { logoImg } from './lib/logos.js';
import { SIGN_IN, accountLogo, ago, usedLine, windowLabel } from './lib/rail.js';
import { accountName, get, label } from './lib/records.js';
import { render } from './render.js';
import { S } from './state.js';

export function toolName(adapter) {
  return adapter === 'codex' ? 'Codex' : adapter === 'claude-code' ? 'Claude Code' : adapter;
}
const sameRemedy = new Map([
  ['unknown_account', 'invalid_account'], ['need_revision', 'conflict'], ['need_confirm', 'need_preview'],
  ['bad_schema_version', 'corrupt'], ['EEXIST', 'config_changed']
]);
export function errorKey(code) {
  return 'ai.error.' + (sameRemedy.get(code) || code);
}
function failure(adapter, code) {
  const key = errorKey(code);
  return t(has(key) ? key : 'ai.error.unavailable', { tool: toolName(adapter) });
}
export function failed(code) {
  return !!code && !['ok', 'new', 'newer', 'duplicate', 'stale', 'waiting', 'account_unsure'].includes(code);
}
function summary(windows) {
  return (windows || []).filter(w => w.value != null && Number.isFinite(Number(w.value))).map(w =>
    h(windowLabel(w.key)) + ' ' + h(t('aiq.used', { pct: Number(w.value) }))).join(' · ');
}
export function questions() {
  // Two accounts can share a short name; a wrong answer files the reading under the wrong one.
  const name = (a, ids) => {
    const others = ids.filter(id => id !== a.id).map(id => get('accounts', id)).filter(Boolean), full = label('accounts', a);
    if (!others.some(o => accountName(o) === accountName(a))) return accountName(a);
    return others.some(o => label('accounts', o) === full) ? full + ' (' + a.id + ')' : full;
  };
  return (S.usage?.unsure || []).map(item => '<section class="ai-question"><h2>' + h(t('ai.which')) + '</h2><p>' +
    h(toolName(item.adapter)) + ' · ' + summary(item.windows) + '</p><div class="row">' +
    item.accountIds.map(id => {
      const a = get('accounts', id);
        return !a ? '' : '<button class="btn sm" data-act="usage-assign" data-v="' + h(item.id) + '" data-account="' + h(id) + '" title="' + h(label('accounts', a)) + '"><span>' +
          h(name(a, item.accountIds)) + '</span></button>';
    }).join('') + '</div></section>').join('');
}
function sourceControls(s) {
  const a = get('accounts', s.accountId), checked = core.parseT(s.checkedAt);
  const id = h(s.id);
  const unfinished = s.adapter === 'claude-code' && s.statusLineInstalled === false && s.code !== 'unlinked';
  // Every row reads the same way: one chip, the account, the menu; what to do, if anything, on its own line below.
  const bad = failed(s.code), waiting = s.code === 'waiting' || s.code === 'account_unsure';
  const state = !s.on ? statusChip('', h(t('ai.paused'))) : bad ? statusChip('red', h(t('ai.attention'))) :
    unfinished ? statusChip('amber', h(t('ai.unfinished'))) : waiting ? statusChip('', h(t('ai.waiting'))) : statusChip('green', h(t('ai.connected')));
  const todo = !s.on ? '' : bad ? h(failure(s.adapter, s.code)) : unfinished ? h(t('ai.incomplete')) + ' <button class="btn sm" data-act="usage-install" data-v="' + id +
    '">' + h(t('ai.continue')) + '</button>' : s.code === 'waiting' ? h(t('ai.wait')) : s.code === 'account_unsure' ? h(t('ai.answer')) : '';
  return '<div class="ai-source"><span class="ai-state">' + state + '</span><span class="ai-acct">' + h(a ? accountName(a) : s.accountId) +
    (checked == null ? '' : ' <span class="ai-reset">' + h(t('ai.checked', { ago: ago(checked) })) + '</span>') + '</span>' +
    '<details><summary class="ib" aria-label="' + h(t('ai.manage', { tool: toolName(s.adapter) })) + '">' + ic('settings') + '</summary>' +
    '<div class="row"><button class="btn sm" data-act="usage-pause" data-v="' + id + '">' + h(t(s.on ? 'ai.pause' : 'ai.resume')) +
    '</button><button class="btn sm danger" data-act="usage-unlink" data-v="' + id + '">' + h(t('ai.disconnect')) + '</button></div></details>' +
    (todo ? '<p class="ai-note' + (bad ? ' ai-error' : '') + '">' + todo + '</p>' : '') + '</div>';
}
export function connections() {
  return sectionHead('monitor', t('ai.connections'), null, '', S.usage.tools.some(x => x.installed !== false && SIGN_IN[x.adapter]) ? '<button class="btn sm" id="signin" data-act="usage-signin">' + ic('plus') + h(t('ai.signin')) + '</button>' : '', null, 'g-ai') + S.usage.tools.map((tool, i) => {
    const sources = S.usage.sources.filter(s => s.adapter === tool.adapter);
    const code = tool.installed === false ? 'not_installed' : null;
    // One computer can hold several logins, each in its own folder: the button stays while one of them is not linked.
    const another = !code && tool.candidates?.some(c => !c.linked);
    const action = sources.map(sourceControls).join('') + (sources.length && !another ? '' : code ? h(failure(tool.adapter, code)) :
      '<button class="btn sm" id="connect-' + i + '" data-act="usage-connect" data-v="' + h(tool.adapter) + '">' + h(t(sources.length ? 'ai.connect_more' : 'ai.connect')) + '</button>');
    const logo = tool.adapter === 'codex' ? 'openai' : tool.adapter === 'claude-code' ? 'claude' : String(tool.adapter);
    return '<div class="ai-tool"><b>' + logoImg(logo) + h(toolName(tool.adapter)) + (tool.adapter === 'claude-code' ? '<small>' + h(t('chat.no_claude')) + '</small>' : '') + '</b><div>' + action + '</div></div>';
  }).join('');
}

let loadId = 0;
export async function loadUsage() {
  const id = ++loadId;
  const j = await api('/api/usage', { signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (id !== loadId || S.stopped) return;
  S.usageError = null;
  if (j?._status === 404) S.usage = null;
  else if (j?._status === 200 && Array.isArray(j.tools)) S.usage = {
    tools: j.tools, sources: j.sources || [], unsure: j.unsure || [], live: j.live || [], turns: j.turns || {}
  };
  else S.usageError = t('ai.load_error');
  if ((S.view === 'ai' || S.view === 'today') && !S.modal && !S.arrange && !S.usageBusy) render();
}
// An open page does not wait for the server's own 15 minutes. A link that failed does: asking more often would not help it.
const checkAfter = 5 * 60000;
export async function freshUsage() {
  await loadUsage();
  if (S.mode !== 'rw' || S.usageBusy || document.visibilityState === 'hidden') return;
  const old = (S.usage?.sources || []).some(s => s.on && !failed(s.code) && !(Date.now() - Date.parse(s.checkedAt) < checkAfter));
  if (!old) return;
  await api('/api/usage/refresh', { method: 'POST', body: {} }).catch(() => null);
  await loadUsage();
}
export async function usagePost(action, body, adapter) {
  const result = await api('/api/usage/' + action, { method: 'POST', body }).catch(() => null);
  const code = result?.code || result?.error;
  if (result?._status === 409 && !has(errorKey(code))) throw new Error(t('ai.error.conflict'));
  if (!result || result._status >= 300 || failed(code)) {
    throw Object.assign(new Error(failure(adapter || result?.adapter || t('nav.ai'), code)), { code });
  }
  return result;
}
async function syncUsage(results = []) {
  // Re-read the committed workspace, including its revision. Never replace unsaved edits.
  await loadUsage();
  for (const { source, code } of results) {
    const row = S.usage?.sources.find(s => s.id === source);
    if (row) row.code = code;
  }
  if (!S.pending.length && !S.saving) await loadFromServer(true);
}
export async function usageAction(action, button) {
  if (S.usageBusy || S.stopped) return;
  if (S.mode !== 'rw') { S.usageError = t('shell.ro_bar'); render(); return; }
  const id = button.dataset.v;
  S.usageNotice = null;
  if (action === 'usage-connect') {
    const tool = S.usage.tools.find(x => x.adapter === id);
    if (tool) connect(button, tool);
    return;
  }
  if (action === 'usage-signin') { signIn(button, id); return; }
  S.usageBusy = true;
  button.disabled = true;
  try {
    if (!await flushEdits()) throw new Error(t('bk.pending'));
    const baseRev = S.baseRev;
    let results;
    if (action === 'usage-refresh') {
      if (!S.usage) await loadUsage();
      if (S.usage) {
        results = (await usagePost('refresh', button.dataset.source ? { source: button.dataset.source } : {})).results;
      }
    } else if (action === 'usage-assign') {
      await usagePost('assign', { unsure: id, accountId: button.dataset.account, baseRev });
    } else {
      const s = S.usage.sources.find(x => x.id === id);
      if (!s) throw new Error(failure(null, 'invalid_source'));
      if (action === 'usage-install') return await lineDialog(button, s.id);
      if (action === 'usage-unlink' && s.adapter === 'claude-code' && s.statusLineInstalled) {
        return await lineDialog(button, s.id, true);
      }
      if (action === 'usage-pause') await usagePost('pause', { source: id, on: !s.on, baseRev }, s.adapter);
      if (action === 'usage-unlink') await usagePost('unlink', { source: id, baseRev }, s.adapter);
    }
    await syncUsage(results);
  } catch (e) {
    await loadUsage();
    S.usageError = e.message;
  } finally {
    S.usageBusy = false;
    render();
    if (!S.modal && !document.querySelector('.ai-dialog[open]')) document.getElementById('ai-refresh')?.focus();
  }
}

function providerOf(adapter) {
  return adapter === 'claude-code' ? ['claude', 'Anthropic'] : adapter === 'codex' ? ['chatgpt', 'OpenAI'] : [adapter, toolName(adapter)];
}
export function accountOptions(adapter, display) {
  const [platform, provider] = providerOf(adapter);
  const accounts = S.db.accounts.filter(a => a.status !== 'closed' && (a.platform === platform ||
    get('providers', a.providerId)?.name.toLowerCase() === provider.toLowerCase()));
  const matches = accounts.filter(a => !display?.email ||
    get('emails', a.loginEmailId)?.address.toLowerCase() === String(display.email).toLowerCase());
  const selected = matches.length === 1 ? matches[0].id : '';
  return '<option value="">' + h(t('ai.choose')) + '</option>' + accounts.map(a =>
    '<option value="' + h(a.id) + '"' + (selected === a.id ? ' selected' : '') + '>' + h(label('accounts', a)) + '</option>').join('') +
    '<option value="+"'+ (!matches.length ? ' selected' : '') + '>' + h(t('ai.new')) + '</option>';
}
// Only the name the user types is stored. Preview identity and plan never enter the ops.
function addAccount(adapter, handle, address) {
  const [platform, name] = providerOf(adapter), ops = uiEvidence();
  let providerId = S.db.providers.find(p => p.name.toLowerCase() === name.toLowerCase())?.id;
  if (!providerId) {
    providerId = newId('providers', { name });
    ops.push({ op: 'upsert', c: 'providers', id: providerId, set: { name, kind: 'ai' }, ev: 'ev_ui_manual' });
  }
  let loginEmailId = address && S.db.emails.find(e => e.address?.toLowerCase() === address.toLowerCase())?.id;
  if (address && !loginEmailId) {
    loginEmailId = newId('emails', { address });
    ops.push({ op: 'upsert', c: 'emails', id: loginEmailId, set: { address }, ev: 'ev_ui_manual' });
  }
  const id = newId('accounts', { handle });
  ops.push({ op: 'upsert', c: 'accounts', id, set: { handle, platform, providerId, status: 'active', ...(loginEmailId && { loginEmailId }) }, ev: 'ev_ui_manual' });
  if (!commit(ops, null, { quiet: true })) throw new Error(t('ai.bad_name'));
  return id;
}
const freeHomes = tool => (tool.candidates || []).filter(c => !c.linked);
export function consent(tool) {
  const name = toolName(tool.adapter);
  const net = typeof tool.network === 'boolean' ? t(tool.network ? 'ai.online' : 'ai.local', { tool: name }) : tool.network;
  const homes = freeHomes(tool);
  return '<p>' + h(t('ai.explain', { tool: name })) + '</p><p><b>' + h(t('ai.network')) + '</b> ' + h(net) +
    '</p><p><b>' + h(t('ai.writes')) + '</b> ' + h(tool.writes) + '</p><p>' + h(t('ai.interval')) + '</p>' +
    (homes.length > 1 ? '<label>' + h(t('ai.home')) + '<select name="home" required><option value="">' + h(t('ai.choose')) + '</option>' +
      homes.map(c => '<option value="' + h(c.id) + '">' + h(c.name) + '</option>').join('') + '</select></label>' : '');
}
export function previewBody(adapter, preview) {
  const display = preview.display || {};
  const identity = [display.email, display.plan].filter(Boolean).join(' · ');
  return (identity ? '<p><b>' + h(identity) + '</b><br>' + h(t('ai.private')) + '</p>' : '') +
    '<p>' + summary(preview.windows) + '</p><label>' + h(t('ai.which')) +
    '<select name="account" required>' + accountOptions(adapter, display) + '</select></label>' +
    '<label>' + h(t('ai.nickname')) + '<input name="nickname" autocomplete="off"></label>';
}
export function lineBody(change) {
  return '<p>' + h(t('ai.change')) + '</p>' + ['before', 'after'].map(k =>
    '<b>' + h(t('ai.' + k)) + '</b><pre>' + h(change[k] ?? t('ai.no_line')) + '</pre>').join('');
}

function step(dialog, title, body, action, submit) {
  dialog.innerHTML = '<div class="drawer-h"><h2 id="local-title" tabindex="-1">' + h(title) +
    '</h2><button class="x" data-dismiss aria-label="' + h(t('shell.close')) +
    '">×</button></div><form class="form">' + body + '<p class="ai-error" role="alert"></p><div class="modal-f">' +
    (submit ? '<button type="button" class="btn" data-dismiss>' + h(t('ed.cancel')) + '</button>' : '') +
    '<button class="btn pri">' + h(t(action)) + '</button></div></form>';
  const form = dialog.querySelector('form');
  form.onsubmit = async e => {
    e.preventDefault();
    if (dialog.busy) return;
    if (!submit) { dialog.close(); return; }
    dialog.busy = S.usageBusy = true;
    const error = form.querySelector('[role=alert]');
    error.textContent = '';
    for (const b of dialog.querySelectorAll('button,select,input')) b.disabled = true;
    try {
      await submit(form.elements);
    } catch (e) {
      if (S.modal?.kind === 'conflict') dialog.close();
      else error.textContent = e.message;
    } finally {
      dialog.busy = S.usageBusy = false;
      for (const b of dialog.querySelectorAll('button,select,input')) b.disabled = false;
      render();
    }
  };
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('h2').focus();
  return form.elements;
}

const stepTitle = (adapter, n) => t('ai.step', { tool: toolName(adapter), n });
async function lineDialog(trigger, source, remove = false, existing) {
  const adapter = 'claude-code', action = remove ? 'remove' : 'install';
  const post = action => usagePost('statusline', { action, source, ...(action === 'preview' ? {} : { confirm: 'install', previewId: change.previewId }) }, adapter);
  const changed = e => ['config_changed', 'missing_wrapper', 'missing_command', 'invalid_config', 'invalid_command'].includes(e.code);
  async function unlink(edited) {
    await usagePost('unlink', { source, baseRev: S.baseRev }, adapter);
    if (edited) S.usageNotice = t('ai.left_alone');
    await syncUsage();
  }
  let change;
  try {
    change = await post('preview');
  } catch (e) {
    if (remove && changed(e)) return unlink(true);
    throw e;
  }
  if (!change.previewId || change.action !== action || typeof (remove ? change.before : change.after) !== 'string') {
    if (remove && change.action === 'install') return unlink(true);
    throw new Error(failure(adapter, 'config_changed'));
  }
  const dialog = existing || openDialog(trigger, 'ai-dialog');
  step(dialog, remove ? t('ai.remove') : stepTitle(adapter, 3), lineBody(change),
    remove ? 'ai.remove_disconnect' : 'ai.install', async () => {
      if (!await flushEdits()) throw new Error(t('bk.pending'));
      if (remove) {
        let edited = false;
        try { await post(action); }
        catch (e) {
          if (!changed(e)) throw e;
          edited = true;
        }
        // Removal has finished. If unlink conflicts, return to the updated link instead of retrying removal.
        dialog.close();
        try { await unlink(edited); }
        catch (e) { await syncUsage(); S.usageError = e.message; }
      } else {
        await post(action);
        step(dialog, t('ai.connected'), '<p>' + h(t('ai.wait')) + '</p>', 'ai.done');
        await syncUsage();
      }
    });
}

function connect(trigger, tool) {
  const dialog = openDialog(trigger, 'ai-dialog'), adapter = tool.adapter, claude = adapter === 'claude-code';
  step(dialog, stepTitle(adapter, 1), consent(tool), 'ai.connect', async fields => {
    const candidate = fields.home?.value ?? freeHomes(tool)[0]?.id ?? null;
    const preview = await usagePost('preview', { adapter, candidate }, adapter);
    if (!preview.previewId) throw new Error(failure(adapter, 'malformed'));
    const { account, nickname } = step(dialog, stepTitle(adapter, 2), previewBody(adapter, preview), 'ai.connect', async () => {
      if (!await flushEdits()) throw new Error(t('bk.pending'));
      let accountId = account.value;
      if (accountId === '+') {
        const handle = nickname.value.trim();
        if (!handle) throw new Error(t('ai.bad_name'));
        accountId = addAccount(adapter, handle);
        account.add(new Option(handle, accountId, true, true));
        account.onchange();
        if (!await flushEdits()) throw new Error(t('bk.pending'));
      }
      const result = await usagePost('link', { previewId: preview.previewId, accountId, baseRev: S.baseRev }, adapter);
      await syncUsage();
      if (claude && S.usage?.sources.find(s => s.id === result.source)?.statusLineInstalled === undefined) {
        // An account with its own folder: nothing to set up there, its number is fetched at once.
        const { results } = await usagePost('refresh', { source: result.source }, adapter);
        await syncUsage(results);
        const u = core.usageStatus(S.db, accountId, Date.now(), S.usage?.live);
        step(dialog, stepTitle(adapter, 3), '<p>' + h(t('ai.connected')) + '</p><p>' + (summary(u.windows) || h(t('ai.wait'))) + '</p>', 'ai.done');
      } else if (claude) {
        // The link is committed even if the settings preview fails or the user closes step 3.
        try { await lineDialog(trigger, result.source, false, dialog); }
        catch (e) { dialog.close(); S.usageError = e.message; }
      } else {
        step(dialog, stepTitle(adapter, 3), '<p>' + h(t('ai.connected')) + '</p><p>' +
          (summary(preview.windows) || h(t('ai.wait'))) + '</p>', 'ai.done');
      }
    });
    account.onchange = () => {
      nickname.required = account.value === '+';
      nickname.parentElement.hidden = !nickname.required;
    };
    account.onchange();
  });
}

// Every AI account whose quota can be read, and what is left to do with each: nothing, or one sign-in.
export function signinRows() {
  return S.db.accounts.filter(a => a.status !== 'closed').flatMap(a => {
    const adapter = Object.keys(SIGN_IN).find(k => SIGN_IN[k].platform === a.platform), tool = S.usage.tools.find(x => x.adapter === adapter);
    const source = S.usage.sources.find(s => s.accountId === a.id), email = get('emails', a.loginEmailId)?.address;
    if (!tool || (!email && !source)) return [];
    const state = source && source.code !== 'logged_out' ? !source.on ? 'paused' : failed(source.code) ? 'bad' : 'ok' : tool.installed === false ? 'none' : email ? 'go' : 'bad';
    return [{ a, adapter, email, state }];
  }).sort((x, y) => (x.state === 'go') - (y.state === 'go'));
}
// wait: the account being signed in to (its id, or '' for one that is not in the list). said: what went wrong, under that same row. fresh: linked just now.
// url: the sign-in page the provider's program printed, offered in case no browser tab opened (the server passes only https links on the provider's own sign-in hosts).
export function signinBody(rows, { wait, said, at, fresh, other, url } = {}) {
  const busy = wait !== undefined, link = url && /^https:\/\//.test(url) ? '<p class="sg-u"><a href="' + h(url) + '" target="_blank" rel="noopener noreferrer" data-act="ext">' + ic('ext') + h(t('ai.sg_link')) + '</a></p>' : '';
  const track = adapter => '<ol class="sg-t" role="status">' + [['ok', 'ai.sg_opened'], ['now', 'ai.sg_there'], ['', 'ai.sg_number']].map(([k, key]) =>
    '<li class="' + k + '"><i>' + (k === 'ok' ? ic('check') : '') + '</i>' + h(t(key, { site: SIGN_IN[adapter].site })) + '</li>').join('') + '</ol>' + link;
  const chip = { ok: ['green', 'ai.connected'], paused: ['', 'ai.paused'], bad: ['red', 'ai.attention'], none: ['', 'ai.sg_missing'] };
  const error = id => said && at === id ? '<p class="ai-error" role="alert">' + h(said) + '</p>' : '';
  return '<div class="sg">' + rows.map(({ a, adapter, email, state }) => {
    const on = wait === a.id, c = chip[state], used = fresh === a.id && usedLine(core.usageStatus(S.db, a.id, Date.now(), S.usage?.live));
    return '<div class="sg-r' + (on ? ' on' : '') + '">' + accountLogo(a) + '<div class="tw"><b>' + h(accountName(a)) + '</b><small title="' + h(email || '') + '">' + h(used || email || SIGN_IN[adapter].site) + '</small></div>' +
      (on ? '' : state === 'go' ? '<button type="button" class="btn sm" data-go="' + h(a.id) + '"' + (busy ? ' disabled' : '') + '>' + ic('ext') + h(t('ai.sg_go')) + '</button>' :
        statusChip(c[0], h(t(c[1], { tool: toolName(adapter) })))) + (on ? track(adapter) : error(a.id)) + '</div>';
  }).join('') + (wait === '' ? '<div class="sg-r on">' + logoImg(SIGN_IN[other.adapter].logo) + '<div class="tw"><b>' + h(other.email) + '</b><small>' + h(SIGN_IN[other.adapter].site) + '</small></div>' + track(other.adapter) + '</div>' :
    '<details class="sg-o"' + (at === '' ? ' open' : '') + '><summary>' + ic('plus') + h(t('ai.sg_other')) + '</summary><label>' + h(t('ai.sg_email')) + '<input type="email" name="email" autocomplete="off" value="' + h(at === '' ? other?.email || '' : '') + '"></label><div class="row">' +
    Object.keys(SIGN_IN).filter(k => S.usage.tools.some(x => x.adapter === k && x.installed !== false)).map(k => '<button type="button" class="btn sm" data-other="' + k + '"' + (busy ? ' disabled' : '') + '>' + logoImg(SIGN_IN[k].logo) + h(SIGN_IN[k].site) + '</button>').join('') + '</div>' + error('') + '</details>') + '</div>' +
    (busy ? '<p class="sg-w">' + h(t('ai.sg_check')) + '</p><div class="modal-f"><button type="button" class="btn" data-stop>' + h(t('ai.sg_stop')) + '</button></div>' :
      '<details class="sg-l"><summary>' + ic('lock') + h(t('ai.sg_safe')) + '</summary><p>' + h(t('ai.sg_how')) + '</p>' + S.usage.tools.filter(x => SIGN_IN[x.adapter]).map(x => '<p>' + h(x.writes) + '</p>').join('') + '</details>');
}
// Sign in to accounts one after another without leaving the app: the provider's own program opens its page, this window waits for it.
// first: the account whose own panel asked for it; its page opens at once.
function signIn(trigger, first) {
  const dialog = openDialog(trigger, 'ai-dialog');
  let view = {}, id = null, row = null;
  const show = next => {
    view = next;
    const keep = dialog.querySelector('.sg')?.scrollTop;
    dialog.innerHTML = '<div class="drawer-h"><h2 id="local-title" tabindex="-1">' + h(t('ai.sg_title')) + '</h2><button class="x" data-dismiss aria-label="' + h(t('shell.close')) + '">×</button></div><div class="form">' + signinBody(signinRows(), view) + '</div>';
    if (!dialog.open) dialog.showModal();
    const on = dialog.querySelector('.sg-r.on');
    if (keep) dialog.querySelector('.sg').scrollTop = keep;
    on?.scrollIntoView?.({ block: 'nearest' });
    (dialog.querySelector('[data-stop]') || dialog.querySelector('h2'))?.focus();
  };
  const cancel = () => { if (id) usagePost('signin', { cancel: id }).catch(() => {}); id = null; };
  dialog.addEventListener('close', cancel);
  dialog.addEventListener('click', e => {
    const go = e.target.closest?.('[data-go]'), other = e.target.closest?.('[data-other]');
    if (e.target.closest?.('[data-stop]')) { cancel(); show({}); }
    else if (go) start(signinRows().find(r => r.a.id === go.dataset.go));
    else if (other) start({ adapter: other.dataset.other, email: dialog.querySelector('[name=email]').value.trim() });
  });
  async function start(r) {
    if (id || view.wait !== undefined) return;
    row = r;
    const at = r.a?.id ?? '', other = r.a ? undefined : r;
    show({ wait: at, other });
    try {
      const started = (await usagePost('signin', { adapter: r.adapter, email: r.email }, r.adapter)).id;
      if (!dialog.open || view.wait !== at) return usagePost('signin', { cancel: started }).catch(() => {});
      id = started;
      while (id === started && dialog.open) {
        await new Promise(resolve => setTimeout(resolve, 1000));
        const now = (await api('/api/usage').catch(() => null))?.signin;
        if (now && id === started && now.id === started && now.state === 'waiting' && now.url && now.url !== view.url && dialog.open) show({ ...view, url: now.url });
        if (!now || id !== started || (now.id === started && now.state === 'waiting')) continue;
        id = null;
        if (now.id !== started || now.state !== 'done') throw new Error(now.state === 'other' ? t('ai.sg_wrong', { got: now.got, email: now.email }) : t('ai.sg_failed'));
        show({ fresh: await finish(row, now.candidate) });
      }
    } catch (e) {
      id = null;
      if (dialog.open) show({ said: e.message, at, other });
    }
  }
  async function finish({ a, adapter, email }, candidate) {
    S.usageBusy = true;
    try {
      if (!await flushEdits()) throw new Error(t('bk.pending'));
      await loadUsage();
      const known = S.usage.tools.find(x => x.adapter === adapter).candidates.find(c => c.id === candidate);
      let accountId = a?.id ?? S.db.accounts.find(x => x.status !== 'closed' && x.platform === SIGN_IN[adapter].platform && get('emails', x.loginEmailId)?.address?.toLowerCase() === email.toLowerCase())?.id;
      if (!accountId) {
        accountId = addAccount(adapter, email.replace(/@.*/, ''), email);
        if (!await flushEdits()) throw new Error(t('bk.pending'));
      }
      let source;
      if (!known?.linked) {
        const { previewId, code } = await usagePost('preview', { adapter, candidate }, adapter);
        if (!previewId) throw new Error(failure(adapter, code || 'malformed'));
        ({ source } = await usagePost('link', { previewId, accountId, baseRev: S.baseRev }, adapter));
        await loadFromServer(true);
      }
      const { results } = await usagePost('refresh', source ? { source } : {}, adapter);
      await syncUsage(results);
      return accountId;
    } finally { S.usageBusy = false; render(); }
  }
  show({});
  const own = first && signinRows().find(r => r.a.id === first && r.state === 'go');
  if (own) start(own);
}
