import { blk, g3, h, ic, sectionHead } from './dom.js';
import { tplPrice } from './format.js';
import { t } from './i18n.js';
import { ill } from './ill.js';
import { hasLogo, logoImg } from './logos.js';
import { TEMPLATES, templateGroups, topOf } from './templates.js';

// ---------- the pages with no record yet: what to add first on the left (2 columns), the picture on the right (1 column) ----------
// The services offered: the common ones of the groups given first, then others of those groups that have a logo. The groups take turns, so each one is there;
// 12 at most, and only full rows of three.
export function shelf(groups) {
  let gs = templateGroups(groups);
  if (!gs.length) gs = Object.keys(TEMPLATES);
  const lists = gs.map(g => topOf(g).concat(TEMPLATES[g].filter(x => !x.top && hasLogo(x.logo)))), picked = [];
  for (let i = 0; i < 12 && picked.length < 12; i++) for (const list of lists) if (picked.length < 12 && list[i]) picked.push(list[i]);
  const keep = new Set(picked.slice(0, picked.length - picked.length % 3));
  return lists.flat().filter(x => keep.has(x));
}
export function emptyPlans(groups) {
  // A group of the person's own has no services of its own: the common ones are offered, and the plan goes into that group.
  const own = groups.length === 1 && /^grp_/.test(groups[0]) ? ' data-g="' + h(groups[0]) + '"' : '';
  const tiles = shelf(groups).map(x => {
    const name = x.name || t(x.nameKey);
    return '<button type="button" class="es-tile" data-act="new-tpl" data-v="' + h(x.id) + '"' + own + '>' + logoImg(x.logo || name) + '<span class="tw"><b>' + h(name) + '</b><small>' + h(tplPrice(x)) + '</small></span>' + ic('plus') + '</button>';
  }).join('');
  return g3(blk(2, sectionHead('subs', t('emp.plans_h')) + '<p class="es-sub">' + h(t('emp.plans_d')) + '</p><div class="es-shelf">' + tiles + '</div>', 'hero es') +
    blk(1, ill('empty') + '<div class="es-side"><b>' + h(t('emp.many_h')) + '</b><p>' + h(t('emp.many_d')) + '</p><button type="button" class="btn" data-act="csv-open">' + ic('doc') + h(t('led.import')) + '</button></div>', 'flat es-pic'), 'stretch');
}
// draft: what was typed so far, kept in S.domDraft so that a reload of the data behind the page does not empty the boxes
export function emptyDomains(draft = {}) {
  return g3(blk(2, sectionHead('globe', t('emp.dom_h'), null, '', null, null, 'domain') + '<p class="es-sub">' + h(t('emp.dom_d')) + '</p><form id="domfirst" class="es-form"><label>' + h(t('emp.dom_name')) +
    '<input name="name" type="text" maxlength="253" placeholder="example.com" value="' + h(draft.name || '') + '" autocomplete="off" autocapitalize="none" spellcheck="false"></label><label>' + h(t('f.expiresAt')) + '<input name="expiresAt" type="date" value="' + h(draft.expiresAt || '') + '"></label>' +
    '<div class="es-go"><button class="btn pri">' + ic('plus') + h(t('dom.add_domain')) + '</button><small>' + h(t('emp.dom_next')) + '</small></div></form>', 'hero es') +
    blk(1, ill('empty-domains'), 'flat es-pic'), 'stretch es-dom');
}
