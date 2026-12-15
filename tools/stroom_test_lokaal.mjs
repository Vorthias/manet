// Wat dit doet: de ketentest (tests/stroom_test.sql) tegen de ingebouwde database (PGlite), in het geheugen.
// Zelfde migraties als de app. Een kleine nabootsing van psql: \set met cat, \gset en :'naam'. Alleen fictieve testgegevens.
// Starten: npm run test:stroom
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const req = createRequire(repo + '/package.json')
const { PGlite } = await import(req.resolve('@electric-sql/pglite'))
const { btree_gist } = await import(req.resolve('@electric-sql/pglite/contrib/btree_gist'))
const src = fs.readFileSync(repo + '/src/lokaal/basis-sql.ts', 'utf8')
const db = await PGlite.create({ extensions: { btree_gist } })
await db.exec(src.slice(src.indexOf('`') + 1, src.lastIndexOf('`')))
const map = repo + '/supabase/migrations'
for (const f of fs.readdirSync(map).sort()) { await db.exec(fs.readFileSync(path.join(map, f), 'utf8')); await db.exec('reset search_path') }
await db.exec('set search_path = manet, public')
const vars = {}
const lijnen = fs.readFileSync(repo + '/tests/stroom_test.sql', 'utf8').split('\n')
let buf = '', inDollar = false, n = 0, fout = 0, ok = 0
const vervang = (s) => s.replace(/:'(\w+)'/g, (_, v) => { if (!(v in vars)) throw new Error('var ' + v); return "'" + String(vars[v]).replace(/'/g, "''") + "'" })
for (const regel of lijnen) {
  const t = regel.trim()
  if (!inDollar && !buf && t.startsWith('\\')) {
    const m = t.match(/^\\set (\w+) `cat (.+)`$/)
    if (m) vars[m[1]] = fs.readFileSync(path.join(repo, m[2]), 'utf8')
    continue
  }
  if (!inDollar && !buf && (t === '' || t.startsWith('--'))) continue
  buf += regel + '\n'
  inDollar = ((regel.match(/\$\$/g) || []).length % 2 === 1) ? !inDollar : inDollar
  if (inDollar) continue
  const gset = /\\gset\s*$/.test(t)
  if (!gset && !/;\s*(--.*)?$/.test(t)) continue
  let sql = buf.replace(/\\gset\s*$/m, '')
  buf = ''
  sql = vervang(sql)
  n++
  const r = await db.query(sql)
  if (gset && r.rows[0]) Object.assign(vars, r.rows[0])
  else for (const row of r.rows) { const w = Object.values(row).join('|'); if (/FOUT/.test(w)) { fout++; console.log(w) } else if (/^OK/.test(w)) ok++ }
}
console.log(`Ketentest: ${n} opdrachten, ${ok} controles goed, ${fout} fout.`)
await db.close()
if (fout > 0 || ok === 0) process.exit(1)
