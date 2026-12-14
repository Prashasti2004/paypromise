const crypto = require('crypto');

const USER = () => process.env.ADMIN_USER || 'owner';
const PASS = () => process.env.ADMIN_PASSWORD || 'demo123';
const MCP_KEY = () => process.env.MCP_KEY || 'demo-key-change-me';

function token() {
  return crypto.createHash('sha256').update(USER() + '|' + PASS() + '|' + (process.env.SESSION_SECRET || 'paypromise')).digest('hex').slice(0, 40);
}
function isAuthed(req) {
  const c = req.headers.cookie || '';
  return c.split(';').some((p) => p.trim() === 'pp_auth=' + token());
}
function requireAuth(req, res) {
  if (isAuthed(req)) return true;
  res.status(401).json({ error: 'Not logged in' });
  return false;
}
function checkLogin(u, p) {
  return String(u || '').trim() === USER() && String(p || '') === PASS();
}
function cookie(clear) {
  const secure = process.env.VERCEL ? '; Secure' : '';
  return clear
    ? 'pp_auth=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' + secure
    : 'pp_auth=' + token() + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000' + secure;
}

module.exports = { isAuthed, requireAuth, checkLogin, cookie, MCP_KEY };
