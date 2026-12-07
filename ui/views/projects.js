import { blk, g3, h, ic, lrow, pageHead, sectionHead } from '../lib/dom.js';
import { fmtVND } from '../lib/format.js';
import { t as tr, tn } from '../lib/i18n.js';
import { logoOf } from '../lib/logos.js';
import { hintText } from '../lib/records.js';
import { L, S } from '../state.js';

// ---------- projects ----------
export function vProjects() {
  var pc = core.projectCosts(S.db), nNoProj = S.db.websites.filter(function (w) { return !w.projectId; }).length;
  var html = pageHead(tr('nav.projects'), tr('proj.lede'), (nNoProj ? '<button class="btn" data-act="proj-from-web">' + ic('projects') + tn('proj.from_web', nNoProj) + '</button>' : '') + '<button class="btn pri" data-act="new" data-c="projects">' + ic('plus') + tr('proj.add') + '</button>');
  if (!S.db.projects.length) return html + g3(blk(3, sectionHead('projects', tr('proj.none'), null, '') + '<p class="muted" style="font-weight:700;margin:0">' + tr('proj.none_text') + '</p>'));
  html += g3('<div class="s3">' + sectionHead('projects', tr('nav.projects'), S.db.projects.length, '') + '</div>' + S.db.projects.map(function (p) {
    var c = pc[p.id] || { items: [], monthlyVND: 0 }, nAcc = S.db.accounts.filter(function (a) { return (a.projectIds || []).indexOf(p.id) >= 0; }).length, nWeb = S.db.websites.filter(function (w) { return w.projectId === p.id; }).length, nDom = S.db.domains.filter(function (d) { return d.projectId === p.id; }).length;
    return blk(1, '<div class="row" style="gap:8px"><h3 style="font-size:18px">' + h(p.name) + '</h3><span class="chip ' + (p.status === 'active' ? 'green' : p.status === 'building' ? 'teal' : '') + '">' + (L.proj[p.status] || p.status || '—') + '</span></div><div class="v num">' + fmtVND(c.monthlyVND || 0) + '<span class="muted" style="font-size:14px;font-weight:800"> ' + tr('proj.per_month') + '</span></div><div class="muted" style="font-weight:700">' + tr('proj.counts', { items: c.items.length, acc: nAcc, web: nWeb, dom: nDom }) + '</div>', 'pc', ' data-open="projects:' + h(p.id) + '" style="cursor:pointer"');
  }).join(''));
  var hints = core.savingsHints(S.db).filter(function (x) { return x.kind === 'closed_projects'; });
  if (hints.length) html += g3(blk(3, sectionHead('trend', tr('proj.can_cut'), hints.length, 'amber', null, null, 'save') + hints.map(function (x) { return lrow(logoOf('subscriptions', x.sub), h(x.sub.name), h(hintText(x)), fmtVND(x.monthlyVND) + '<small>' + tr('today.per_month') + '</small>', 'subscriptions:' + x.sub.id); }).join('')));
  return html;
}
