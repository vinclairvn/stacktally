import { blk, g3, h, ic, lrow, pageHead, sectionHead } from '../lib/dom.js';
import { fmtVND } from '../lib/format.js';
import { logoOf } from '../lib/logos.js';
import { L, S } from '../state.js';

// ---------- projects ----------
export function vProjects() {
  var pc = core.projectCosts(S.db), nNoProj = S.db.websites.filter(function (w) { return !w.projectId; }).length;
  var html = pageHead('Dự án', 'Chi phí của gói dùng chung được chia đều cho các dự án gắn với gói đó. Domain tính theo giá gia hạn.', (nNoProj ? '<button class="btn" data-act="proj-from-web">' + ic('projects') + 'Tạo dự án từ ' + nNoProj + ' website</button>' : '') + '<button class="btn pri" data-act="new" data-c="projects">' + ic('plus') + 'Thêm dự án</button>');
  if (!S.db.projects.length) return html + g3(blk(3, sectionHead('projects', 'Chưa có dự án', null, '') + '<p class="muted" style="font-weight:700;margin:0">Bấm “Tạo dự án từ website” để mỗi website thành một dự án, hoặc thêm tay (vd một kênh Pinterest), rồi gắn tài khoản, gói, domain vào.</p>'));
  html += g3('<div class="s3">' + sectionHead('projects', 'Dự án', S.db.projects.length, '') + '</div>' + S.db.projects.map(function (p) {
    var c = pc[p.id] || { items: [], monthlyVND: 0 }, nAcc = S.db.accounts.filter(function (a) { return (a.projectIds || []).indexOf(p.id) >= 0; }).length, nWeb = S.db.websites.filter(function (w) { return w.projectId === p.id; }).length, nDom = S.db.domains.filter(function (d) { return d.projectId === p.id; }).length;
    return blk(1, '<div class="row" style="gap:8px"><h3 style="font-size:18px">' + h(p.name) + '</h3><span class="chip ' + (p.status === 'active' ? 'green' : p.status === 'building' ? 'teal' : '') + '">' + (L.proj[p.status] || p.status || '—') + '</span></div><div class="v num">' + fmtVND(c.monthlyVND || 0) + '<span class="muted" style="font-size:14px;font-weight:800"> /tháng</span></div><div class="muted" style="font-weight:700">' + (c.items.length + ' khoản · ' + nAcc + ' tài khoản · ' + nWeb + ' website · ' + nDom + ' domain') + '</div>', 'pc', ' data-open="projects:' + h(p.id) + '" style="cursor:pointer"');
  }).join(''));
  var hints = core.savingsHints(S.db).filter(function (x) { return x.kind === 'closed_projects'; });
  if (hints.length) html += g3(blk(3, sectionHead('trend', 'Có thể cắt', hints.length, 'amber', null, null, 'save') + hints.map(function (x) { return lrow(logoOf('subscriptions', x.sub), h(x.sub.name), h(x.why), fmtVND(x.monthlyVND) + '<small>mỗi tháng</small>', 'subscriptions:' + x.sub.id); }).join('')));
  return html;
}
