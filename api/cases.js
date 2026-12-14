const store = require('../lib/store');
const core = require('../lib/core');
const { requireAuth, MCP_KEY } = require('../lib/auth');

function sampleCases() {
  const t = core.today();
  const d = (n) => core.addDays(t, n);
  return [
    { buyer_name: 'Sharma Traders', buyer_phone: '9876543210', invoice_number: 'INV-214', amount: 180000, invoice_date: d(-75), due_date: d(-40), notes: 'Regular buyer, pays late every quarter.', promise_date: d(-5) },
    { buyer_name: 'Gupta Packaging Pvt Ltd', buyer_phone: '9811122233', invoice_number: 'INV-221', amount: 62500, invoice_date: d(-50), due_date: d(-20), promise_date: d(4) },
    { buyer_name: 'Mehta Electricals', buyer_phone: '9822233344', invoice_number: 'INV-226', amount: 41300, invoice_date: d(-38), due_date: d(-8) },
    { buyer_name: 'Rao & Sons Hardware', buyer_phone: '9833344455', invoice_number: 'INV-230', amount: 27800, invoice_date: d(-10), due_date: d(20) },
  ];
}

module.exports = async (req, res) => {
  if (!requireAuth(req, res)) return;
  const base = core.baseUrl(req);
  try {
    if (req.method === 'GET') {
      const list = (await store.listCases()).map((c) => core.enrich(c, base));
      const order = { broken: 0, disputed: 1, overdue: 2, promised: 3, not_due: 4, paid: 5, written_off: 6 };
      list.sort((a, b) => order[a.status] - order[b.status] || b.daysOverdue - a.daysOverdue);
      return res.status(200).json({
        cases: list, totals: core.totals(list), storage: store.storageMode(),
        seller: core.SELLER_NAME(), mcpUrl: base + '/api/mcp?key=' + MCP_KEY(), today: core.today(),
      });
    }
    if (req.method === 'POST') {
      const body = req.body || {};
      if (body.seed) {
        for (const s of sampleCases()) {
          const { promise_date, ...rest } = s;
          const { c } = core.createCase(rest, 'sample');
          if (promise_date) {
            c.promiseDate = promise_date;
            core.event(c, 'promise', 'Buyer promised to pay by ' + promise_date);
          }
          if (s.buyer_name === 'Mehta Electricals') {
            c.dispute = { open: true, reason: '3 cartons arrived damaged; will pay after credit note.', at: new Date().toISOString() };
            core.event(c, 'dispute', 'Buyer raised a dispute: 3 cartons arrived damaged; will pay after credit note.');
          }
          await store.saveCase(c);
        }
        return res.status(200).json({ ok: true });
      }
      const { c, errs } = core.createCase(body, 'dashboard');
      if (errs.length) return res.status(400).json({ error: errs.join('; ') });
      await store.saveCase(c);
      return res.status(200).json({ case: core.enrich(c, base) });
    }
    res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};
