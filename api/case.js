const store = require('../lib/store');
const core = require('../lib/core');
const { requireAuth } = require('../lib/auth');

module.exports = async (req, res) => {
  if (!requireAuth(req, res)) return;
  const base = core.baseUrl(req);
  const id = (req.query && req.query.id) || '';
  try {
    const c = await store.getCase(id);
    if (!c) return res.status(404).json({ error: 'Case not found' });
    if (req.method === 'GET') return res.status(200).json({ case: core.enrich(c, base) });
    if (req.method === 'PUT') {
      const errs = core.applyInput(c, req.body || {}, false);
      if (errs.length) return res.status(400).json({ error: errs.join('; ') });
      await store.saveCase(c);
      return res.status(200).json({ case: core.enrich(c, base) });
    }
    if (req.method === 'DELETE') {
      await store.deleteCase(id);
      return res.status(200).json({ ok: true });
    }
    res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};
