// Business logic. Pure rules and arithmetic: no AI anywhere.
const crypto = require('crypto');

// MSMED Act 2006, Sec 15-16: buyer must pay within the agreed date, max 45 days.
// Late payment attracts compound interest with monthly rests at 3x the RBI bank rate.
const BANK_RATE = parseFloat(process.env.BANK_RATE || '5.75'); // % p.a. - set to current RBI bank rate
const LEGAL_DAYS = 45;
const DAY = 86400000;

const SELLER_NAME = () => process.env.SELLER_NAME || 'Shree Ganesh Textiles';
const SELLER_UPI = () => process.env.SELLER_UPI || '';

function today() {
  return new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10); // IST
}
function addDays(s, n) {
  const d = new Date(s + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function diffDays(a, b) {
  return Math.round((new Date(a + 'T00:00:00Z') - new Date(b + 'T00:00:00Z')) / DAY);
}
function isDate(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(new Date(s + 'T00:00:00Z'));
}
function parseAmount(v) {
  if (typeof v === 'number') return v;
  const n = parseFloat(String(v || '').replace(/[^0-9.]/g, ''));
  return isNaN(n) ? null : n;
}
function inr(n) {
  return '₹' + Math.round(n || 0).toLocaleString('en-IN');
}
function phone(p) {
  let d = String(p || '').replace(/\D/g, '');
  if (d.length === 10) d = '91' + d;
  return d;
}
function newId() {
  return crypto.randomBytes(5).toString('hex');
}
function event(c, type, text) {
  c.events = c.events || [];
  c.events.unshift({ at: new Date().toISOString(), type, text });
  c.events = c.events.slice(0, 60);
}

const STAGES = ['Gentle', 'Firm', 'Final'];
function normReminders(list) {
  if (!Array.isArray(list)) return null;
  return list.slice(0, 3).map((r, i) => ({
    stage: (r && r.stage) || STAGES[i] || 'Reminder ' + (i + 1),
    text: String(typeof r === 'string' ? r : (r && r.text) || '').slice(0, 2000),
    sentAt: (r && r.sentAt) || null,
  }));
}

function defaultReminders() {
  return normReminders([
    'Hi {buyer}, hope you are well. A gentle reminder that invoice {invoice} for {amount} was due on {due_date}. You can view and pay here: {link}',
    'Hi {buyer}, invoice {invoice} for {amount} is now {days_overdue} days overdue. Please share a payment date using this link: {link}',
    'Dear {buyer}, invoice {invoice} ({amount}) remains unpaid {days_overdue} days past due. Under the MSMED Act, interest of {interest} has accrued so far. Please clear {total} or respond here: {link}',
  ]);
}

// Apply snake_case input (from MCP or the dashboard) onto a case. Returns list of errors.
function applyInput(c, input, isNew) {
  const errs = [];
  const has = (k) => input[k] !== undefined && input[k] !== null;
  if (has('buyer_name')) c.buyerName = String(input.buyer_name).trim().slice(0, 120);
  if (has('buyer_phone')) c.buyerPhone = phone(input.buyer_phone);
  if (has('buyer_email')) c.buyerEmail = String(input.buyer_email).trim().slice(0, 120);
  if (has('invoice_number')) c.invoiceNo = String(input.invoice_number).trim().slice(0, 60);
  if (has('amount')) {
    const a = parseAmount(input.amount);
    if (!a || a <= 0) errs.push('amount must be a positive number'); else c.amount = Math.round(a);
  }
  if (has('invoice_date')) {
    if (!isDate(input.invoice_date)) errs.push('invoice_date must be YYYY-MM-DD'); else c.invoiceDate = input.invoice_date;
  }
  if (has('due_date')) {
    if (input.due_date === '') c.dueDate = null;
    else if (!isDate(input.due_date)) errs.push('due_date must be YYYY-MM-DD'); else c.dueDate = input.due_date;
  }
  if (has('notes')) c.notes = String(input.notes).slice(0, 2000);
  if (has('reminders')) {
    const r = normReminders(input.reminders);
    if (r) c.reminders = r;
  }
  if (has('promise_date')) {
    if (input.promise_date === '') c.promiseDate = null;
    else if (!isDate(input.promise_date)) errs.push('promise_date must be YYYY-MM-DD');
    else { c.promiseDate = input.promise_date; event(c, 'promise', 'Promise date set by owner: ' + input.promise_date); }
  }
  if (has('state')) {
    const s = String(input.state);
    if (!['open', 'paid', 'written_off'].includes(s)) errs.push('state must be open, paid or written_off');
    else if (s !== c.state) {
      c.state = s;
      c.paidOn = s === 'paid' ? today() : null;
      event(c, 'state', s === 'paid' ? 'Marked as paid' : s === 'written_off' ? 'Written off' : 'Re-opened');
    }
  }
  if (input.resolve_dispute && c.dispute && c.dispute.open) {
    c.dispute.open = false;
    event(c, 'dispute', 'Dispute marked resolved');
  }
  if (has('add_note') && String(input.add_note).trim()) event(c, 'note', String(input.add_note).slice(0, 500));
  if (has('log_event') && String(input.log_event).trim()) event(c, 'sent', String(input.log_event).slice(0, 200));
  if (has('mark_sent') && c.reminders && c.reminders[input.mark_sent]) {
    c.reminders[input.mark_sent].sentAt = new Date().toISOString();
    event(c, 'sent', c.reminders[input.mark_sent].stage + ' reminder sent on WhatsApp');
  }

  if (isNew) {
    if (!c.buyerName) errs.push('buyer_name is required');
    if (!c.amount) errs.push('amount is required');
    if (!c.invoiceDate) c.invoiceDate = today();
  }
  return errs;
}

function createCase(input, source) {
  const c = {
    id: newId(), state: 'open', createdAt: new Date().toISOString(), source: source || 'dashboard',
    buyerName: '', buyerPhone: '', buyerEmail: '', invoiceNo: '', amount: 0,
    invoiceDate: null, dueDate: null, notes: '', promiseDate: null, dispute: null,
    reminders: null, events: [],
  };
  const errs = applyInput(c, input, true);
  if (!c.reminders || !c.reminders.length) c.reminders = defaultReminders();
  event(c, 'created', source === 'claude' ? 'Case created from Claude' : 'Case created');
  return { c, errs };
}

function derive(c) {
  const t = c.state === 'paid' && c.paidOn ? c.paidOn : today();
  const legalDue = addDays(c.invoiceDate, LEGAL_DAYS);
  const due = c.dueDate || legalDue;
  const interestFrom = due < legalDue ? due : legalDue;
  const daysOverdue = Math.max(0, diffDays(today(), due));
  const interestDays = Math.max(0, diffDays(t, interestFrom));
  const r = (3 * BANK_RATE) / 100 / 12;
  const interest = interestDays > 0 ? Math.round(c.amount * (Math.pow(1 + r, interestDays / (365 / 12)) - 1)) : 0;

  let status;
  if (c.state === 'paid') status = 'paid';
  else if (c.state === 'written_off') status = 'written_off';
  else if (c.dispute && c.dispute.open) status = 'disputed';
  else if (c.promiseDate) status = c.promiseDate < today() ? 'broken' : 'promised';
  else status = daysOverdue > 0 ? 'overdue' : 'not_due';

  return { dueDate: due, legalDueDate: legalDue, daysOverdue, interest, total: c.amount + interest, status, bankRate: BANK_RATE };
}

function nice(s) {
  const m = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const [y, mo, d] = s.split('-');
  return +d + ' ' + m[+mo - 1] + ' ' + y;
}

function fill(text, c, d, link) {
  const map = {
    buyer: c.buyerName, seller: SELLER_NAME(), invoice: c.invoiceNo || '',
    amount: inr(c.amount), due_date: nice(d.dueDate), days_overdue: String(d.daysOverdue),
    interest: inr(d.interest), total: inr(d.total), link,
  };
  let out = String(text || '').replace(/\{(\w+)\}/g, (m, k) => (k in map ? map[k] : m));
  if (!/\{link\}/.test(text || '') && !out.includes(link)) out += '\n\nView & pay: ' + link;
  return out;
}

function enrich(c, base) {
  const d = derive(c);
  const link = base + '/pay.html?id=' + c.id;
  return {
    ...c, ...d, agreedDueDate: c.dueDate, buyerLink: link, caseLink: base + '/case.html?id=' + c.id,
    reminders: (c.reminders || []).map((r, i) => {
      const filled = fill(r.text, c, d, link);
      return { ...r, index: i, filled, whatsapp: 'https://wa.me/' + (c.buyerPhone || '') + '?text=' + encodeURIComponent(filled) };
    }),
  };
}

function publicView(c) {
  const d = derive(c);
  const upi = SELLER_UPI();
  return {
    id: c.id, buyerName: c.buyerName, invoiceNo: c.invoiceNo, amount: c.amount, invoiceDate: c.invoiceDate,
    seller: SELLER_NAME(), upi, promiseDate: c.promiseDate, disputeOpen: !!(c.dispute && c.dispute.open),
    upiLink: upi ? `upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(SELLER_NAME())}&am=${c.amount}&cu=INR&tn=${encodeURIComponent('Invoice ' + (c.invoiceNo || c.id))}` : null,
    ...d,
  };
}

function totals(list) {
  const open = list.filter((x) => !['paid', 'written_off'].includes(x.status));
  const weekEnd = addDays(today(), 7);
  return {
    outstanding: open.reduce((s, x) => s + x.amount, 0),
    interest: open.reduce((s, x) => s + x.interest, 0),
    overdueCount: open.filter((x) => x.daysOverdue > 0).length,
    brokenCount: open.filter((x) => x.status === 'broken').length,
    disputedCount: open.filter((x) => x.status === 'disputed').length,
    promisedThisWeek: open.filter((x) => x.status === 'promised' && x.promiseDate <= weekEnd).reduce((s, x) => s + x.amount, 0),
    collected: list.filter((x) => x.status === 'paid').reduce((s, x) => s + x.amount, 0),
    count: list.length,
  };
}

function baseUrl(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const proto = req.headers['x-forwarded-proto'] || (String(host).startsWith('localhost') ? 'http' : 'https');
  return proto + '://' + host;
}

module.exports = {
  today, addDays, inr, event, createCase, applyInput, derive, enrich, publicView, totals, baseUrl, SELLER_NAME,
};
