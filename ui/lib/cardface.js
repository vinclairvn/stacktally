import { h } from './dom.js';
import { t } from './i18n.js';
import { networkLogo } from './logos.js';

// One payment card, drawn like the card in your hand. The dots are printed, not boxes: the only place to type a number holds the last 4 digits.
// Used to add a card in the setup, to add or edit one later (attr gives each input its own attributes), and to show one (no attr).
export function cardFace(card, attr) {
  const dots = '<span class="pc-dots" aria-hidden="true">••••</span>'.repeat(3);
  const field = (cls, key, label, value, rest) => '<label class="' + cls + '"><span>' + h(t(label)) + '</span><input ' + attr(key) + ' value="' + h(value) + '" autocomplete="off" ' + rest + '></label>';
  const name = attr ? field('pc-name', 'label', 'card.name', card.label, 'maxlength="60" placeholder="' + h(t('card.name_ph')) + '"') : '<b class="pc-name">' + h(card.label) + '</b>';
  const last4 = attr ? field('pc-l4', 'last4', 'card.last4', card.last4, 'data-last4 inputmode="numeric" placeholder="0000" aria-describedby="pc-only"') : '<b class="pc-l4 num">' + h(card.last4 || '????') + '</b>';
  const mm = card.expMonth ? String(card.expMonth).padStart(2, '0') : '';
  const exp = !attr ? (mm && card.expYear ? '<span class="pc-exp"><span>' + h(t('card.exp')) + '</span><b class="num">' + mm + '/' + h(card.expYear) + '</b></span>' : '<span></span>') :
    'exp' in card ? field('pc-exp', 'exp', 'card.exp', card.exp, 'placeholder="MM/YY"') :
    '<span class="pc-exp"><label><span>' + h(t('card.exp')) + '</span><input ' + attr('expMonth') + ' value="' + mm + '" inputmode="numeric" maxlength="2" autocomplete="off" placeholder="MM"></label>' +
      '<i aria-hidden="true">/</i><label><span class="vh">' + h(t('card.exp_year')) + '</span><input class="y" ' + attr('expYear') + ' value="' + h(card.expYear) + '" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="YYYY"></label></span>';
  return '<div class="pcard' + (attr ? '' : ' view') + '">' + name + '<div class="pc-num">' + dots + last4 + '</div>' +
    (attr ? '<p class="pc-only" id="pc-only" role="status">' + h(t('card.only4')) + '</p>' : '') +
    '<div class="pc-foot">' + exp + '<span class="pc-net" data-net>' + networkLogo(card.network) + '</span></div></div>';
}
// More than 4 digits typed or pasted: only the last 4 stay in the box, and the line under it says so.
export function keepLast4(input) {
  const digits = input.value.replace(/\D/g, ''), kept = digits.slice(-4);
  if (input.value !== kept) input.value = kept;
  const line = input.closest('.pcard')?.querySelector('.pc-only');
  if (line && digits.length > 4) { line.textContent = t('card.cut', { last4: kept }); line.classList.add('cut'); }
  return kept;
}
