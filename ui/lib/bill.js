import { decodeBuffer, detectDelimiter, fold, isDateCell, isNumCell } from './csvmap.js';

// Only raster signatures can produce an image URL. Never parse markup into a DOM.
export function identifyInput(buffer) {
  const bytes = new Uint8Array(buffer);
  const head = String.fromCharCode(...bytes.slice(0, 16));
  if (head.startsWith('%PDF-')) return { kind: 'pdf' };
  const mime = head.startsWith('\x89PNG\r\n\x1a\n') ? 'image/png' :
    head.startsWith('\xff\xd8\xff') ? 'image/jpeg' : /^GIF8[79]a/.test(head) ? 'image/gif' :
    /^RIFF[\s\S]{4}WEBP/.test(head) ? 'image/webp' : '';
  if (mime) return { kind: 'image', mime };
  const text = decodeBuffer(bytes);
  if (!text.trim() || /[\x00-\x08\x0b\x0e-\x1f\ufffd]/.test(text)) return null;
  if (/^\s*[\[{]/.test(text)) {
    try {
      const data = JSON.parse(text);
      if (core.detectImportFormat(data) === 'stacktally') return { kind: 'json', data };
      if (!schemaRows(data).length) return null;
    } catch { return null; }
  }
  const mail = /^(?:MIME-Version|From|Content-Type|Subject):/im.test(text);
  if (mail) return { kind: 'email', text: mailBody(text) };
  if (!/^\s*</.test(text)) {
    const sample = text.slice(0, 65536);
    const rows = core.parseCSV(sample, detectDelimiter(sample));
    if (rows[0]?.length > 1 && (rows.slice(1).some(r => r.length === rows[0].length) ||
        (rows[0].some(isDateCell) && rows[0].some(isNumCell)))) return { kind: 'csv', text };
  }
  return { kind: 'text', text };
}

// Read text parts only, without creating document nodes or opening attachments.
function mailBody(text) {
  const parts = [];
  for (const part of text.split(/^--[^\r\n]+(?:\r?\n|$)/m)) {
    const split = part.search(/\r?\n\r?\n/);
    if (split < 0) continue;
    const headers = part.slice(0, split);
    if (/^Content-Disposition:\s*attachment/im.test(headers) ||
        /^Content-Type:\s*(?!\s|text\/(?:html|plain)|application\/ld\+json)/im.test(headers)) continue;
    let body = part.slice(split).trim();
    try {
      if (/^Content-Transfer-Encoding:\s*base64/im.test(headers)) {
        body = decodeBuffer(Uint8Array.from(atob(body), c => c.charCodeAt(0)));
      } else if (/^Content-Transfer-Encoding:\s*quoted-printable/im.test(headers)) {
        body = decodeURIComponent(body.replace(/=\r?\n/g, '').replace(/%/g, '%25').replace(/=([\da-f]{2})/gi, '%$1'));
      }
      parts.push(body);
    } catch { /* Leave unreadable parts for manual entry. */ }
  }
  return parts.join('\n') || text;
}

function schemaRows(data) {
  const rows = [].concat(data?.['@graph'] || data);
  return rows.filter(r => ['Invoice', 'Order'].includes(r?.['@type']) &&
    /^https?:\/\/schema\.org\/?$/i.test(r['@context'] || data?.['@context']));
}

// Collect explicit fields only. Multiple different statements of a value leave that control empty.
export function billValues(text, db) {
  const found = new Map();
  function record(key, value) {
    if (value == null || value === '') return;
    if (!found.has(key)) found.set(key, new Set());
    found.get(key).add(value);
  }
  function amount(v) {
    if ((typeof v === 'number' || typeof v === 'string') && /^\d+(?:\.\d{1,2})?$/.test(String(v)) && Number.isSafeInteger(Math.trunc(Number(v)))) record('amount', Number(v));
  }
  function currency(v) { if (typeof v === 'string' && /^[A-Z]{3}$/.test(v)) record('currency', v); }
  function date(v) { if (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && core.parseT(v) != null) record('txnAt', v); }
  // Only what the bill states: anything else is left for the reader to answer.
  function status(v) {
    const key = fold(String(v).split('/').pop()).trim();
    if (/^(paid|payment ?complete|payment ?automatically ?applied|da tra|da thanh toan)$/.test(key)) record('status', 'paid');
    else if (/^(due|open|unpaid|overdue|past due|payment ?due|payment ?past ?due|payment ?declined|chua tra|chua thanh toan)$/.test(key)) record('status', 'due');
  }
  function number(v) { if (/^(?=.*\d)[\w./#-]{1,40}$/.test(v) && !/^\d{12,}$/.test(v)) record('invoiceNo', String(v)); }
  function ref(key, list, name, field) {
    const hits = list.filter(r => r[field] && r[field] === name);
    if (hits.length === 1) record(key, hits[0].id);
  }
  function structured(raw) {
    let data;
    try { data = JSON.parse(raw); } catch { return; }
    for (const row of schemaRows(data)) {
      const due = row.totalPaymentDue;
      amount(due?.value ?? due?.price ?? due);
      amount(row.price);
      currency(due?.currency ?? due?.priceCurrency);
      currency(row.priceCurrency);
      if (row.paymentStatus) status(row.paymentStatus);
      if (row.confirmationNumber) number(row.confirmationNumber);
      date(row.orderDate);
      date(row.paymentDate);
      date(row.invoiceDate);
      for (const seller of [row.seller, row.provider]) {
        const name = typeof seller === 'string' ? seller : seller?.name;
        if (typeof name === 'string') record('merchant', name);
      }
    }
  }
  if (/^\s*[\[{]/.test(text)) structured(text);
  const scripts = text.split(/<script\b/i);
  for (let i = 1; i < scripts.length; i++) {
    const match = scripts[i].match(/^([^>]*)>([\s\S]*?)<\/script\s*>/i);
    if (match && /\btype\s*=\s*["']application\/ld\+json["']/i.test(match[1])) structured(match[2]);
  }
  if (!/<[a-z!]/i.test(text) && !/^\s*[\[{]/.test(text)) {
    for (const line of text.split(/\r?\n/)) {
      const item = line.trim().match(/^([^:]{1,32}):\s*(.+)$/);
      if (!item) continue;
      const key = fold(item[1]), v = item[2].trim();
      if (/^(date|payment date|transaction date|invoice date|ngay|ngay thanh toan|ngay giao dich)$/.test(key)) date(v);
      if (/^(amount|amount paid|total|total due|amount due|so tien|tong tien|tong cong)$/.test(key)) {
        const m = v.match(/^(?:([A-Z]{3})\s*)?(\d+(?:\.\d{1,2})?)(?:\s*([A-Z]{3}))?$/);
        if (m) { amount(m[2]); currency(m[1]); currency(m[3]); }
      }
      if (/^(status|payment status|trang thai)$/.test(key)) status(v);
      if (/^(invoice number|invoice no|invoice|so hoa don)$/.test(key)) number(v);
      if (key === 'currency' || key === 'loai tien') currency(v);
      if (key === 'merchant' || key === 'seller' || key === 'nguoi ban') record('merchant', v);
      if (key === 'plan' || key === 'goi') ref('subscriptionId', db.subscriptions, v, 'name');
      if (key === 'card' || key === 'the') ref('paymentMethodId', db.paymentMethods, v, 'label');
    }
  }
  return Object.fromEntries([...found].filter(([, values]) => values.size === 1).map(([key, values]) => [key, [...values][0]]));
}
