/*
  Concert Program publisher — a Cloudflare Worker.

  Teachers press "Publish" in the program editor. The page sends the program here,
  and this worker saves it into the GitHub repository as concert/programs/<name>.json.
  GitHub Pages then serves it at https://<site>/concert/?p=<name>.

  Settings (Cloudflare dashboard → your Worker → Settings → Variables and Secrets):
    GITHUB_TOKEN     (secret)  fine-grained token: this repository only, Contents: Read and write
    ACCESS_CODE      (secret)  the code you give teachers so only they can publish
    REPO             (text)    oboeman123/oboeman123.github.io
    BRANCH           (text)    master
    PROGRAMS_DIR     (text)    concert/programs
    SITE_URL         (text)    https://oboeman123.github.io/concert/
    ALLOWED_ORIGINS  (text)    https://oboeman123.github.io

  Routes (all POST with a JSON body):
    /publish  { slug, code, key?, program }  → { ok, slug, url, key? }   key is returned only the first time
    /verify   { slug, key }                  → { ok }
    /delete   { slug, key }                  → { ok }
*/

const MAX_BYTES = 6 * 1024 * 1024;               // programs with an uploaded cover picture are about 0.3–1.5 MB
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,48}[a-z0-9])$/;
const RESERVED = new Set(['demo', 'sample', 'admin', 'index', 'programs', 'config', 'test']);

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    const okOrigin = !allowed.length || allowed.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': okOrigin && origin ? origin : (allowed[0] || '*'),
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    };
    const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return json({ error: 'The publisher is running. Use the Publish button in the program editor.' }, 405);
    if (!okOrigin) return json({ error: 'This website is not allowed to publish here.' }, 403);
    for (const k of ['GITHUB_TOKEN', 'ACCESS_CODE', 'REPO', 'PROGRAMS_DIR', 'SITE_URL'])
      if (!env[k]) return json({ error: `The publisher is missing its ${k} setting.` }, 500);

    let body;
    try {
      const text = await req.text();
      if (text.length > MAX_BYTES) return json({ error: 'This program is too large to publish. Try a smaller cover picture.' }, 413);
      body = JSON.parse(text);
    } catch { return json({ error: 'The request could not be read.' }, 400); }

    const slug = String(body.slug || '').toLowerCase();
    if (!SLUG_RE.test(slug) || slug.includes('--')) return json({ error: 'Use 3 to 50 lowercase letters, numbers and single dashes for the link name.' }, 400);

    const action = new URL(req.url).pathname.replace(/^\/+|\/+$/g, '') || 'publish';
    const gh = github(env);
    const dir = String(env.PROGRAMS_DIR).replace(/\/+$/, '');
    const keyPath = `${dir}/${slug}.key`, progPath = `${dir}/${slug}.json`;

    try {
      const keyFile = await gh.get(keyPath, true);
      const keyMatches = async () => !!keyFile && keyFile.text.trim() === await sha256(String(body.key || '').trim().toUpperCase());

      if (action === 'verify') {
        if (!keyFile) return json({ error: 'There is no published program with that link name.' }, 404);
        return (await keyMatches()) ? json({ ok: true }) : json({ error: 'That edit code does not match this program.' }, 403);
      }

      if (action === 'delete') {
        if (!keyFile) return json({ error: 'There is no published program with that link name.' }, 404);
        if (!(await keyMatches())) return json({ error: 'That edit code does not match this program.' }, 403);
        const prog = await gh.get(progPath, false);
        if (prog) await gh.del(progPath, prog.sha, `Remove program ${slug}`);
        await gh.del(keyPath, keyFile.sha, `Remove edit key for ${slug}`);
        return json({ ok: true });
      }

      if (action !== 'publish') return json({ error: 'Unknown action.' }, 404);
      if (String(body.code || '').trim() !== String(env.ACCESS_CODE).trim()) return json({ error: 'That access code is not right.' }, 403);
      const program = body.program;
      if (!program || typeof program !== 'object' || !Array.isArray(program.pages) || typeof program.show !== 'object')
        return json({ error: 'That does not look like a concert program.' }, 400);

      let newKey = null;
      if (keyFile) {
        if (!(await keyMatches())) return json({ error: 'That link name is already taken. Choose a different name, such as adding your school name.' }, 409);
      } else {
        if (RESERVED.has(slug)) return json({ error: 'That link name is reserved. Choose a different name.' }, 409);
        newKey = makeKey();
        // Claim the name first, so two people cannot take the same name at once.
        await gh.put(keyPath, (await sha256(newKey)) + '\n', null, `Reserve program name ${slug}`);
      }

      const existing = await gh.get(progPath, false);
      const doc = { v: 1, slug, updated: new Date().toISOString(), program };
      await gh.put(progPath, JSON.stringify(doc), existing && existing.sha, `${existing ? 'Update' : 'Publish'} program ${slug}`);

      const url = String(env.SITE_URL).replace(/\/?$/, '/') + '?p=' + slug;
      return json(newKey ? { ok: true, slug, url, key: newKey } : { ok: true, slug, url });
    } catch (e) {
      return json({ error: 'GitHub did not accept the change. Try again in a minute. (' + (e.message || e) + ')' }, 502);
    }
  },
};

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
    // Returns { sha, text } (text only when wanted and the file is small), or null when the file does not exist.
    async get(p, wantText) {
      const r = await fetch(`${base}${path(p)}?ref=${encodeURIComponent(branch)}`, { headers });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`read ${r.status}`);
      const j = await r.json();
      return { sha: j.sha, text: wantText && j.content ? fromB64(j.content) : '' };
    },
    async put(p, text, sha, message) {
      const r = await fetch(`${base}${path(p)}`, {
        method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, content: toB64(text), branch, ...(sha ? { sha } : {}) }),
      });
      if (!r.ok) throw new Error(`write ${r.status}`);
    },
    async del(p, sha, message) {
      const r = await fetch(`${base}${path(p)}`, {
        method: 'DELETE', headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, sha, branch }),
      });
      if (!r.ok && r.status !== 404) throw new Error(`delete ${r.status}`);
    },
  };
}

function toB64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function fromB64(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}
async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
// Edit codes look like K7QM-3XPR-9WTD: easy to read aloud, no 0/O or 1/I mix-ups.
function makeKey() {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', r = crypto.getRandomValues(new Uint8Array(12));
  let s = '';
  r.forEach((b, i) => { s += A[b % A.length]; if (i % 4 === 3 && i < 11) s += '-'; });
  return s;
}
