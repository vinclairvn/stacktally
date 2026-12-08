import { arrange } from '../arrange.js';
import { flabel } from '../drawer.js';
import { extBtn, h, okLine, pageHead, sectionHead } from '../lib/dom.js';
import { groupBy, now } from '../lib/format.js';
import { t as tr, tn } from '../lib/i18n.js';
import { logoOf, provTile } from '../lib/logos.js';
import { get, label } from '../lib/records.js';
import { L, S } from '../state.js';

// ---------- verification (opened from Today) ----------
function reasonText(c, r) {
  if (r.kind === 'field') return flabel(c, r.field) + ': ' + tr(r.status === 'inferred' ? 'chip.guessed' : 'chip.not_seen');
  if (r.kind === 'record') return tr(r.status === 'inferred' ? 'verify.r_guess' : 'verify.r_unseen');
  if (r.kind === 'recon') return tr('verify.r_recon', { s: L.recon[r.status] || r.status });
  if (r.kind === 'stale') return tn('verify.r_stale', r.days);
  return r.kind;
}
function howToCheck(c, rec, reasons) {
  var src = ((rec._meta && rec._meta.sources) || []).map(function (e) { return get('evidence', e); }).filter(Boolean);
  var fromLink = false, fromChat = src.some(function (e) { return e.type === 'chat'; });
  if (reasons.some(function (r) { return r.kind === 'stale'; })) return tr('verify.h_stale');
  if (c === 'subscriptions' && fromLink && rec._meta.status !== 'verified') return tr('verify.h_link');
  if (reasons.every(function (r) { return r.status === 'inferred'; })) return tr('verify.h_guess');
  if (fromChat) return tr('verify.h_chat');
  return tr('verify.h_default');
}
export function vVerify() {
  var q = core.verificationQueue(S.db, now());
  var html = pageHead(tr('verify.title'), h(tr('verify.sub')), '<a class="btn" href="#/today">← ' + tr('nav.today') + '</a>');
  if (!q.length) return html + arrange('verify', [{ id: 'none', w: 3, html: '<div class="s3">' + okLine(tr('verify.none')) + '</div>' }]);
  var groups = groupBy(q, function (x) { var p = x.c === 'domains' ? x.rec.registrarId : x.rec.providerId; return p || (x.c + ':' + x.rec.id); });
  return html + arrange('verify', groups.map(function (g) {
    var prov = get('providers', g[0]), title = prov ? prov.name : label(g[1][0].c, g[1][0].rec), refs = g[1].map(function (x) { return x.c + ':' + x.rec.id; }).join(',');
    var allDom = g[1].every(function (x) { return x.c === 'domains'; }), onlyAuto = allDom && g[1].every(function (x) { return x.reasons.every(function (r) { return r.field === 'autoRenew'; }); });
    var todo = onlyAuto ? tn('verify.t_auto', g[1].length, { title: title }) : allDom ? tr('verify.t_list', { title: title }) : howToCheck(g[1][0].c, g[1][0].rec, g[1][0].reasons);
    return { id: 'g:' + g[0], w: 3, html: '<div class="s3">' + sectionHead(prov ? provTile(prov.id) : logoOf(g[1][0].c, g[1][0].rec), title, g[1].length, 'amber', (prov ? extBtn(prov.billingUrl, tr('todo.open_site', { name: title })) : '') + (g[1].length > 1 ? '<button class="btn sm" data-act="verify-all" data-refs="' + h(refs) + '" title="' + h(tr('verify.all_title')) + '">' + tr('verify.all') + '</button>' : '')) +
      '<p class="how">' + h(todo) + '</p><div class="tbl-wrap"><table class="t"><tbody>' + g[1].map(function (x) {
      return '<tr data-open="' + x.c + ':' + h(x.rec.id) + '"><td style="width:38%"><span class="nm">' + h(label(x.c, x.rec)) + '</span></td><td>' + x.reasons.map(function (r) { return '<span class="chip ' + (r.status === 'inferred' ? 'teal' : 'amber') + '" style="margin:2px">' + h(reasonText(x.c, r)) + '</span>'; }).join('') + '</td><td class="r"><button class="btn sm" data-act="verify" data-ref="' + x.c + ':' + h(x.rec.id) + '">' + tr('tb.verify') + '</button></td></tr>';
    }).join('') + '</tbody></table></div></div>' };
  }));
}
