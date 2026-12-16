import { arrange } from '../arrange.js';
import { blk, h, ic, lrow, pageHead, sectionHead } from '../lib/dom.js';
import { fmtRep } from '../lib/format.js';
import { t as tr, tn } from '../lib/i18n.js';
import { logoOf } from '../lib/logos.js';
import { hintText, planTitle } from '../lib/records.js';
import { L, S } from '../state.js';

// ---------- projects ----------
export function vProjects() {
  var pc = core.projectCosts(S.db), nNoProj = S.db.websites.filter(function (w) { return !w.projectId; }).length;
  var html = pageHead(tr('nav.projects'), tr('proj.lede'), (nNoProj ? '<button class="btn" data-act="proj-from-web">' + ic('projects') + tn('proj.from_web', nNoProj) + '</button>' : '') + '<button class="btn pri" data-act="new" data-c="projects">' + ic('plus') + tr('proj.add') + '</button>');
  if (!S.db.projects.length) return html + arrange('projects', [{ id: 'none', w: 3, html: blk(3, sectionHead('projects', tr('proj.none'), null, '') + '<p class="muted" style="font-weight:700;margin:0">' + tr('proj.none_text') + '</p>') }]);
  var B = [{ id: 'head', w: 3, html: '<div class="s3">' + sectionHead('projects', tr('nav.projects'), S.db.projects.length, '') + '</div>' }].concat(S.db.projects.map(function (p) {
    var c = pc[p.id] || { items: [], monthlyVND: 0 }, nAcc = S.db.accounts.filter(function (a) { return (a.projectIds || []).indexOf(p.id) >= 0; }).length, nWeb = S.db.websites.filter(function (w) { return w.projectId === p.id; }).length, nDom = S.db.domains.filter(function (d) { return d.projectId === p.id; }).length;
    return { id: 'p:' + p.id, w: 1, stretch: true, html: blk(1, '<div class="row" style="gap:8px"><h3 style="font-size:18px">' + h(p.name) + '</h3><span class="chip ' + (p.status === 'active' ? 'green' : p.status === 'building' ? 'teal' : '') + '">' + h(L.proj[p.status] || p.status || '—') + '</span></div><div class="v num">' + fmtRep(c.monthly || 0) + '<span class="muted" style="font-size:14px;font-weight:800"> ' + tr('proj.per_month') + '</span></div><div class="muted" style="font-weight:700">' + tr('proj.counts', { items: c.items.length, acc: nAcc, web: nWeb, dom: nDom }) + '</div>', 'pc', ' data-open="projects:' + h(p.id) + '" style="cursor:pointer"') };
  }));
  var hints = core.savingsHints(S.db).filter(function (x) { return x.kind === 'closed_projects'; });
  if (hints.length) B.push({ id: 'can_cut', w: 3, html: blk(3, sectionHead('trend', tr('proj.can_cut'), hints.length, 'amber', null, null, 'save') + hints.map(function (x) { return lrow(logoOf('subscriptions', x.sub), h(planTitle(x.sub)), h(hintText(x)), fmtRep(x.monthly) + '<small>' + tr('today.per_month') + '</small>', 'subscriptions:' + x.sub.id); }).join('')) });
  return html + arrange('projects', B);
}
