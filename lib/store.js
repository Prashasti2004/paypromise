// Storage: Upstash Redis over its REST API (no packages needed).
// Falls back to in-memory storage when no Redis env vars are set (local testing only).
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const mem = global.__ppmem || (global.__ppmem = new Map());

async function cmd(args) {
  const r = await fetch(URL_, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const j = await r.json();
  if (j.error) throw new Error('Redis: ' + j.error);
  return j.result;
}

const storageMode = () => (URL_ && TOKEN ? 'redis' : 'memory');

async function getCase(id) {
  if (!id) return null;
  if (storageMode() === 'memory') return mem.get(id) || null;
  const v = await cmd(['GET', 'pp:case:' + id]);
  return v ? JSON.parse(v) : null;
}

async function saveCase(c) {
  c.updatedAt = new Date().toISOString();
  if (storageMode() === 'memory') { mem.set(c.id, c); return c; }
  await cmd(['SET', 'pp:case:' + c.id, JSON.stringify(c)]);
  await cmd(['SADD', 'pp:cases', c.id]);
  return c;
}

async function listCases() {
  if (storageMode() === 'memory') return [...mem.values()];
  const ids = await cmd(['SMEMBERS', 'pp:cases']);
  if (!ids || !ids.length) return [];
  const vals = await cmd(['MGET', ...ids.map((i) => 'pp:case:' + i)]);
  return vals.filter(Boolean).map((v) => JSON.parse(v));
}

async function deleteCase(id) {
  if (storageMode() === 'memory') { mem.delete(id); return; }
  await cmd(['DEL', 'pp:case:' + id]);
  await cmd(['SREM', 'pp:cases', id]);
}

module.exports = { getCase, saveCase, listCases, deleteCase, storageMode };
