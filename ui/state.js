import { now } from './lib/format.js';

export var $app = document.getElementById('app');
export var S = {
  db: null, base: null, baseRev: null, pending: [], mode: 'none', dir: null, fileMod: null, saving: false, err: null, changedOnDisk: false,
  view: 'today', subsGroup: '', unfolded: {}, trk: null, sel: {}, drawer: null, modal: null, q: '', qSel: 0, upDays: 14, acctBy: 'account', filt: {}, pmSel: null, tbls: {}, picked: {}, todoAll: {}, lfAll: {}, upAll: false, hintsAll: false, lf: null, cal: null
};
// Storage keys were "acc:*" before 0.1.0 was published; read an old key once, then keep the new one.
export function lsGet(k) { var v = localStorage.getItem(k); if (v === null && k.indexOf('stacktally:') === 0) { var old = 'acc:' + k.slice(11), o = localStorage.getItem(old); if (o !== null) { localStorage.setItem(k, o); localStorage.removeItem(old); return o; } } return v; }
export var LS = { theme: 'stacktally:theme', view: 'stacktally:view', notified: 'stacktally:notified' };
export { COLL_NAME, L } from './lib/i18n.js'; // label groups and record names live in ui/i18n; the core keeps codes only
// Ledger filter state, kept in localStorage.
export function lfState() { if (!S.lf) { try { S.lf = JSON.parse(lsGet('stacktally:lf') || 'null'); } catch (e) { S.lf = null; } } if (!S.lf) S.lf = { m: core.isoVN(now()).slice(0, 7), pm: '', cat: '', prov: '', scope: '', proj: '', unm: false }; return S.lf; }
