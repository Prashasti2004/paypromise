// The buyer-facing endpoint. No login: anyone with the link can view, promise a date or dispute.
const store = require('../lib/store');
const core = require('../lib/core');

module.exports = async (req, res) => {
  const id = (req.query && req.query.id) || '';
  try {
    const c = await store.getCase(id);
    if (!c) return res.status(404).json({ error: 'This payment link is not valid.' });

    if (req.method === 'GET') {
      const last = (c.events || []).find((e) => e.type === 'viewed');
      if (!last || Date.now() - new Date(last.at).getTime() > 10 * 60000) {
        core.event(c, 'viewed', 'Buyer opened the payment link');
        await store.saveCase(c);
      }
      return res.status(200).json({ invoice: core.publicView(c) });
    }

    if (req.method === 'POST') {
      const b = req.body || {};
      if (['paid', 'written_off'].includes(c.state)) return res.status(400).json({ error: 'This invoice is already closed.' });
      if (b.action === 'promise') {
        const date = String(b.date || '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < core.today()) return res.status(400).json({ error: 'Pick a date from today onwards.' });
        if (date > core.addDays(core.today(), 90)) return res.status(400).json({ error: 'Please pick a date within 90 days.' });
        c.promiseDate = date;
        core.event(c, 'promise', 'Buyer promised to pay by ' + date + (b.note ? ' — "' + String(b.note).slice(0, 200) + '"' : ''));
      } else if (b.action === 'dispute') {
        const reason = String(b.reason || '').trim().slice(0, 500);
        if (reason.length < 5) return res.status(400).json({ error: 'Please describe the issue.' });
        c.dispute = { open: true, reason, at: new Date().toISOString() };
        core.event(c, 'dispute', 'Buyer raised a dispute: ' + reason);
      } else if (b.action === 'paid_claim') {
        core.event(c, 'paid_claim', 'Buyer says payment is sent' + (b.ref ? ' (ref: ' + String(b.ref).slice(0, 60) + ')' : '') + ' — please verify');
      } else {
        return res.status(400).json({ error: 'Unknown action' });
      }
      await store.saveCase(c);
      return res.status(200).json({ invoice: core.publicView(c) });
    }
    res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};
