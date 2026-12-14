// MCP server (Streamable HTTP, stateless JSON responses). Hand-written JSON-RPC: no SDK, no AI.
// Claude connects to: https://<your-app>/api/mcp?key=<MCP_KEY>
const store = require('../lib/store');
const core = require('../lib/core');
const { MCP_KEY } = require('../lib/auth');

const SUPPORTED = ['2025-06-18', '2025-03-26', '2024-11-05'];

const reminderHelp =
  'Exactly 3 WhatsApp-style reminder messages in escalating tone: [gentle, firm, final]. Keep each under 600 characters, polite and professional, in the language the owner uses (English/Hindi/Hinglish are all fine). ' +
  'You may use these placeholders, which the app fills in live every time a message is sent, so numbers stay correct as days pass: ' +
  '{buyer}, {seller}, {invoice}, {amount}, {due_date}, {days_overdue}, {interest}, {total}, {link}. Always include {link} (the buyer payment page).';

const caseFields = {
  buyer_name: { type: 'string', description: 'Name of the customer/business who owes money' },
  buyer_phone: { type: 'string', description: 'Buyer WhatsApp number, e.g. 9876543210 or +91 98765 43210' },
  buyer_email: { type: 'string' },
  invoice_number: { type: 'string', description: 'Invoice number, e.g. INV-214' },
  amount: { type: 'number', description: 'Invoice amount in INR (rupees, no symbols)' },
  invoice_date: { type: 'string', description: 'Invoice date, YYYY-MM-DD' },
  due_date: { type: 'string', description: 'Agreed due date YYYY-MM-DD. If unknown, omit: the app uses invoice_date + 45 days (MSMED Act limit).' },
  notes: { type: 'string', description: 'Private notes for the owner' },
  reminders: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 3, description: reminderHelp },
};

const TOOLS = [
  {
    name: 'create_case',
    title: 'Create collection case',
    description:
      'Create a new unpaid-invoice collection case in PayPromise. Use when the owner says a customer owes them money, or shares an invoice (photo/PDF/text) to chase. ' +
      'Extract buyer, amount, invoice number and dates; ask the owner only if buyer name or amount is missing. Write 3 escalating reminders. ' +
      'The app computes days overdue and MSMED Act late-payment interest itself, creates a live payment page for the buyer, and returns links. Show the owner the dashboard link and buyer link.',
    inputSchema: { type: 'object', properties: caseFields, required: ['buyer_name', 'amount', 'reminders'] },
  },
  {
    name: 'list_cases',
    title: 'List collection cases',
    description:
      'List the owner\'s collection cases with live status, days overdue, accrued MSMED interest, buyer promises and disputes, plus totals. ' +
      'Status values: overdue, promised (buyer promised a future date), broken (promise date passed, still unpaid), disputed, not_due, paid, written_off. ' +
      'Use for questions like "who owes me?", "who broke their promise?", "what is coming in this week?".',
    inputSchema: {
      type: 'object',
      properties: { status: { type: 'string', enum: ['all', 'open', 'overdue', 'promised', 'broken', 'disputed', 'not_due', 'paid', 'written_off'], description: 'Filter. Default "open" (everything not paid or written off).' } },
    },
  },
  {
    name: 'get_case',
    title: 'Get one case',
    description: 'Get full details of one case: amounts, interest, buyer promise/dispute, reminder texts and the activity timeline (e.g. when the buyer opened the link).',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'update_case',
    title: 'Update a case',
    description:
      'Update a case. Use to rewrite reminders (e.g. a firmer follow-up after a broken promise), fix details, mark paid (state="paid"), write off, resolve a dispute, or add a note. Only send fields that change.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        ...caseFields,
        state: { type: 'string', enum: ['open', 'paid', 'written_off'] },
        promise_date: { type: 'string', description: 'Set a promise date YYYY-MM-DD, or "" to clear' },
        resolve_dispute: { type: 'boolean' },
        add_note: { type: 'string', description: 'Adds a note to the timeline' },
      },
      required: ['id'],
    },
  },
];

function summary(e) {
  const bits = [
    `${e.buyerName} — ${core.inr(e.amount)}${e.invoiceNo ? ' (#' + e.invoiceNo + ')' : ''}`,
    `status: ${e.status}`,
    e.daysOverdue ? `${e.daysOverdue} days overdue` : `due ${e.dueDate}`,
    e.interest ? `interest accrued ${core.inr(e.interest)}` : null,
    e.promiseDate ? `promised by ${e.promiseDate}` : null,
    e.dispute && e.dispute.open ? `dispute: "${e.dispute.reason}"` : null,
    `id: ${e.id}`,
  ];
  return '• ' + bits.filter(Boolean).join(' | ');
}

function slim(e) {
  return {
    id: e.id, buyer: e.buyerName, phone: e.buyerPhone, invoice: e.invoiceNo, amount: e.amount, invoice_date: e.invoiceDate,
    due_date: e.dueDate, days_overdue: e.daysOverdue, interest_accrued: e.interest, total_claimable: e.total, status: e.status,
    promise_date: e.promiseDate, dispute: e.dispute, notes: e.notes, dashboard_link: e.caseLink, buyer_payment_link: e.buyerLink,
  };
}

async function callTool(name, args, base) {
  args = args || {};
  if (name === 'create_case') {
    const { c, errs } = core.createCase(args, 'claude');
    if (errs.length) return { error: 'Could not create case: ' + errs.join('; ') };
    await store.saveCase(c);
    const e = core.enrich(c, base);
    return {
      text:
        `Case created in PayPromise.\n${summary(e)}\n\nOwner dashboard (edit & send reminders): ${e.caseLink}\nBuyer payment page (share on WhatsApp): ${e.buyerLink}\n\n` +
        `Reminder 1 preview:\n${e.reminders[0] ? e.reminders[0].filled : ''}`,
      data: slim(e),
    };
  }
  if (name === 'list_cases') {
    const all = (await store.listCases()).map((c) => core.enrich(c, base));
    const st = args.status || 'open';
    const list = all.filter((e) => st === 'all' || (st === 'open' ? !['paid', 'written_off'].includes(e.status) : e.status === st));
    list.sort((a, b) => b.daysOverdue - a.daysOverdue);
    const t = core.totals(all);
    return {
      text:
        `Today ${core.today()}. Outstanding ${core.inr(t.outstanding)} across ${all.length} cases; MSMED interest accrued ${core.inr(t.interest)}; ` +
        `${t.brokenCount} broken promises; ${t.disputedCount} disputes; ${core.inr(t.promisedThisWeek)} promised in next 7 days.\n\n` +
        `${list.length} case(s) with filter "${st}":\n` + (list.map(summary).join('\n') || '(none)'),
      data: { totals: t, cases: list.map(slim) },
    };
  }
  if (name === 'get_case') {
    const c = await store.getCase(args.id);
    if (!c) return { error: 'No case with id ' + args.id };
    const e = core.enrich(c, base);
    return {
      text: summary(e) + '\n\nTimeline:\n' + (e.events || []).slice(0, 15).map((x) => `- ${x.at.slice(0, 16).replace('T', ' ')} ${x.text}`).join('\n'),
      data: { ...slim(e), reminders: e.reminders.map((r) => ({ stage: r.stage, template: r.text, sent_at: r.sentAt })), timeline: e.events.slice(0, 15) },
    };
  }
  if (name === 'update_case') {
    const c = await store.getCase(args.id);
    if (!c) return { error: 'No case with id ' + args.id };
    const { id, ...rest } = args;
    const errs = core.applyInput(c, rest, false);
    if (errs.length) return { error: 'Could not update: ' + errs.join('; ') };
    if (rest.reminders) core.event(c, 'edit', 'Reminders rewritten from Claude');
    await store.saveCase(c);
    const e = core.enrich(c, base);
    return { text: `Updated.\n${summary(e)}\nDashboard: ${e.caseLink}`, data: slim(e) };
  }
  return { error: 'Unknown tool: ' + name };
}

async function handle(msg, base) {
  const { id, method, params } = msg || {};
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id: id === undefined ? null : id, error: { code, message } });
  if (!msg || msg.jsonrpc !== '2.0' || typeof method !== 'string') return fail(-32600, 'Invalid request');
  if (id === undefined || id === null) return null; // notification: no response

  switch (method) {
    case 'initialize': {
      const v = params && params.protocolVersion;
      return reply({
        protocolVersion: SUPPORTED.includes(v) ? v : SUPPORTED[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'PayPromise', title: 'PayPromise — get paid on time', version: '1.0.0' },
        instructions:
          'PayPromise helps Indian small businesses (MSMEs) collect unpaid invoices. You (Claude) read invoices and write reminder messages; PayPromise stores cases, computes overdue days and MSMED Act interest, hosts a live payment page for each buyer, and records buyer promises and disputes. Never invent amounts or dates; use what the owner gives you.',
      });
    }
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: TOOLS });
    case 'tools/call': {
      try {
        const out = await callTool(params && params.name, params && params.arguments, base);
        if (out.error) return reply({ content: [{ type: 'text', text: out.error }], isError: true });
        return reply({ content: [{ type: 'text', text: out.text + '\n\nData:\n' + JSON.stringify(out.data, null, 1) }] });
      } catch (e) {
        return reply({ content: [{ type: 'text', text: 'Server error: ' + e.message }], isError: true });
      }
    }
    case 'resources/list':
      return reply({ resources: [] });
    case 'prompts/list':
      return reply({ prompts: [] });
    default:
      return fail(-32601, 'Method not found: ' + method);
  }
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, DELETE');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Mcp-Session-Id, Mcp-Protocol-Version');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const key = (req.query && req.query.key) || '';
  if (key !== MCP_KEY()) return res.status(403).json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Invalid or missing ?key= in MCP URL' } });

  if (req.method === 'GET') return res.status(405).setHeader('Allow', 'POST').end(); // no SSE stream offered
  if (req.method === 'DELETE') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).end();

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  if (body == null) return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });

  const base = core.baseUrl(req);
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handle(m, base)))).filter(Boolean);
    if (!out.length) return res.status(202).end();
    return res.status(200).json(out);
  }
  const out = await handle(body, base);
  if (!out) return res.status(202).end();
  res.status(200).json(out);
};
