const { checkLogin, cookie, isAuthed } = require('../lib/auth');

module.exports = async (req, res) => {
  if (req.method === 'GET') return res.status(200).json({ authed: isAuthed(req) });
  if (req.method === 'DELETE') {
    res.setHeader('Set-Cookie', cookie(true));
    return res.status(200).json({ ok: true });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { username, password } = req.body || {};
  if (!checkLogin(username, password)) return res.status(401).json({ error: 'Wrong username or password' });
  res.setHeader('Set-Cookie', cookie(false));
  res.status(200).json({ ok: true });
};
