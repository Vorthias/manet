// ALLEEN VOOR LOKAAL TESTEN. Geen onderdeel van de app.
// Bootst de paar Supabase-adressen na die de app gebruikt (inloggen en rpc), tegen de lokale Postgres met dezelfde migraties,
// zodat de schermen met de echte functies en de echte row level security getest worden.
// Inloggen kan alleen met testaccounts (...@test) uit de testmodus.
import http from 'node:http'
import fs from 'node:fs'
import crypto from 'node:crypto'
import pg from 'pg'

const pool = new pg.Pool({ host: '127.0.0.1', user: 'shim', database: 'manet_test', password: fs.readFileSync('/tmp/manetrun/shimpw', 'utf8').trim(), max: 4 })
const PORT = Number(process.env.SHIM_PORT || 54321)
const TEST_WACHTWOORD = 'test'   // alleen testaccounts in testmodus

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const token = (u) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: u.id, email: u.email, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })}.test`
const leesToken = (req) => {
  const h = req.headers.authorization || ''
  const t = h.replace(/^Bearer /, '')
  try { const c = JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString()); return c.sub ? c : null } catch { return null }
}
const gebruiker = (u) => ({ id: u.id, email: u.email, aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: new Date().toISOString() })

async function body(req) { let s = ''; for await (const c of req) s += c; return s ? JSON.parse(s) : {} }
function stuur(res, code, data) {
  res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' })
  res.end(data === undefined ? '' : JSON.stringify(data))
}

const typen = new Map()
async function functieInfo(naam) {
  if (!typen.has(naam)) {
    const r = await pool.query(`select p.prorettype::regtype::text as ret, coalesce(p.proargnames, '{}') as namen, array(select t::regtype::text from unnest(p.proargtypes) t) as types
                                from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'manet' and p.proname = $1`, [naam])
    typen.set(naam, r.rows[0] ?? null)
  }
  return typen.get(naam)
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  if (req.method === 'OPTIONS') return stuur(res, 204)
  try {
    if (url.pathname === '/auth/v1/token') {
      const { email, password } = await body(req)
      const r = await pool.query('select id, email from auth.users where email = $1', [email])
      if (!r.rows[0] || !email.endsWith('@test') || password !== TEST_WACHTWOORD) return stuur(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials', code: 'invalid_credentials', msg: 'Invalid login credentials' })
      const u = r.rows[0]
      return stuur(res, 200, { access_token: token(u), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'test-' + u.id, user: gebruiker(u) })
    }
    if (url.pathname === '/auth/v1/user') {
      const c = leesToken(req); if (!c) return stuur(res, 401, { msg: 'no session' })
      return stuur(res, 200, gebruiker({ id: c.sub, email: c.email }))
    }
    if (url.pathname === '/auth/v1/logout') return stuur(res, 204)
    // Vorth (het portaal waar MANET in zit) leest bij elke pagina twee tabellen voor het kader: organization_member en person.
    // Hier staan geen Vorth-gegevens: lege lijsten, behalve voor het testaccount in SHIM_VORTH_EIGENAAR. Dat krijgt een
    // fictieve administratie "Voorbeeldstudio (test)" met de rol eigenaar, zodat ook het kader van de eigenaar te zien is.
    if (req.method === 'GET' && url.pathname === '/rest/v1/organization_member') {
      const c = leesToken(req)
      const eigen = c && process.env.SHIM_VORTH_EIGENAAR && c.email === process.env.SHIM_VORTH_EIGENAAR
      return stuur(res, 200, eigen ? [{ organization_id: '00000000-0000-4000-8000-00000000f001', role: 'eigenaar',
        organization: { id: '00000000-0000-4000-8000-00000000f001', slug: 'voorbeeld', name: 'Voorbeeldstudio (test)', base_currency: 'EUR' } }] : [])
    }
    if (req.method === 'GET' && url.pathname === '/rest/v1/person') return stuur(res, 200, [])
    const m = url.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/)
    if (m && req.method === 'POST') {
      const c = leesToken(req); if (!c) return stuur(res, 401, { code: 'PGRST301', message: 'JWT ontbreekt' })
      const info = await functieInfo(m[1]); if (!info) return stuur(res, 404, { code: 'PGRST202', message: `Functie ${m[1]} bestaat niet` })
      const args = await body(req)
      const namen = Object.keys(args)
      const waarden = namen.map((k) => { const v = args[k]; return v !== null && typeof v === 'object' ? JSON.stringify(v) : v })
      const aanroep = `manet.${m[1]}(${namen.map((k, i) => `${k} => $${i + 1}::${info.types[info.namen.indexOf(k)] ?? 'text'}`).join(', ')})`
      const client = await pool.connect()
      try {
        await client.query('begin')
        await client.query('set local role authenticated')
        await client.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: c.sub, role: 'authenticated' })])
        const r = await client.query(info.ret === 'void' ? `select ${aanroep}` : `select to_jsonb(${aanroep}) as r`, waarden)
        await client.query('commit')
        return info.ret === 'void' ? stuur(res, 204) : stuur(res, 200, r.rows[0].r)
      } catch (e) {
        await client.query('rollback').catch(() => {})
        return stuur(res, 400, { code: e.code ?? 'P0001', message: e.message, details: e.detail ?? null, hint: e.hint ?? null })
      } finally { client.release() }
    }
    // Opslag: alleen de POD-map (manet-pod) wordt nagebootst (bestanden naar /tmp/manetrun/opslag), met dezelfde regel als de opslagpolicy
    // manet_pod_uploaden: uploaden mag de chauffeur van de rit of wie ritten mag wijzigen. Andere mappen: "Bucket not found".
    const o = url.pathname.match(/^\/storage\/v1\/object\/manet-pod\/([0-9a-f-]{36})\/([\w.-]+)$/)
    if (o && req.method === 'POST') {
      const c = leesToken(req); if (!c) return stuur(res, 400, { statusCode: '403', error: 'Unauthorized', message: 'JWT ontbreekt' })
      const client = await pool.connect()
      try {
        await client.query('begin'); await client.query('set local role authenticated')
        await client.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: c.sub, role: 'authenticated' })])
        const r = await client.query(`select exists (select 1 from manet.transportopdracht t left join manet.rit r on r.id = t.rit_id
                                        where t.id::text = $1 and (r.chauffeur_id = auth.uid() or manet.heeft_recht(t.uitvoerder_id, 'ritten', 'wijzigen'))) as mag`, [o[1]])
        await client.query('commit')
        if (!r.rows[0].mag) return stuur(res, 400, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' })
      } finally { client.release() }
      const map = `/tmp/manetrun/opslag/manet-pod/${o[1]}`, bestand = `${map}/${o[2]}`
      if (fs.existsSync(bestand)) return stuur(res, 400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' })
      const delen = []; for await (const d of req) delen.push(d)
      fs.mkdirSync(map, { recursive: true }); fs.writeFileSync(bestand, Buffer.concat(delen))
      return stuur(res, 200, { Key: `manet-pod/${o[1]}/${o[2]}`, Id: crypto.randomUUID() })
    }
    if (url.pathname.startsWith('/storage/')) return stuur(res, 400, { statusCode: '404', error: 'Bucket not found', message: 'Bucket not found' })
    return stuur(res, 404, { message: 'Niet nagebootst in de lokale test: ' + url.pathname })
  } catch (e) { return stuur(res, 500, { message: String(e) }) }
})
server.listen(PORT, '127.0.0.1', () => console.log(`shim op http://127.0.0.1:${PORT}`))
