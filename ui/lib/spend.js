import { blk, h, sectionHead } from './dom.js';
import { fmtMoney, now } from './format.js';
import { t, tn } from './i18n.js';
import { S } from '../state.js';

// "How much did I pay for AI this month?": added up by the core from recorded payments, one number per currency. No AI takes part.
export function spendBlock() {
  const { from, to } = core.currentMonth(now()), s = core.aiSpend(S.db, from, to);
  const totals = s.totals.map(x => '<div><b class="num">' + h(fmtMoney({ amount: x.net, currency: x.currency })) + '</b><small>' + h(tn('spend.count', x.count)) +
    (x.refunded ? ' · ' + h(t('spend.refunded', { amount: fmtMoney({ amount: x.refunded, currency: x.currency }) })) : '') + '</small></div>').join('');
  const gaps = [s.invoiceOnly && tn('spend.invoice', s.invoiceOnly), s.review && tn('spend.review', s.review)].filter(Boolean);
  return blk(3, sectionHead('wallet', t('spend.title'), null, '', '<a class="linkbtn" href="#/ledger">' + h(t('spend.look')) + '</a>') +
    (totals ? '<div class="spend-n">' + totals + '</div><p>' + h([t('spend.local'), ...gaps].join(' ')) + '</p>' : '<p>' + h(t('spend.none')) + '</p>'), 'spend');
}
