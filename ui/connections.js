import { newId } from './editor.js';
import { api, commit, flushEdits, loadFromServer, uiEvidence } from './lib/api.js';
import { statusChip } from './lib/chips.js';
import { h, ic, openDialog, sectionHead } from './lib/dom.js';
import { has, t } from './lib/i18n.js';
import { logoImg } from './lib/logos.js';
import { accountName, ago, windowLabel } from './lib/rail.js';
import { get, label } from './lib/records.js';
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
  return sectionHead('monitor', t('ai.connections'), null, '', '', null, 'g-ai') + S.usage.tools.map((tool, i) => {
    const sources = S.usage.sources.filter(s => s.adapter === tool.adapter);
    const code = tool.installed === false ? 'not_installed' : null;
    // One computer can hold several logins, each in its own folder: the button stays while one of them is not linked.
    const another = !code && tool.candidates?.some(c => !c.linked);
    const action = sources.map(sourceControls).join('') + (sources.length && !another ? '' : code ? h(failure(tool.adapter, code)) :
      '<button class="btn sm" id="connect-' + i + '" data-act="usage-connect" data-v="' + h(tool.adapter) + '">' + h(t(sources.length ? 'ai.connect_more' : 'ai.connect')) + '</button>') +
      (!code && sources.length && tool.adapter === 'claude-code' ? '<button class="btn sm" id="signin" data-act="usage-signin">' + h(t('ai.signin')) + '</button>' : '');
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
  if (action === 'usage-signin') { signIn(button); return; }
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
function addAccount(adapter, handle) {
  const [platform, name] = providerOf(adapter), ops = uiEvidence();
  let providerId = S.db.providers.find(p => p.name.toLowerCase() === name.toLowerCase())?.id;
  if (!providerId) {
    providerId = newId('providers', { name });
    ops.push({ op: 'upsert', c: 'providers', id: providerId, set: { name, kind: 'ai' }, ev: 'ev_ui_manual' });
  }
  const id = newId('accounts', { handle });
  ops.push({ op: 'upsert', c: 'accounts', id, set: { handle, platform, providerId, status: 'active' }, ev: 'ev_ui_manual' });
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
    '<button class="btn' + (action === 'ai.signin_stop' ? '' : ' pri') + '">' + h(t(action)) + '</button></div></form>';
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
  step(dialog, stepTitle(adapter, 1), consent(tool), 'ai.connect', fields => choose(fields.home?.value ?? freeHomes(tool)[0]?.id ?? null));
  return { dialog, choose };
  async function choose(candidate, known) {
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
    // The person has just signed in to this very account: no second question.
    if (known && account.value && account.value !== '+') { S.usageBusy = dialog.busy = false; dialog.querySelector('form').requestSubmit(); }
  }
}

// Claude accounts that have an address and no link of their own yet
const unlinkedClaude = () => S.db.accounts.filter(a => a.platform === 'claude' && a.status !== 'closed' && !S.usage.sources.some(s => s.accountId === a.id))
  .map(a => ({ a, email: get('emails', a.loginEmailId)?.address })).filter(x => x.email);
export function signinBody(list, said = '') {
  return (said ? '<p class="ai-error">' + h(said) + '</p>' : '') + '<p>' + h(t('ai.signin_how')) + '</p><label>' + h(t('ai.signin_which')) + (list.length ?
    '<select name="email">' + list.map(x => '<option value="' + h(x.email) + '">' + h(accountName(x.a) === x.email ? x.email : accountName(x.a) + ' \u00b7 ' + x.email) + '</option>').join('') + '<option value="">' + h(t('ai.signin_else')) + '</option></select>' : '') +
    '</label><label' + (list.length ? ' hidden' : '') + '>' + h(t('ai.signin_email')) + '<input type="email" name="other" autocomplete="off"' + (list.length ? '' : ' required') + '></label><p>' + h(t('ai.signin_safe')) + '</p>';
}
// Sign in to one more Claude account without leaving the app: Claude Code opens Anthropic's page, this dialog waits for it.
function signIn(trigger) {
  const { dialog, choose } = connect(trigger, S.usage.tools.find(x => x.adapter === 'claude-code'));
  let waiting = null;
  dialog.addEventListener('close', () => { if (waiting) usagePost('signin', { cancel: waiting }).catch(() => {}); });
  const ask = said => {
    const list = unlinkedClaude(), fields = step(dialog, t('ai.signin'), signinBody(list, said), 'ai.signin_go', async ({ email, other }) => {
      const address = email?.value || other.value.trim();
      waiting = (await usagePost('signin', { email: address }, 'claude-code')).id;
      step(dialog, t('ai.signin_wait'), '<p role="status">' + h(t('ai.signin_there', { email: address })) + '</p>', 'ai.signin_stop');
      wait(waiting);
    });
    if (fields.email) fields.email.onchange = () => { fields.other.parentElement.hidden = !!fields.email.value; fields.other.required = !fields.email.value; };
  };
  async function wait(id) {
    while (dialog.open && waiting === id) {
      await new Promise(resolve => setTimeout(resolve, 1500));
      const now = (await api('/api/usage').catch(() => null))?.signin;
      if (!now || now.state === 'waiting' && now.id === id || !dialog.open) continue;
      waiting = null;
      if (now.id !== id || now.state !== 'done') return ask(now.state === 'other' ? t('ai.signin_other', { got: now.got, email: now.email }) : t('ai.signin_failed'));
      try { await loadUsage(); await choose(now.candidate, true); }
      catch (e) { ask(e.message); }
    }
  }
  ask();
}
