import { arrangeDrawer } from './arrange.js';
import { chatFab } from './chat.js';
import { csvModal, openCsv } from './csvimport.js';
import { drawer } from './drawer.js';
import { editor } from './editor.js';
import { updateMeta } from './lib/pagemeta.js';
import { afterWizard, currentFid, ensureWizard, wizard } from './wizard.js';
import { shell, stoppedPage, tabState, welcome } from './shell.js';
import { $app, LS, S, lfState } from './state.js';
import { vAccounts } from './views/accounts.js';
import { vAI } from './views/ai.js';
import { vDomains } from './views/domains.js';
import { vLedger } from './views/ledger.js';
import { vProjects } from './views/projects.js';
import { importPreviewHtml, vSettings } from './views/settings.js';
import { plansGroup, vSubs } from './views/subs.js';
import { groupName } from './lib/tracking.js';
import { vToday } from './views/today.js';
import { vVerify } from './views/verify.js';

// ---------- render ----------
export var VIEWS = { today: vToday, ai: vAI, accounts: vAccounts, subs: vSubs, domains: vDomains, ledger: vLedger, projects: vProjects, verify: vVerify, settings: vSettings };
export var ALIAS = { cards: 'ledger', txns: 'ledger' };
export function render() {
  if (S.stopped) { $app.innerHTML = stoppedPage(); return; }
  var active = document.activeElement, keepId = active && active.id && active.tagName === 'INPUT' && active.type !== 'checkbox' ? active.id : null, caret = keepId ? active.selectionStart : 0;
  var fid = currentFid(), scrollY = window.scrollY, dscroll = document.querySelector('.drawer-b') ? document.querySelector('.drawer-b').scrollTop : 0;
  if (!S.db) { $app.innerHTML = '<div class="content">' + welcome() + '</div>'; document.title = 'stacktally'; return; }
  var cs = document.querySelector('.chart-scroll'), csLeft = cs ? cs.scrollLeft : null;
  ensureWizard(); S._todo = null; S.tbls = {};
  $app.innerHTML = shell((VIEWS[S.view] || vToday)()) + drawer() + arrangeDrawer() + editor() + csvModal() + (S.view === 'settings' ? '' : importPreviewHtml()) + wizard() + chatFab();
  if (keepId) { var q = document.getElementById(keepId); if (q) { q.focus(); try { q.setSelectionRange(caret, caret); } catch (e) {} } }
  var tab = tabState(); updateMeta(S.view, tab.n, tab.red, S.db && S.view === 'subs' ? groupName(plansGroup()) : '');
  // a scrollable chart opens at its right end (the current month and the forecast); a re-render keeps where the reader scrolled it
  document.querySelectorAll('[data-scroll-end]').forEach(function (e) { e.scrollLeft = csLeft != null ? csLeft : e.scrollWidth; });
  window.scrollTo(0, scrollY); var db = document.querySelector('.drawer-b'); if (db) db.scrollTop = dscroll;
  afterWizard(fid);
}
// Each plan has one page. An old address of the page that listed every plan, or of a group with a page of its own, leads where that is now.
export function pageOf(v, part) { v = ALIAS[v] || v; return v !== 'subs' ? v : !part || part === 'all' ? 'ledger' : part === 'ai' || part === 'domains' ? part : 'subs'; }
// #/<page> or #/<page>/<part>: for 'subs' the part is the group it lists; for Settings 'track' scrolls to "What you track"
export function route() {
  var m = location.hash.match(/^#\/(\w+)(?:\/([\w-]+))?/) || [], v = m[1], part = m[2];
  if (v === 'txns') { lfState().unm = true; } if (v === 'cards') { lfState(); } v = pageOf(v, part); S.view = VIEWS[v] ? v : 'today'; localStorage.setItem(LS.view, S.view); S.drawer = null; S.arrange = null;
  if (S.view === 'subs') S.subsGroup = part;
  if (S.view !== 'settings') { S.trk = null; S.fxForm = null; }
  render(); window.scrollTo(0, 0);
  if (S.view === 'settings' && part === 'track') { var el = document.getElementById('trk'); if (el) el.scrollIntoView(); }
  if (S.view === 'ledger' && part === 'import') openCsv();
}
