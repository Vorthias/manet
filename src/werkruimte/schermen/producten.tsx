import { useState } from 'react'
import { api, MAG, niveau, type Context, type Lidmaatschap } from '../lib/api'
import { controlecijferGoed } from '../lib/gs1'
import { sb } from '../lib/supabase'
import { Laden, Leeg, Melding, Pil, useData } from '../components/ui'

const SOORTEN = [['ean13', 'EAN-13'], ['ean8', 'EAN-8'], ['upc', 'UPC-A'], ['gtin14', 'GTIN-14 (omdoos)'], ['gs1_128', 'GS1-128'], ['intern', 'Interne code']] as const
const leegProduct = { sku: '', naam: '', omschrijving: '', merk: '', categorie: '', eenheid: '', doos: '', pallet: '', temperatuur: '', status: 'concept',
  leverancier_id: '', inkoopprijs: '', inkoop_valuta: 'MAD', verkoopprijs: '', verkoop_valuta: 'MAD' }
type Barcode = { barcode: string; soort: string; inhoud: string }

const centen = (s: string) => s.trim() === '' ? null : Math.round(Number(s.replace(',', '.')) * 100)
const bedrag = (p: { centen: number; valuta: string } | null) => p ? `${(p.centen / 100).toFixed(2).replace('.', ',')} ${p.valuta}` : '-'

/** Leveranciers en producten invoeren door de eigenaar of inkoper. Alles start leeg; niets wordt verzonnen.
 *  deel: welk menu-onderdeel (Artikelen en prijzen, of Leveranciers). */
export function Producten({ ctx, deel = 'artikelen' }: { ctx: Context; deel?: Deel }) {
  const orgs = ctx.lidmaatschappen.filter((l) => niveau(ctx, 'assortiment', l.organisatie_id) >= MAG.bekijken)
    .filter((l, i, a) => a.findIndex((x) => x.organisatie_id === l.organisatie_id) === i)
  const [org, setOrg] = useState<Lidmaatschap | undefined>(orgs[0])
  if (!org) return <div className="kaart"><Leeg>Je hebt geen toegang tot een assortiment.</Leeg></div>
  return (
    <>
      {orgs.length > 1 && (
        <div className="m-veld" style={{ maxWidth: 360 }}><label htmlFor="org">Organisatie</label>
          <select id="org" value={org.organisatie_id} onChange={(e) => setOrg(orgs.find((o) => o.organisatie_id === e.target.value))}>{orgs.map((o) => <option key={o.organisatie_id} value={o.organisatie_id}>{o.organisatie}</option>)}</select></div>
      )}
      <Assortiment key={org.organisatie_id} ctx={ctx} org={org} deel={deel} />
    </>
  )
}

export type Deel = 'artikelen' | 'leveranciers'

function Assortiment({ ctx, org, deel }: { ctx: Context; org: Lidmaatschap; deel: Deel }) {
  const producten = useData(() => api.producten(org.organisatie_id), [org.organisatie_id])
  const leveranciers = useData(() => api.leveranciers(org.organisatie_id), [org.organisatie_id])
  const magWijzigen = niveau(ctx, 'assortiment', org.organisatie_id) >= MAG.wijzigen
  const magInkoop = niveau(ctx, 'inkoopprijs', org.organisatie_id) >= MAG.wijzigen
  const magVerkoop = niveau(ctx, 'verkoopprijs', org.organisatie_id) >= MAG.wijzigen
  const [p, setP] = useState(leegProduct)
  const [codes, setCodes] = useState<Barcode[]>([{ barcode: '', soort: 'ean13', inhoud: '' }])
  const [fotos, setFotos] = useState<FileList | null>(null)
  const [lev, setLev] = useState({ naam: '', land: '', contactpersoon: '', email: '', telefoon: '' })
  const [melding, setMelding] = useState<{ soort: 'ok' | 'err' | 'warn'; tekst: string } | null>(null)
  const [open, setOpen] = useState<'product' | 'leverancier' | null>(null)

  const codeFout = (b: Barcode) => b.barcode && ['ean13', 'ean8', 'upc', 'gtin14'].includes(b.soort) && !controlecijferGoed(b.barcode) ? 'Controlecijfer klopt niet' : null

  const bewaar = async () => {
    try {
      const id = await api.bewaarProduct({
        eigenaar_id: org.organisatie_id, testmodus: org.testmodus, ...p,
        verpakking: [['doos', p.doos], ['pallet', p.pallet]].filter(([, n]) => Number(n) > 0).map(([naam, n]) => ({ naam, aantal: Number(n) })),
        inkoopprijs_centen: magInkoop ? centen(p.inkoopprijs) : null, verkoopprijs_centen: magVerkoop ? centen(p.verkoopprijs) : null,
        barcodes: codes.filter((c) => c.barcode.trim()).map((c) => ({ barcode: c.barcode.trim(), soort: c.soort, inhoud: c.inhoud })),
      })
      let fotoTekst = ''
      if (fotos?.length) {
        let gelukt = 0
        for (const [i, f] of Array.from(fotos).entries()) {
          const pad = `${org.organisatie_id}/${id}/${Date.now()}-${i}-${f.name.replace(/[^\w.-]/g, '_')}`
          const up = await sb().storage.from('manet-productfoto').upload(pad, f)
          if (up.error) { fotoTekst = ` Foto's niet opgeslagen: ${up.error.message}. De opslag voor foto's is mogelijk nog niet ingericht.`; break }
          const ins = await sb().from('product_foto').insert({ product_id: id, pad, volgorde: i })
          if (ins.error) { fotoTekst = ` Foto niet gekoppeld: ${ins.error.message}`; break }
          gelukt++
        }
        if (gelukt) fotoTekst = ` ${gelukt} foto('s) opgeslagen.`
      }
      setMelding({ soort: fotoTekst.includes('niet') ? 'warn' : 'ok', tekst: `Product ${p.sku} opgeslagen als ${p.status}.${fotoTekst}` })
      setP(leegProduct); setCodes([{ barcode: '', soort: 'ean13', inhoud: '' }]); setFotos(null); setOpen(null)
      await producten.ververs()
    } catch (e) { setMelding({ soort: 'err', tekst: (e as Error).message.includes('product_barcode_check') ? 'Een barcode is ongeldig (controlecijfer).' : (e as Error).message }) }
  }
  const bewaarLev = async () => {
    try {
      await api.bewaarLeverancier({ eigenaar_id: org.organisatie_id, testmodus: org.testmodus, ...lev })
      setMelding({ soort: 'ok', tekst: `Leverancier ${lev.naam} opgeslagen.` }); setLev({ naam: '', land: '', contactpersoon: '', email: '', telefoon: '' }); setOpen(null)
      await leveranciers.ververs()
    } catch (e) { setMelding({ soort: 'err', tekst: (e as Error).message }) }
  }
  const veld = (k: keyof typeof leegProduct, label: string, hint?: string) => (
    <div className="m-veld"><label htmlFor={`p-${k}`}>{label}</label><input id={`p-${k}`} value={p[k]} onChange={(e) => setP({ ...p, [k]: e.target.value })} />{hint && <div className="hint">{hint}</div>}</div>
  )

  return (
    <>
      {org.testmodus && <Melding soort="warn">Testmodus: wat je hier invoert is fictief en wordt nooit met echte voorraad gemengd.</Melding>}
      {melding && <Melding soort={melding.soort}>{melding.tekst}</Melding>}
      {magWijzigen && (
        <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
          {deel === 'artikelen' && <button className="m-knop" aria-expanded={open === 'product'} onClick={() => setOpen(open === 'product' ? null : 'product')}>Product toevoegen</button>}
          {deel === 'leveranciers' && <button className="m-knop" aria-expanded={open === 'leverancier'} onClick={() => setOpen(open === 'leverancier' ? null : 'leverancier')}>Leverancier toevoegen</button>}
        </div>
      )}

      {open === 'leverancier' && (
        <section className="kaart" style={{ marginBottom: 16 }}>
          <h2>Nieuwe leverancier</h2>
          <div className="raster" style={{ marginTop: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
            {(['naam', 'land', 'contactpersoon', 'email', 'telefoon'] as const).map((k) => (
              <div className="m-veld" key={k}><label htmlFor={`l-${k}`}>{k === 'email' ? 'E-mail' : k.charAt(0).toUpperCase() + k.slice(1)}{k === 'naam' ? ' (verplicht)' : ''}</label>
                <input id={`l-${k}`} value={lev[k]} onChange={(e) => setLev({ ...lev, [k]: e.target.value })} /></div>
            ))}
          </div>
          <p className="hint">Gegevens van echte leveranciers alleen hier opslaan, in MANET. Bestellen bij de leverancier gaat nooit automatisch.</p>
          <button className="m-knop" disabled={!lev.naam.trim()} onClick={bewaarLev}>Opslaan</button>
        </section>
      )}

      {open === 'product' && (
        <section className="kaart" style={{ marginBottom: 16 }}>
          <h2>Nieuw product</h2>
          <div className="raster" style={{ marginTop: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
            {veld('sku', 'SKU (verplicht)', 'Jouw eigen artikelcode')}{veld('naam', 'Naam (verplicht)')}{veld('merk', 'Merk')}{veld('categorie', 'Categorie')}
            {veld('eenheid', 'Eenheid', 'Bijvoorbeeld stuk, kg, liter. Leeg = stuk')}{veld('doos', 'Aantal per doos', 'Verpakkingseenheid')}{veld('pallet', 'Aantal per pallet')}
            <div className="m-veld"><label htmlFor="p-temp">Temperatuur</label>
              <select id="p-temp" value={p.temperatuur} onChange={(e) => setP({ ...p, temperatuur: e.target.value })}><option value="">Nog niet bekend</option><option value="droog">Droog</option><option value="gekoeld">Gekoeld</option><option value="bevroren">Bevroren</option></select></div>
            <div className="m-veld"><label htmlFor="p-status">Status</label>
              <select id="p-status" value={p.status} onChange={(e) => setP({ ...p, status: e.target.value })}><option value="concept">Concept</option><option value="actief">Actief</option></select></div>
          </div>
          <div className="m-veld"><label htmlFor="p-oms">Omschrijving</label><textarea id="p-oms" rows={3} value={p.omschrijving} onChange={(e) => setP({ ...p, omschrijving: e.target.value })} /></div>

          <h3 style={{ marginTop: 6 }}>Barcodes</h3>
          {codes.map((c, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(160px,1fr) 180px 120px auto', gap: 8, alignItems: 'start', marginTop: 8 }}>
              <div><input aria-label={`Barcode ${i + 1}`} inputMode="numeric" value={c.barcode} aria-invalid={Boolean(codeFout(c))} onChange={(e) => setCodes(codes.map((x, j) => j === i ? { ...x, barcode: e.target.value } : x))} />{codeFout(c) && <div className="fout">{codeFout(c)}</div>}</div>
              <select aria-label={`Soort barcode ${i + 1}`} value={c.soort} onChange={(e) => setCodes(codes.map((x, j) => j === i ? { ...x, soort: e.target.value } : x))}>{SOORTEN.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
              <input aria-label={`Aantal in verpakking ${i + 1}`} placeholder="Aantal" inputMode="numeric" value={c.inhoud} onChange={(e) => setCodes(codes.map((x, j) => j === i ? { ...x, inhoud: e.target.value } : x))} />
              <button className="m-knop licht" aria-label={`Barcode ${i + 1} verwijderen`} onClick={() => setCodes(codes.filter((_, j) => j !== i))}>×</button>
            </div>
          ))}
          <button className="m-knop licht" style={{ marginTop: 8 }} onClick={() => setCodes([...codes, { barcode: '', soort: 'gtin14', inhoud: '' }])}>Barcode toevoegen</button>
          <p className="hint">Barcodes blijven tekst: voorloopnullen gaan niet verloren. SSCC hoort bij een pallet of doos, niet bij een product.</p>

          <h3 style={{ marginTop: 14 }}>Prijzen (apart)</h3>
          <div className="raster" style={{ marginTop: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
            {magInkoop ? <>
              <div className="m-veld"><label htmlFor="p-ink">Inkoopprijs</label><input id="p-ink" inputMode="decimal" value={p.inkoopprijs} onChange={(e) => setP({ ...p, inkoopprijs: e.target.value })} /></div>
              <div className="m-veld"><label htmlFor="p-inkv">Valuta inkoop</label><select id="p-inkv" value={p.inkoop_valuta} onChange={(e) => setP({ ...p, inkoop_valuta: e.target.value })}><option>MAD</option><option>EUR</option></select></div>
              <div className="m-veld"><label htmlFor="p-lev">Leverancier</label><select id="p-lev" value={p.leverancier_id} onChange={(e) => setP({ ...p, leverancier_id: e.target.value })}><option value="">Nog niet gekozen</option>{(leveranciers.data ?? []).map((l) => <option key={l.id} value={l.id}>{l.naam}</option>)}</select></div>
            </> : <p className="sub">Inkoopprijs: niet zichtbaar voor jouw rol.</p>}
            {magVerkoop ? <>
              <div className="m-veld"><label htmlFor="p-vk">Verkoopprijs</label><input id="p-vk" inputMode="decimal" value={p.verkoopprijs} onChange={(e) => setP({ ...p, verkoopprijs: e.target.value })} /></div>
              <div className="m-veld"><label htmlFor="p-vkv">Valuta verkoop</label><select id="p-vkv" value={p.verkoop_valuta} onChange={(e) => setP({ ...p, verkoop_valuta: e.target.value })}><option>MAD</option><option>EUR</option></select></div>
            </> : <p className="sub">Verkoopprijs: niet zichtbaar voor jouw rol.</p>}
          </div>

          <div className="m-veld"><label htmlFor="p-foto">Foto&apos;s</label><input id="p-foto" type="file" accept="image/*" multiple onChange={(e) => setFotos(e.target.files)} /><div className="hint">Foto&apos;s worden bewaard bij MANET (in de ingebouwde database: in de map .lokale-database). Maximaal 20 MB per foto.</div></div>
          <button className="m-knop" disabled={!p.sku.trim() || !p.naam.trim() || codes.some(codeFout)} onClick={bewaar}>Product opslaan</button>
        </section>
      )}

      {deel === 'artikelen' && <section className="kaart">
        <h2>Producten</h2>
        <Laden fout={producten.fout} bezig={producten.bezig} leeg={!producten.data} />
        {producten.data && producten.data.length === 0 && <Leeg>Nog geen producten. Voeg je eerste echte product toe; MANET verzint geen artikelen, prijzen of voorraad.</Leeg>}
        {producten.data && producten.data.length > 0 && (
          <div className="t-wrap"><table className="t" style={{ marginTop: 10 }}>
            <thead><tr><th>SKU</th><th>Naam</th><th>Barcodes</th><th>Inkoop</th><th>Verkoop</th><th>Status</th></tr></thead>
            <tbody>{producten.data.map((x) => (
              <tr key={x.id}><td><strong>{x.sku}</strong></td><td>{x.naam}<div className="sub">{[x.merk, x.categorie, ...x.verpakking.map((v) => `${v.aantal} per ${v.naam}`)].filter(Boolean).join(' · ')}{x.fotos ? ` · ${x.fotos} foto('s)` : ''}</div></td>
                <td style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 13 }}>{x.barcodes.map((b) => b.barcode).join(', ') || '-'}</td>
                <td>{bedrag(x.inkoopprijs)}</td><td>{bedrag(x.verkoopprijs)}</td><td><Pil status={x.status} />{x.testmodus ? <span className="pil warn" style={{ marginLeft: 4 }}>Test</span> : null}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </section>}
      {deel === 'leveranciers' && <section className="kaart">
        <h2>Leveranciers</h2>
        {leveranciers.data && leveranciers.data.length === 0 && <Leeg>Nog geen leveranciers.</Leeg>}
        {leveranciers.data && leveranciers.data.length > 0 && (
          <div className="t-wrap"><table className="t" style={{ marginTop: 10 }}><thead><tr><th>Naam</th><th>Land</th><th>Contact</th></tr></thead>
            <tbody>{leveranciers.data.map((l) => <tr key={l.id}><td><strong>{l.naam}</strong></td><td>{l.land ?? '-'}</td><td>{[l.contactpersoon, l.email, l.telefoon].filter(Boolean).join(' · ') || '-'}</td></tr>)}</tbody></table></div>
        )}
      </section>}
    </>
  )
}
