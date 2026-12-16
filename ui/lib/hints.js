import { h, lrow } from './dom.js';
import { fmtMoney, fmtShort } from './format.js';
import { t as tr } from './i18n.js';
import { logoOf } from './logos.js';
import { hintText } from './records.js';

// One saving: a price that went up shows the old price and the new one; any other hint says its reason in the grey line.
export function hintRow(x) {
  var c = x.sub ? 'subscriptions' : 'domains', r = x.sub || x.domain, up = x.kind === 'price_up' && x.params;
  return lrow(logoOf(c, r), h(r.name), up ? h(fmtMoney(up.last)) + ' \u2192 <span class="now">' + h(fmtMoney(up.next)) + '</span>' : h(hintText(x)), !up && x.monthly ? '\u2248 ' + fmtShort(x.monthly) + '<small>' + tr('today.per_month') + '</small>' : '', c + ':' + r.id);
}
