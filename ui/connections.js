import { newId } from './editor.js';
import en from './i18n/en.js';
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
function failure(adapter, code) {
  const key = 'ai.error.' + code;
  return t(has(key) ? key : 'ai.error.unavailable', { tool: toolName(adapter) });
}
function failed(code) { return code && code !== 'ok'; }
function summary(windows) {
  return (windows || []).filter(w => w.value != null && Number.isFinite(Number(w.value))).map(w =>
    h(windowLabel(w.key)) + ' ' + h(t('aiq.used', { pct: Number(w.value) }))).join(' · ');
}
export function questions() {
  return (S.usage?.unsure || []).map(item => '<div class="row ai-question"><b>' + h(t('ai.which')) + '</b><span>' +
    h(toolName(item.adapter)) + ' · ' + summary(item.windows) + '</span>' +
    item.accountIds.map(id => {
      const a = get('accounts', id);
        return !a ? '' : '<button class="btn sm" data-act="usage-assign" data-v="' + h(item.id) + '" data-account="' + h(id) + '"><span>' +
          h(label('accounts', a)) + '</span></button>';
    }).join('') + '</div>').join('');
}
function sourceControls(s) {
  const a = get('accounts', s.accountId), checked = core.parseT(s.checkedAt);
  const state = !s.on ? statusChip('', h(t('ai.paused'))) : failed(s.code) ? '<span class="ai-error">' + h(failure(s.adapter, s.code)) + '</span>' :
    statusChip('green', h(t('ai.connected')));
  const id = h(s.id);
  return '<div class="ai-source">' + state + '<span>' + h(a ? accountName(a) : s.accountId) +
    (checked == null ? '' : ' · ' + h(t('ai.checked', { ago: ago(checked) }))) + '</span>' +
    '<details><summary class="ib" aria-label="' + h(t('ai.manage', { tool: toolName(s.adapter) })) + '">' + ic('settings') + '</summary>' +
    '<div class="row"><button class="btn sm" data-act="usage-pause" data-v="' + id + '">' + h(t(s.on ? 'ai.pause' : 'ai.resume')) +
    '</button><button class="btn sm danger" data-act="usage-unlink" data-v="' + id + '">' + h(t('ai.disconnect')) + '</button></div></details></div>';
}
export function connections() {
  return sectionHead('monitor', t('ai.connections'), null, '', '', null, 'g-ai') + S.usage.tools.map((tool, i) => {
    const sources = S.usage.sources.filter(s => s.adapter === tool.adapter);
    const code = tool.installed === false ? 'not_installed' : tool.supported === false ? 'unsupported_version' : null;
    const action = sources.length ? sources.map(sourceControls).join('') : code ? h(failure(tool.adapter, code)) :
      '<button class="btn sm" id="connect-' + i + '" data-act="usage-connect" data-v="' + h(tool.adapter) + '">' + h(t('ai.connect')) + '</button>';
    const logo = tool.adapter === 'codex' ? 'openai' : tool.adapter === 'claude-code' ? 'claude' : String(tool.adapter);
    return '<div class="ai-tool"><b>' + logoImg(logo) + h(toolName(tool.adapter)) + '</b><div>' + action + '</div></div>';
  }).join('');
}

let loadId = 0;
export async function loadUsage() {
  const id = ++loadId;
  const j = await api('/api/usage', { signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (id !== loadId || S.stopped) return;
  S.usageError = null;
  if (j?._status === 404) S.usage = null;
  else if (j?._status === 200 && Array.isArray(j.tools)) S.usage = { tools: j.tools, sources: j.sources || [], unsure: j.unsure || [] };
  else S.usageError = t('ai.load_error');
  if (S.view === 'ai' && !S.modal && !S.usageBusy) render();
}
export async function usagePost(action, body, adapter) {
  const result = await api('/api/usage/' + action, { method: 'POST', body }).catch(() => null);
  const code = result?.code || result?.error;
  if (result?._status === 409 && !has('ai.error.' + code)) throw new Error(t('ai.conflict'));
  if (!result || result._status >= 300 || failed(code)) throw new Error(failure(adapter || result?.adapter || t('nav.ai'), code));
  return result;
}
async function syncUsage() {
  // Re-read the committed workspace, including its revision. Never replace unsaved edits.
  await loadUsage();
  if (!S.pending.length && !S.saving) await loadFromServer(true);
}
export async function usageAction(action, button) {
  if (S.usageBusy || S.stopped) return;
  if (S.mode !== 'rw') { S.usageError = t('shell.ro_bar'); render(); return; }
  const id = button.dataset.v;
  if (action === 'usage-connect') {
    const tool = S.usage.tools.find(x => x.adapter === id);
    if (tool) connect(button, tool);
    return;
  }
  S.usageBusy = true;
  button.disabled = true;
  try {
    if (!await flushEdits()) throw new Error(t('bk.pending'));
    const baseRev = S.baseRev;
    if (action === 'usage-refresh') {
      if (!S.usage) await loadUsage();
      if (S.usage) {
        const single = S.usage.sources.length === 1 ? S.usage.sources[0] : null;
        await usagePost('refresh', {}, single?.adapter);
      }
    } else if (action === 'usage-assign') {
      await usagePost('assign', { unsure: id, accountId: button.dataset.account, baseRev });
    } else {
      const s = S.usage.sources.find(x => x.id === id);
      if (action === 'usage-pause') await usagePost('pause', { source: id, on: !s.on, baseRev }, s.adapter);
      if (action === 'usage-unlink') await usagePost('unlink', { source: id, baseRev }, s.adapter);
    }
    await syncUsage();
  } catch (e) {
    await loadUsage();
    S.usageError = e.message;
  } finally {
    S.usageBusy = false;
    render();
    if (!S.modal) document.getElementById('ai-refresh')?.focus();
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
export function consent(tool) {
  const name = toolName(tool.adapter);
  const net = typeof tool.network === 'boolean' ? t(tool.network ? 'ai.online' : 'ai.local', { tool: name }) : tool.network;
  // Translate known disclosures only. Show any changed wording from the tool verbatim.
  const key = 'ai.writes.' + tool.adapter;
  const writes = tool.writes && tool.writes === en[key] ? t(key) : tool.writes;
  const homes = tool.candidates || [];
  return '<p>' + h(t('ai.explain', { tool: name })) + '</p><p><b>' + h(t('ai.network')) + '</b> ' + h(net) +
    '</p><p><b>' + h(t('ai.writes')) + '</b> ' + h(writes) + '</p><p>' + h(t('ai.interval')) + '</p>' +
    (homes.length > 1 ? '<label>' + h(t('ai.home')) + '<select name="home" required><option value="">' + h(t('ai.choose')) + '</option>' +
      homes.map(c => '<option value="' + h(c.id) + '">' + h(c.name) + '</option>').join('') + '</select></label>' : '');
}
export function previewBody(adapter, preview, change) {
  const display = preview.display || {};
  return '<p><b>' + h([display.email, display.plan].filter(Boolean).join(' · ') || toolName(adapter)) + '</b><br>' +
    h(t('ai.private')) + '</p><p>' + summary(preview.windows) + '</p><label>' + h(t('ai.which')) +
    '<select name="account" required>' + accountOptions(adapter, display) + '</select></label>' +
    '<label>' + h(t('ai.nickname')) + '<input name="nickname" autocomplete="off"></label>' +
    (change ? '<p>' + h(t('ai.change')) + '</p>' + ['before', 'after'].map(k =>
      '<b>' + h(t('ai.' + k)) + '</b><pre>' + h(change[k] ?? t('ai.no_line')) + '</pre>').join('') : '');
}

function connect(trigger, tool) {
  const dialog = openDialog(trigger, 'ai-dialog'), adapter = tool.adapter, claude = adapter === 'claude-code';
  let preview, installed = false;
  function step(n, body, action) {
    dialog.innerHTML = '<div class="drawer-h"><h2 id="local-title" tabindex="-1">' +
      h(t('ai.step', { tool: toolName(adapter), n })) + '</h2><button class="x" data-dismiss aria-label="' + h(t('shell.close')) +
      '">×</button></div><form class="form">' + body + '<p class="ai-error" role="alert"></p><div class="modal-f">' +
      (n === 3 ? '' : '<button type="button" class="btn" data-dismiss>' + h(t('ed.cancel')) + '</button>') +
      '<button class="btn pri">' + h(t(action)) + '</button></div></form>';
    const form = dialog.querySelector('form');
    if (n === 2) {
      const { account, nickname } = form.elements;
      account.onchange = () => {
        nickname.required = account.value === '+';
        nickname.parentElement.hidden = !nickname.required;
      };
      account.onchange();
    }
    form.onsubmit = async e => {
      e.preventDefault();
      if (dialog.busy) return;
      if (n === 3) { dialog.close(); return; }
      dialog.busy = S.usageBusy = true;
      const error = form.querySelector('[role=alert]');
      error.textContent = '';
      const fields = form.elements;
      for (const b of dialog.querySelectorAll('button,select,input')) b.disabled = true;
      try {
        if (n === 1) {
          const candidate = fields.home?.value ?? tool.candidates?.[0]?.id ?? null;
          preview = await usagePost('preview', { adapter, candidate }, adapter);
          if (!preview.previewId) throw new Error(failure(adapter, 'malformed'));
          const change = claude && await usagePost('statusline', { action: 'preview' }, adapter);
          if (claude && typeof change.after !== 'string') throw new Error(failure(adapter, 'malformed'));
          step(2, previewBody(adapter, preview, change), claude ? 'ai.install' : 'ai.connect');
        } else {
          if (!await flushEdits()) throw new Error(t('bk.pending'));
          let accountId = fields.account.value;
          if (accountId === '+') {
            const handle = fields.nickname.value.trim();
            if (!handle) throw new Error(t('ai.bad_name'));
            accountId = addAccount(adapter, handle);
            fields.account.add(new Option(handle, accountId, true, true));
            fields.account.onchange();
            if (!await flushEdits()) throw new Error(t('bk.pending'));
          }
          if (claude && !installed) {
            await usagePost('statusline', { action: 'install', confirm: true }, adapter);
            installed = true;
          }
          const result = await usagePost('link', { previewId: preview.previewId, accountId, baseRev: S.baseRev }, adapter);
          const reading = summary(result.windows || preview.windows);
          preview = null;
          step(3, '<p>' + h(t('ai.connected')) + '</p><p>' + (reading || h(t('ai.wait'))) + '</p>', 'ai.done');
          await syncUsage().catch(() => { S.usageError = t('ai.load_error'); });
          render();
        }
      } catch (e) {
        if (S.modal?.kind === 'conflict') dialog.close();
        else error.textContent = (installed ? t('ai.installed') + ' ' : '') + e.message;
      } finally {
        dialog.busy = S.usageBusy = false;
        for (const b of dialog.querySelectorAll('button,select,input')) b.disabled = false;
      }
    };
    if (dialog.open) dialog.querySelector('h2').focus();
  }
  step(1, consent(tool), 'ai.preview');
  dialog.showModal();
  dialog.querySelector('h2').focus();
}
