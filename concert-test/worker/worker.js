/*
  Concert Program publisher and teacher accounts — a Cloudflare Worker.

  Publishing: the editor sends a program here and this worker saves it into the GitHub
  repository as concert/programs/<name>.json. GitHub Pages serves it at <site>/concert/?p=<name>.

  Accounts (optional): with a KV namespace bound as DB, teachers can sign in. Their programs
  are kept privately in KV, so they can open them on any device. Published programs remember
  which account owns them, so only that teacher can update or remove them.

  Settings (Cloudflare dashboard → your Worker → Settings):
    Variables and Secrets
      GITHUB_TOKEN     (secret)  fine-grained token: this repository only, Contents: Read and write
      ACCESS_CODE      (secret)  the code you give teachers; needed to create an account or publish without one
      ADMIN_CODE       (secret)  the code for the admin page (admin.html); leave unset to turn the admin page off
      SESSION_SECRET   (secret)  any long random text; signs sign-in sessions
      REPO             (text)    oboeman123/oboeman123.github.io
      BRANCH           (text)    master
      PROGRAMS_DIR     (text)    concert/programs
      SITE_URL         (text)    https://oboeman123.github.io/concert/
      ALLOWED_ORIGINS  (text)    https://oboeman123.github.io
    Bindings
      DB               KV namespace (for accounts)
      BACKUP           KV namespace (for nightly backups; optional)
    Triggers
      Cron             17 8 * * *  (a nightly backup of DB into BACKUP; the last 30 are kept)

  Routes (POST, JSON body; GET /status):
    /status                                   → { ok, accounts }
    /signup   { code, user, password }        → { ok, user, token, recovery }
    /login    { user, password }              → { ok, user, token }
    /reset    { user, recovery, password }    → { ok, user, token, recovery }
    /list     { token }                       → { ok, programs: [{ id, title, slug, updated }] }
    /load     { token, id }                   → { ok, program, meta }
    /save     { token, id, program, meta }    → { ok }
    /remove   { token, id }                   → { ok }
    /publish  { slug, program, id?, token? | code, key? } → { ok, slug, url, key? }
    /verify   { slug, key }                   → { ok }
    /delete   { slug, token? | key }          → { ok }
    /admin/*  { admin, ... }                  → see admin() below
*/

const MAX_BYTES = 6 * 1024 * 1024;
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,48}[a-z0-9])$/;
const USER_RE = /^[a-z0-9._@+-]{3,64}$/;
const ID_RE = /^[a-z0-9]{6,40}$/;
const RESERVED = new Set(['demo', 'sample', 'admin', 'index', 'programs', 'config', 'test']);
const SESSION_DAYS = 60;
const enc = new TextEncoder();

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    const okOrigin = !allowed.length || allowed.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': okOrigin && origin ? origin : (allowed[0] || '*'),
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    };
    const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
    const fail = (error, status) => json({ error }, status);

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const action = new URL(req.url).pathname.replace(/^\/+|\/+$/g, '') || 'status';
    if (req.method === 'GET') {
      if (action === 'status') return json({ ok: true, accounts: !!(env.DB && env.SESSION_SECRET), storage: env.GITHUB_TOKEN ? 'github' : 'cloudflare' });
      const m = /^program\/([a-z0-9-]{3,50})$/.exec(action);
      if (m && env.DB && !env.GITHUB_TOKEN) {        // published programs kept in Cloudflare storage; anyone may read them
        const dir = String(env.PROGRAMS_DIR || 'programs').replace(/\/+$/, '');
        const doc = await env.DB.get(`file:${dir}/${m[1]}.json`);
        return new Response(doc || '{"error":"not found"}', { status: doc ? 200 : 404, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json', 'Cache-Control': doc ? 'public, max-age=30' : 'no-store' } });
      }
      return fail('Use the program editor.', 405);
    }
    if (req.method !== 'POST') return fail('Use the program editor.', 405);
    if (!okOrigin) return fail('This website is not allowed to use this service.', 403);

    let body;
    try {
      const text = await req.text();
      if (text.length > MAX_BYTES) return fail('This program is too large. Try a smaller cover picture.', 413);
      body = JSON.parse(text || '{}');
    } catch { return fail('The request could not be read.', 400); }

    try {
      const acct = accounts(env);
      switch (action) {
        case 'signup': case 'login': case 'reset': case 'list': case 'load': case 'save': case 'remove':
          if (!acct) return fail('Teacher accounts are not set up on this site yet.', 501);
          return await acct[action](body, json, fail);
        case 'publish': case 'verify': case 'delete':
          return await publishing(action, body, env, acct, json, fail);
        case 'admin/check': case 'admin/overview': case 'admin/user': case 'admin/reset-password':
        case 'admin/unlock': case 'admin/delete-user': case 'admin/unpublish':
        case 'admin/backups': case 'admin/backup-now': case 'admin/backup-get': case 'admin/backup-contents':
        case 'admin/restore-program': case 'admin/restore-published':
          return await admin(action.slice(6), body, env, req, json, fail);
        default: return fail('Unknown action.', 404);
      }
    } catch (e) {
      return fail('Something went wrong. Try again in a minute. (' + (e.message || e) + ')', 502);
    }
  },
  async scheduled(event, env, ctx) { ctx.waitUntil(backup(env, false)); },
};

/* ------------------------------ backups ------------------------------
   Each night the whole DB namespace (accounts, saved and published programs) is copied into BACKUP as one snapshot:
   index:<id> (a summary in its metadata) and snap:<id>:0, :1, ... (the JSON text, in parts under the 25 MB value limit).
   That is a handful of writes a night, well inside the free plan. The newest KEEP_BACKUPS snapshots are kept. */
const KEEP_BACKUPS = 30, PART_CHARS = 8 * 1024 * 1024;
const SKIP_KEY = /^(fail|afail):/;          // wrong-password counters: nothing worth keeping
async function backupList(env) {
  const out = []; let cursor;
  do { const r = await env.BACKUP.list({ prefix: 'index:', cursor }); out.push(...r.keys); cursor = r.list_complete ? null : r.cursor; } while (cursor);
  return out.map(k => ({ id: k.name.slice(6), ...(k.metadata || {}) })).sort((a, b) => b.id.localeCompare(a.id));
}
async function backup(env, manual) {
  if (!env.DB || !env.BACKUP) return null;
  const keys = []; let cursor;
  do { const r = await env.DB.list({ cursor }); keys.push(...r.keys.filter(k => !SKIP_KEY.test(k.name))); cursor = r.list_complete ? null : r.cursor; } while (cursor);
  const parts = [];
  for (let i = 0; i < keys.length; i += 40) {
    const got = await Promise.all(keys.slice(i, i + 40).map(async k => {
      const v = await env.DB.get(k.name);
      return v == null ? '' : '{"k":' + JSON.stringify(k.name) + ',"v":' + JSON.stringify(v) + (k.metadata ? ',"m":' + JSON.stringify(k.metadata) : '') + '}';
    }));
    parts.push(...got.filter(Boolean));
  }
  const at = new Date().toISOString(), id = manual ? at.slice(0, 16).replace(/[-:T]/g, '').replace(/^(\d{8})/, '$1-') : at.slice(0, 10).replace(/-/g, '');
  const text = '{"version":1,"at":' + JSON.stringify(at) + ',"items":[' + parts.join(',') + ']}';
  const n = Math.max(1, Math.ceil(text.length / PART_CHARS));
  for (let i = 0; i < n; i++) await env.BACKUP.put(`snap:${id}:${i}`, text.slice(i * PART_CHARS, (i + 1) * PART_CHARS));
  const meta = { at, parts: n, bytes: text.length, manual: !!manual,
    users: keys.filter(k => k.name.startsWith('user:')).length, published: keys.filter(k => /^file:.*\.json$/.test(k.name)).length,
    saved: keys.filter(k => k.name.startsWith('prog:')).length };
  await env.BACKUP.put('index:' + id, '', { metadata: meta });
  for (const old of (await backupList(env)).slice(KEEP_BACKUPS)) {
    for (let i = 0; i < (old.parts || 1); i++) await env.BACKUP.delete(`snap:${old.id}:${i}`);
    await env.BACKUP.delete('index:' + old.id);
  }
  return { id, ...meta };
}
async function backupText(env, id) {
  if (!/^[0-9-]{8,14}$/.test(String(id || ''))) return null;
  const ix = (await backupList(env)).find(b => b.id === id);
  if (!ix) return null;
  let text = '';
  for (let i = 0; i < (ix.parts || 1); i++) { const t = await env.BACKUP.get(`snap:${id}:${i}`); if (t == null) return null; text += t; }
  return text;
}

/* ------------------------------ accounts ------------------------------ */
function accounts(env) {
  if (!env.DB || !env.SESSION_SECRET) return null;
  const DB = env.DB;
  const normUser = u => String(u || '').trim().toLowerCase();
  const pwOk = p => typeof p === 'string' && p.length >= 8 && p.length <= 200;

  async function issue(user, rec) {
    const exp = Date.now() + SESSION_DAYS * 864e5, payload = `${user}|${exp}|${rec.ver || 1}`;
    return b64u(enc.encode(payload)) + '.' + await hmac(env.SESSION_SECRET, payload);
  }
  async function who(token) {
    const [a, sig] = String(token || '').split('.');
    if (!a || !sig) return null;
    let payload; try { payload = new TextDecoder().decode(unb64u(a)); } catch { return null; }
    if (!timingSafe(await hmac(env.SESSION_SECRET, payload), sig)) return null;
    const [user, exp, ver] = payload.split('|');
    if (Date.now() > +exp) return null;
    const rec = await DB.get('user:' + user, 'json');
    return rec && String(rec.ver || 1) === ver ? user : null;
  }
  async function tooMany(user) {
    const n = +(await DB.get('fail:' + user)) || 0;
    return n >= 8;
  }
  async function noteFail(user) {
    const n = +(await DB.get('fail:' + user)) || 0;
    await DB.put('fail:' + user, String(n + 1), { expirationTtl: 900 });
  }
  const index = async user => (await DB.get('progs:' + user, 'json')) || {};
  const need = async (b, fail) => { const u = await who(b.token); if (!u) throw Object.assign(new Error('signin'), { signin: true }); return u; };
  const guard = fn => async (b, json, fail) => {
    try { return await fn(b, json, fail); }
    catch (e) { if (e.signin) return fail('Please sign in again.', 401); throw e; }
  };

  return {
    signup: guard(async (b, json, fail) => {
      const user = normUser(b.user);
      if (String(b.code || '').trim() !== String(env.ACCESS_CODE || '').trim()) return fail('That access code is not right.', 403);
      if (!USER_RE.test(user)) return fail('Use 3 to 64 letters, numbers, dots, dashes or an email address for your user name.', 400);
      if (!pwOk(b.password)) return fail('Use a password of at least 8 characters.', 400);
      if (await DB.get('user:' + user)) return fail('That user name is taken. Sign in instead, or choose another.', 409);
      const salt = randomText(16), recovery = makeKey(), rsalt = randomText(16);
      const rec = { salt, hash: await pbkdf2(b.password, salt), rsalt, rhash: await pbkdf2(recovery, rsalt), ver: 1, created: Date.now() };
      await DB.put('user:' + user, JSON.stringify(rec), { metadata: { created: rec.created } });
      return json({ ok: true, user, token: await issue(user, rec), recovery });
    }),
    login: guard(async (b, json, fail) => {
      const user = normUser(b.user);
      if (await tooMany(user)) return fail('Too many tries. Wait 15 minutes and try again.', 429);
      const rec = user && await DB.get('user:' + user, 'json');
      if (!rec || !timingSafe(await pbkdf2(String(b.password || ''), rec.salt), rec.hash)) { if (user) await noteFail(user); return fail('That user name and password do not match.', 403); }
      return json({ ok: true, user, token: await issue(user, rec) });
    }),
    reset: guard(async (b, json, fail) => {
      const user = normUser(b.user);
      if (await tooMany(user)) return fail('Too many tries. Wait 15 minutes and try again.', 429);
      const rec = user && await DB.get('user:' + user, 'json');
      const code = String(b.recovery || '').trim().toUpperCase();
      if (!rec || !timingSafe(await pbkdf2(code, rec.rsalt), rec.rhash)) { if (user) await noteFail(user); return fail('That user name and recovery code do not match.', 403); }
      if (!pwOk(b.password)) return fail('Use a password of at least 8 characters.', 400);
      const recovery = makeKey(), salt = randomText(16), rsalt = randomText(16);
      Object.assign(rec, { salt, hash: await pbkdf2(b.password, salt), rsalt, rhash: await pbkdf2(recovery, rsalt), ver: (rec.ver || 1) + 1 });
      await DB.put('user:' + user, JSON.stringify(rec), { metadata: { created: rec.created } });
      return json({ ok: true, user, token: await issue(user, rec), recovery });
    }),
    list: guard(async (b, json, fail) => {
      const user = await need(b, fail);
      return json({ ok: true, user, programs: Object.values(await index(user)) });
    }),
    load: guard(async (b, json, fail) => {
      const user = await need(b, fail);
      if (!ID_RE.test(String(b.id || ''))) return fail('Unknown program.', 400);
      const { value: program, metadata } = await DB.getWithMetadata(`prog:${user}:${b.id}`, 'json');
      if (!program) return fail('That program is not in your account.', 404);
      const meta = (await index(user))[b.id] || { id: b.id };
      return json({ ok: true, program, meta: { ...meta, updated: (metadata && metadata.updated) || meta.updated || 0 } });
    }),
    save: guard(async (b, json, fail) => {
      const user = await need(b, fail);
      const id = String(b.id || '');
      if (!ID_RE.test(id)) return fail('Unknown program.', 400);
      if (!b.program || typeof b.program !== 'object' || !Array.isArray(b.program.pages)) return fail('That does not look like a concert program.', 400);
      const idx = await index(user), m = b.meta || {};
      if (!idx[id] && Object.keys(idx).length >= 200) return fail('Your account is full. Delete some old programs first.', 400);
      const updated = +m.updated || Date.now();
      // One write per save: the time goes with the program; the list is rewritten only when its details change.
      await DB.put(`prog:${user}:${id}`, JSON.stringify(b.program), { metadata: { updated } });
      const next = {
        id, title: String(m.title || 'Untitled').slice(0, 120),
        slug: SLUG_RE.test(m.slug || '') ? m.slug : (m.slug === '' ? '' : (idx[id] && idx[id].slug) || ''),
        updated,
        date: /^\d{4}-\d{2}-\d{2}$/.test(m.date || '') ? m.date : '',
        art: /^[a-z0-9-]{1,40}$/.test(m.art || '') ? m.art : '',
        color: /^#[0-9a-f]{3,8}$/i.test(m.color || '') ? m.color : '',
      };
      const prev = idx[id];
      if (!prev || ['title', 'slug', 'date', 'art', 'color'].some(k => (prev[k] || '') !== (next[k] || '')) || updated - (prev.updated || 0) > 6 * 3600e3) {
        idx[id] = next;
        await DB.put('progs:' + user, JSON.stringify(idx));
      }
      return json({ ok: true });
    }),
    remove: guard(async (b, json, fail) => {
      const user = await need(b, fail);
      const id = String(b.id || ''), idx = await index(user);
      await DB.delete(`prog:${user}:${id}`);
      if (idx[id]) { delete idx[id]; await DB.put('progs:' + user, JSON.stringify(idx)); }
      return json({ ok: true });
    }),
    who, index,
  };
}

/* ------------------------------ publishing ------------------------------ */
async function publishing(action, body, env, acct, json, fail) {
  for (const k of env.GITHUB_TOKEN ? ['REPO', 'PROGRAMS_DIR', 'SITE_URL'] : ['PROGRAMS_DIR', 'SITE_URL'])
    if (!env[k]) return fail(`The publisher is missing its ${k} setting.`, 500);
  if (!env.GITHUB_TOKEN && !env.DB) return fail('The publisher needs either a GITHUB_TOKEN setting or a DB storage binding.', 500);
  const slug = String(body.slug || '').toLowerCase();
  if (!SLUG_RE.test(slug) || slug.includes('--')) return fail('Use 3 to 50 lowercase letters, numbers and single dashes for the link name.', 400);

  const gh = env.GITHUB_TOKEN ? github(env) : kvFiles(env), dir = String(env.PROGRAMS_DIR).replace(/\/+$/, '');
  const keyPath = `${dir}/${slug}.key`, progPath = `${dir}/${slug}.json`;
  const user = acct && body.token ? await acct.who(body.token) : null;
  if (body.token && !user) return fail('Please sign in again.', 401);
  const owner = acct ? await env.DB.get('slug:' + slug) : null;
  const keyFile = await gh.get(keyPath, true);
  const keyMatches = async () => !!keyFile && !!body.key && keyFile.text.trim() === await sha256(String(body.key).trim().toUpperCase());
  const mayChange = async () => (user && owner === user) || (!owner && await keyMatches());

  if (action === 'verify') {
    if (!keyFile) return fail('There is no published program with that link name.', 404);
    return (await keyMatches()) ? json({ ok: true }) : fail('That edit code does not match this program.', 403);
  }

  if (action === 'delete') {
    if (!keyFile && !owner) return fail('There is no published program with that link name.', 404);
    if (!(await mayChange())) return fail('Only the teacher who published this program can take it offline.', 403);
    const prog = await gh.get(progPath, false);
    if (prog) await gh.del(progPath, prog.sha, `Remove program ${slug}`);
    if (keyFile) await gh.del(keyPath, keyFile.sha, `Remove name reservation for ${slug}`);
    if (owner) await env.DB.delete('slug:' + slug);
    return json({ ok: true });
  }

  // publish
  if (!user && String(body.code || '').trim() !== String(env.ACCESS_CODE || '').trim()) return fail('That access code is not right.', 403);
  const program = body.program;
  if (!program || typeof program !== 'object' || !Array.isArray(program.pages) || typeof program.show !== 'object')
    return fail('That does not look like a concert program.', 400);

  let newKey = null;
  if (keyFile || owner) {
    if (!(await mayChange())) return fail('That link name is already taken. Choose a different name, such as adding your school name.', 409);
  } else {
    if (RESERVED.has(slug)) return fail('That link name is reserved. Choose a different name.', 409);
    newKey = makeKey();
    await gh.put(keyPath, (await sha256(newKey)) + '\n', null, `Reserve program name ${slug}`);
  }
  if (user && owner !== user) await env.DB.put('slug:' + slug, user);

  const existing = await gh.get(progPath, false);
  await gh.put(progPath, JSON.stringify({ v: 1, slug, updated: new Date().toISOString(), program }), existing && existing.sha, `${existing ? 'Update' : 'Publish'} program ${slug}`);

  if (user && acct && ID_RE.test(String(body.id || ''))) {           // keep the teacher's list in step
    const idx = await acct.index(user), e = idx[body.id];
    if (e && e.slug !== slug) { e.slug = slug; await env.DB.put('progs:' + user, JSON.stringify(idx)); }
  }
  const url = String(env.SITE_URL).replace(/\/?$/, '/') + '?p=' + slug;
  return json(newKey ? { ok: true, slug, url, key: newKey } : { ok: true, slug, url });
}

function github(env) {
  const branch = env.BRANCH || 'master';
  const base = `https://api.github.com/repos/${env.REPO}/contents/`;
  const headers = {
    'Authorization': `Bearer ${env.GITHUB_TOKEN}`,
    'Accept': 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'concert-program-publisher',
  };
  const path = p => p.split('/').map(encodeURIComponent).join('/');
  return {
    async get(p, wantText) {
      const r = await fetch(`${base}${path(p)}?ref=${encodeURIComponent(branch)}`, { headers });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`GitHub read ${r.status}`);
      const j = await r.json();
      return { sha: j.sha, text: wantText && j.content ? new TextDecoder().decode(unb64(j.content)) : '' };
    },
    async put(p, text, sha, message) {
      const r = await fetch(`${base}${path(p)}`, {
        method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, content: b64(enc.encode(text)), branch, ...(sha ? { sha } : {}) }),
      });
      if (!r.ok) throw new Error(`GitHub write ${r.status}`);
    },
    async del(p, sha, message) {
      const r = await fetch(`${base}${path(p)}`, {
        method: 'DELETE', headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, sha, branch }),
      });
      if (!r.ok && r.status !== 404) throw new Error(`GitHub delete ${r.status}`);
    },
  };
}

/* Published files kept in Cloudflare KV, used when no GitHub token is set. Same shape as github(). */
function kvFiles(env) {
  return {
    async get(p, wantText) { const t = await env.DB.get('file:' + p); return t == null ? null : { sha: 'kv', text: wantText ? t : '' }; },
    async put(p, text) {
      let metadata;
      if (p.endsWith('.json')) try { const d = JSON.parse(text); metadata = { updated: d.updated, title: String((d.program.show || {}).title || '').slice(0, 120) }; } catch {}
      await env.DB.put('file:' + p, text, metadata ? { metadata } : undefined);
    },
    async del(p) { await env.DB.delete('file:' + p); },
  };
}

/* ------------------------------ admin ------------------------------ */
/* For the school's admin page. Every call carries the ADMIN_CODE secret; wrong codes lock that
   address out for 15 minutes after 10 tries. */
async function admin(action, b, env, req, json, fail) {
  if (!env.DB) return fail('Accounts are not set up.', 501);
  const want = String(env.ADMIN_CODE || '').trim();
  if (want.length < 8) return fail('The admin page is turned off. Add an ADMIN_CODE secret to the Worker to turn it on.', 501);
  const DB = env.DB, ip = req.headers.get('CF-Connecting-IP') || 'local', failKey = 'afail:' + ip;
  const tries = +(await DB.get(failKey)) || 0;
  if (tries >= 10) return fail('Too many wrong admin codes. Wait 15 minutes and try again.', 429);
  if (!timingSafe(await sha256(String(b.admin || '').trim()), await sha256(want))) {
    await DB.put(failKey, String(tries + 1), { expirationTtl: 900 });
    return fail('That admin code is not right.', 403);
  }
  const dir = String(env.PROGRAMS_DIR || 'programs').replace(/\/+$/, '');
  const site = String(env.SITE_URL || '').replace(/\/?$/, '/');
  const listAll = async prefix => {
    const out = []; let cursor;
    do { const r = await DB.list({ prefix, cursor }); out.push(...r.keys); cursor = r.list_complete ? null : r.cursor; } while (cursor);
    return out;
  };
  const user = String(b.user || '').trim().toLowerCase();
  const needUser = async () => (USER_RE.test(user) && await DB.get('user:' + user, 'json')) || null;
  const unpublish = async slug => {
    await DB.delete(`file:${dir}/${slug}.json`); await DB.delete(`file:${dir}/${slug}.key`); await DB.delete('slug:' + slug);
  };

  switch (action) {
    case 'check': return json({ ok: true });

    case 'overview': {
      const [userKeys, fileKeys, slugKeys, failKeys] = await Promise.all([listAll('user:'), listAll(`file:${dir}/`), listAll('slug:'), listAll('fail:')]);
      const owners = {};
      await Promise.all(slugKeys.map(async k => { owners[k.name.slice(5)] = await DB.get(k.name); }));
      const locked = {};
      await Promise.all(failKeys.map(async k => { if ((+(await DB.get(k.name)) || 0) >= 8) locked[k.name.slice(5)] = true; }));
      const users = await Promise.all(userKeys.map(async k => {
        const name = k.name.slice(5);
        let created = k.metadata && k.metadata.created;
        if (!created) { const r = await DB.get(k.name, 'json'); created = r && r.created; }
        const idx = (await DB.get('progs:' + name, 'json')) || {};
        const progs = Object.values(idx);
        return { user: name, created: created || 0, programs: progs.length, lastEdit: Math.max(0, ...progs.map(p => +p.updated || 0)), locked: !!locked[name] };
      }));
      const programs = await Promise.all(fileKeys.filter(k => k.name.endsWith('.json')).map(async k => {
        const slug = k.name.slice(`file:${dir}/`.length, -5);
        let m = k.metadata;
        if (!m || !m.title) {
          try { const d = await DB.get(k.name, 'json'); m = { updated: d.updated, title: (d.program.show || {}).title || '' }; } catch { m = {}; }
        }
        return { slug, title: m.title || '', updated: m.updated || '', owner: owners[slug] || '', url: site + '?p=' + slug };
      }));
      users.sort((a, b) => a.user.localeCompare(b.user));
      programs.sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
      return json({ ok: true, users, programs });
    }

    case 'user': {
      if (!(await needUser())) return fail('There is no teacher with that user name.', 404);
      const idx = (await DB.get('progs:' + user, 'json')) || {};
      return json({ ok: true, user, programs: Object.values(idx).sort((a, b) => (b.updated || 0) - (a.updated || 0)) });
    }

    case 'reset-password': {
      const rec = await needUser();
      if (!rec) return fail('There is no teacher with that user name.', 404);
      if (typeof b.password !== 'string' || b.password.length < 8 || b.password.length > 200) return fail('Use a password of at least 8 characters.', 400);
      const recovery = makeKey(), salt = randomText(16), rsalt = randomText(16);
      Object.assign(rec, { salt, hash: await pbkdf2(b.password, salt), rsalt, rhash: await pbkdf2(recovery, rsalt), ver: (rec.ver || 1) + 1 });
      await DB.put('user:' + user, JSON.stringify(rec), { metadata: { created: rec.created } });
      await DB.delete('fail:' + user);
      return json({ ok: true, user, recovery });
    }

    case 'unlock': {
      if (!USER_RE.test(user)) return fail('There is no teacher with that user name.', 404);
      await DB.delete('fail:' + user);
      return json({ ok: true });
    }

    case 'delete-user': {
      if (!(await needUser())) return fail('There is no teacher with that user name.', 404);
      const progKeys = await listAll(`prog:${user}:`);
      for (const k of progKeys) await DB.delete(k.name);
      const taken = [];
      for (const k of await listAll('slug:')) {
        if (await DB.get(k.name) !== user) continue;
        const slug = k.name.slice(5);
        if (b.unpublish) { await unpublish(slug); taken.push(slug); } else await DB.delete(k.name);
      }
      await DB.delete('progs:' + user); await DB.delete('fail:' + user); await DB.delete('user:' + user);
      return json({ ok: true, removed: progKeys.length, unpublished: taken });
    }

    case 'backups': {
      if (!env.BACKUP) return json({ ok: true, enabled: false, backups: [] });
      return json({ ok: true, enabled: true, backups: await backupList(env) });
    }

    case 'backup-now': {
      if (!env.BACKUP) return fail('Backups are not set up. Add a BACKUP storage binding to the Worker.', 501);
      const last = (await backupList(env)).find(x => x.manual);
      if (last && Date.now() - Date.parse(last.at) < 10 * 60 * 1000) return fail('A backup was made in the last 10 minutes. Try again later.', 429);
      return json({ ok: true, backup: await backup(env, true) });
    }

    case 'backup-get': {
      if (!env.BACKUP) return fail('Backups are not set up.', 501);
      const text = await backupText(env, b.id);
      if (!text) return fail('That backup was not found.', 404);
      return new Response('{"ok":true,"backup":' + text + '}', { headers: { ...Object.fromEntries(json({}).headers), 'Content-Type': 'application/json' } });
    }

    case 'backup-contents': {
      if (!env.BACKUP) return fail('Backups are not set up.', 501);
      const text = await backupText(env, b.id);
      if (!text) return fail('That backup was not found.', 404);
      const all = JSON.parse(text), items = all.items, byKey = new Map(items.map(x => [x.k, x]));
      const teachers = items.filter(x => x.k.startsWith('user:')).map(x => {
        const u = x.k.slice(5); let idx = {};
        try { idx = JSON.parse((byKey.get('progs:' + u) || {}).v || '{}'); } catch {}
        const progs = Object.values(idx).filter(p => p && byKey.has(`prog:${u}:${p.id}`)).map(p => ({ id: p.id, title: p.title || '', updated: p.updated || 0, slug: p.slug || '' }));
        return { user: u, programs: progs.sort((a, c) => (c.updated || 0) - (a.updated || 0)) };
      }).sort((a, c) => a.user.localeCompare(c.user));
      const published = items.filter(x => x.k.startsWith(`file:${dir}/`) && x.k.endsWith('.json')).map(x => {
        const slug = x.k.slice(`file:${dir}/`.length, -5); let title = (x.m && x.m.title) || '';
        if (!title) try { title = (JSON.parse(x.v).program.show || {}).title || ''; } catch {}
        return { slug, title, owner: (byKey.get('slug:' + slug) || {}).v || '' };
      }).sort((a, c) => a.slug.localeCompare(c.slug));
      return json({ ok: true, at: all.at, teachers, published });
    }

    case 'restore-program': {   // one teacher's saved program; brings the account back too if it was deleted
      const text = env.BACKUP && await backupText(env, b.id);
      if (!text) return fail('That backup was not found.', 404);
      const pid = String(b.prog || '');
      if (!USER_RE.test(user) || !ID_RE.test(pid)) return fail('Unknown program.', 400);
      const byKey = new Map(JSON.parse(text).items.map(x => [x.k, x]));
      const prog = byKey.get(`prog:${user}:${pid}`);
      if (!prog) return fail('That program is not in this backup.', 404);
      const put = x => DB.put(x.k, x.v, x.m ? { metadata: x.m } : undefined);
      let account = false;
      if (!(await DB.get('user:' + user))) { const u = byKey.get('user:' + user); if (u) { await put(u); account = true; } }
      const now = Date.now();   // newer than any copy on a device, so the restored one is what opens
      await DB.put(prog.k, prog.v, { metadata: { ...(prog.m || {}), updated: now } });
      let old = {}; try { old = JSON.parse((byKey.get('progs:' + user) || {}).v || '{}'); } catch {}
      const idx = (await DB.get('progs:' + user, 'json')) || {}, e = Object.assign({ title: 'Restored program' }, old[pid] || {}, { id: pid, updated: now });
      if (e.slug && (await DB.get('slug:' + e.slug)) !== user) e.slug = '';   // its link was taken offline or reused since
      idx[pid] = e;
      await DB.put('progs:' + user, JSON.stringify(idx));
      return json({ ok: true, account });
    }

    case 'restore-published': {
      const text = env.BACKUP && await backupText(env, b.id);
      if (!text) return fail('That backup was not found.', 404);
      const slug = String(b.slug || '').toLowerCase();
      if (!SLUG_RE.test(slug)) return fail('Unknown link name.', 400);
      const byKey = new Map(JSON.parse(text).items.map(x => [x.k, x]));
      const doc = byKey.get(`file:${dir}/${slug}.json`);
      if (!doc) return fail('That link is not in this backup.', 404);
      const owner = (byKey.get('slug:' + slug) || {}).v, now = await DB.get('slug:' + slug);
      if (now && owner && now !== owner) return fail(`That link now belongs to ${now}. Take it offline first.`, 409);
      for (const k of [`file:${dir}/${slug}.json`, `file:${dir}/${slug}.key`, 'slug:' + slug]) {
        const x = byKey.get(k); if (x) await DB.put(x.k, x.v, x.m ? { metadata: x.m } : undefined);
      }
      return json({ ok: true });
    }

    case 'unpublish': {
      const slug = String(b.slug || '').toLowerCase();
      if (!SLUG_RE.test(slug)) return fail('Unknown link name.', 400);
      if (!(await DB.get(`file:${dir}/${slug}.json`)) && !(await DB.get(`file:${dir}/${slug}.key`))) return fail('There is no published program with that link name.', 404);
      await unpublish(slug);
      return json({ ok: true });
    }
  }
  return fail('Unknown action.', 404);
}

/* ------------------------------ helpers ------------------------------ */
function b64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const unb64 = s => Uint8Array.from(atob(String(s).replace(/\s/g, '')), c => c.charCodeAt(0));
const b64u = bytes => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => unb64(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
async function sha256(text) { return hex(await crypto.subtle.digest('SHA-256', enc.encode(text))); }
async function hmac(secret, msg) {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(msg))));
}
async function pbkdf2(pw, salt) {
  const k = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 10000 }, k, 256));
}
function timingSafe(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const randomText = n => hex(crypto.getRandomValues(new Uint8Array(n)));
// Codes look like K7QM-3XPR-9WTD: easy to read aloud, no 0/O or 1/I mix-ups.
function makeKey() {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', r = crypto.getRandomValues(new Uint8Array(12));
  let s = '';
  r.forEach((b, i) => { s += A[b % A.length]; if (i % 4 === 3 && i < 11) s += '-'; });
  return s;
}
