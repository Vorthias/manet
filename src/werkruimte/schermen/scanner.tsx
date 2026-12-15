import { useEffect, useRef, useState } from 'react'
import { api, nieuweSleutel, SOORT_NL, type TaakRegel } from '../lib/api'
import { leesBarcode, pastBij, type Gelezen } from '../lib/gs1'
import { nogOpen, ruimOp, useWachtrij, vanAnderen, verwijder, voegToe, verwerk } from '../lib/wachtrij'
import { Laden, Melding, Pil, useData } from '../components/ui'

// Welke voorraadboeking hoort bij welke taak. Controle na picken boekt niets: alleen tellen en bevestigen.
const BOEKING: Record<string, string | null> = { ontvangen: 'ontvangst', wegzetten: 'wegzetten', picken: 'pick', inpakken: 'verplaatsen', verzenden: 'verzending', verplaatsen: 'verplaatsen', controleren: null }

// Taken zonder vast doel: de medewerker scant zelf waar het heen gaat. Inpakken eindigt op een verzendbuffer (baan), laden op een dock.
const VRIJ_DOEL: Record<string, { soort: string; tekst: string }> = {
  inpakken: { soort: 'baan', tekst: 'Scan de verzendbuffer' },
  verzenden: { soort: 'dock', tekst: 'Scan het dock' },
}

type Stap = 'van' | 'artikel' | 'aantal' | 'naar'

/**
 * Scherm voor de Zebra MC2200 (4 inch, staand) en voor tablets.
 * DataWedge stuurt de scan als toetsaanslagen met Enter erachter naar het scanveld (keystroke output; profiel nog in te stellen en te testen op het echte apparaat).
 */
export function Scanner() {
  const taak = useData(() => api.mijnTaak(), [])
  const scanner = useData(() => api.mijnScanner(), [])
  const wachtrij = useWachtrij()
  const [stap, setStap] = useState<Stap>('van')
  const [regelId, setRegelId] = useState<string | null>(null)
  const [invoer, setInvoer] = useState('')
  const [aantal, setAantal] = useState(1)
  const [gelezen, setGelezen] = useState<Gelezen | null>(null)
  const [melding, setMelding] = useState<{ soort: 'ok' | 'err' | 'warn'; tekst: string } | null>(null)
  const veld = useRef<HTMLInputElement>(null)
  const t = taak.data

  // Wat al in de wachtrij staat telt mee, zodat niemand dubbel scant als het wifi even weg is.
  // Telt boekingen die de server nog niet in de opgehaalde stand heeft (wachtend of net bevestigd).
  const opServer = new Set(t?.sleutels ?? [])
  const inWachtrij = (r: TaakRegel) => wachtrij.filter((i) => i.functie !== 'registreer_scan' && i.args.taakregel_id === r.id && !i.fout && !opServer.has(String(i.args.idempotentie_sleutel)))
    .reduce((s, i) => s + Number(i.args.aantal), 0)
  const open = (r: TaakRegel) => Math.max(0, Number(r.verwacht) - Number(r.gedaan) - inWachtrij(r))
  const regel = t?.regels.find((r) => r.id === regelId && open(r) > 0) ?? t?.regels.find((r) => open(r) > 0) ?? null
  useEffect(() => { if (!taak.bezig) ruimOp(t?.sleutels ?? [], t?.id ?? null) }, [t, taak.bezig])

  useEffect(() => { veld.current?.focus() }, [stap, regel?.id, t?.status])
  useEffect(() => { if (regel && regel.id !== regelId) { setRegelId(regel.id); setStap(regel.van_id ? 'van' : 'artikel') } }, [regel, regelId])

  const logScan = (barcode: string, resultaat: string, g?: Gelezen) => {
    if (!t) return
    voegToe({ sleutel: nieuweSleutel('scan'), functie: 'registreer_scan', omschrijving: `Scan ${barcode}`,
      args: { scan_id: nieuweSleutel('s'), organisatie_id: t.organisatie_id, scanner_id: scanner.data?.id ?? null,
              taak_id: t.id, barcode, symbologie: g?.soort ?? null, ontleed: g ?? null, resultaat, testmodus: t.testmodus } })
  }

  const vrijDoel = t ? VRIJ_DOEL[t.soort] : undefined

  const verwerkScan = async (code: string) => {
    if (!t || !regel || !code) return
    const g = leesBarcode(code)
    setInvoer('')
    if (stap === 'naar' && !regel.naar_id && vrijDoel) {
      // Het doel staat niet vast: MANET zoekt de gescande code op. Dat kan alleen met verbinding.
      let loc: { id: string; code: string; soort: string; status: string } | null = null
      try { loc = (await api.zoek(t.magazijn_id, code)).locatie } catch {
        setMelding({ soort: 'warn', tekst: 'Geen verbinding: het doel kan nu niet worden opgezocht. Scan opnieuw zodra het wifi terug is.' }); return
      }
      if (!loc || loc.soort !== vrijDoel.soort) {
        logScan(code, 'verkeerde_locatie', g)
        setMelding({ soort: 'err', tekst: `${code} is geen ${vrijDoel.soort === 'dock' ? 'dock' : 'verzendbuffer'}. ${vrijDoel.tekst}.` }); return
      }
      if (loc.status !== 'actief') {
        logScan(code, 'locatie_geblokkeerd', g)
        setMelding({ soort: 'err', tekst: `${loc.code} is ${loc.status === 'geblokkeerd' ? 'geblokkeerd' : 'nog niet in gebruik'}. Kies een andere.` }); return
      }
      logScan(code, 'locatie_ok', g)
      setMelding(null)
      boek({ id: loc.id, code: loc.code })
      return
    }
    if (stap === 'van' || stap === 'naar') {
      const verwacht = stap === 'van' ? regel.van : regel.naar
      if (code.trim().toUpperCase() !== (verwacht ?? '').toUpperCase()) {
        logScan(code, 'verkeerde_locatie', g)
        setMelding({ soort: 'err', tekst: `Verkeerde locatie: ${code}. Ga naar ${verwacht}.` }); return
      }
      logScan(code, 'locatie_ok', g)
      setMelding(null)
      if (stap === 'van') setStap('artikel'); else boek()
      return
    }
    if (stap === 'artikel') {
      if (!g.geldig) { logScan(code, 'controlecijfer_fout', g); setMelding({ soort: 'err', tekst: 'Barcode niet geldig (controlecijfer). Scan opnieuw of meld een uitzondering.' }); return }
      if (!pastBij(g, regel.barcodes, regel.sku)) { logScan(code, 'verkeerd_artikel', g); setMelding({ soort: 'err', tekst: `Dit is niet ${regel.sku}. Pak het juiste artikel.` }); return }
      logScan(code, 'artikel_ok', g)
      setGelezen(g); setMelding(null)
      setAantal(Math.min(open(regel), g.aantal ? Number(g.aantal) : 1) || 1)
      setStap('aantal')
    }
  }

  const boek = (doel?: { id: string; code: string }) => {
    if (!t || !regel) return
    const soort = BOEKING[t.soort]
    const naarId = regel.naar_id ?? doel?.id ?? null
    const naar = regel.naar ?? doel?.code ?? ''
    if (soort) {
      voegToe({ sleutel: nieuweSleutel('mut'), functie: 'boek_mutatie', omschrijving: `${aantal} × ${regel.sku} ${regel.van ?? ''} → ${naar}`,
        args: { idempotentie_sleutel: nieuweSleutel('m'), magazijn_id: t.magazijn_id, product_id: regel.product_id, eigenaar_id: regel.eigenaar_id,
                van_locatie_id: regel.van_id, naar_locatie_id: naarId, aantal, soort, taak_id: t.id, taakregel_id: regel.id,
                verkooporder_id: t.verkooporder_id,
                partij: gelezen?.partij ?? '', tht: gelezen?.tht ?? null, apparaat_id: scanner.data?.id ?? null } })
    } else {
      // Controle na picken: alleen tellen. De telling gaat met een vaste sleutel naar MANET, zodat een herhaalde verzending niet dubbel telt.
      voegToe({ sleutel: nieuweSleutel('tel'), functie: 'bevestig_telling', omschrijving: `Telling ${aantal} × ${regel.sku}`,
        args: { idempotentie_sleutel: nieuweSleutel('c'), taakregel_id: regel.id, taak_id: t.id, aantal, apparaat_id: scanner.data?.id ?? null } })
    }
    setMelding({ soort: 'ok', tekst: `${aantal} × ${regel.sku} ${soort ? `vastgelegd${naar ? ` op ${naar}` : ''}` : 'geteld (geen voorraadboeking)'}.` })
    setGelezen(null); setAantal(1); setRegelId(null)
    void verwerk().then(() => taak.ververs())
  }

  const naAantal = () => { if (regel?.naar_id || vrijDoel) setStap('naar'); else boek() }

  const start = async () => { try { await api.startTaak(t!.id); await taak.ververs() } catch (e) { setMelding({ soort: 'err', tekst: (e as Error).message }) } }
  const afronden = async () => {
    // Eerst de laatste scans versturen. Lukt dat niet (geen wifi), dan wacht het afronden; er gaat niets verloren.
    if (nogOpen() > 0) {
      setMelding({ soort: 'warn', tekst: 'De laatste scans worden verstuurd…' })
      await verwerk()
      if (nogOpen() > 0) { setMelding({ soort: 'warn', tekst: 'Er staan nog scans in de wachtrij (geen verbinding?). Ze worden vanzelf verstuurd; rond daarna af.' }); return }
    }
    try {
      const r = await api.rondAf(t!.id)
      setMelding({ soort: r.status === 'controle_nodig' ? 'warn' : 'ok', tekst: r.status === 'controle_nodig' ? 'Niet alles is gedaan: de teamleider kijkt mee.' : 'Taak afgerond.' })
      await taak.ververs()
    } catch (e) { setMelding({ soort: 'err', tekst: (e as Error).message }) }
  }
  const tekort = async () => {
    if (!t || !regel) return
    try {
      await api.meldUitzondering({ magazijn_id: t.magazijn_id, soort: 'tekort', taak_id: t.id, locatie_id: regel.van_id, product_id: regel.product_id, aantal: open(regel), toelichting: `Niet gevonden op ${regel.van}` })
      setMelding({ soort: 'warn', tekst: 'Tekort gemeld. De teamleider ziet het direct.' })
      setRegelId(null)
    } catch (e) { setMelding({ soort: 'err', tekst: (e as Error).message }) }
  }

  const fouten = wachtrij.filter((i) => i.fout)
  const wacht = wachtrij.filter((i) => !i.fout && !i.bevestigd)

  return (
    <div className="scanner">
      {!scanner.data && !scanner.bezig && <Melding soort="warn">Er is nu geen scanner aan jou toegewezen. Je scans worden op jouw naam vastgelegd, zonder apparaat.</Melding>}
      {melding && <Melding soort={melding.soort}>{melding.tekst}</Melding>}
      {fouten.map((i) => (
        <Melding key={i.sleutel} soort="err">Niet geboekt: {i.omschrijving}. {i.fout} <button className="m-knop licht" style={{ marginTop: 8 }} onClick={() => verwijder(i.sleutel)}>Gezien</button></Melding>
      ))}
      <Laden fout={taak.fout} bezig={taak.bezig} leeg={!t && taak.bezig} />
      {!taak.bezig && !t && (
        <div className="kaart" style={{ textAlign: 'center' }}>
          <h2>Geen taak</h2>
          <p className="sub">Je teamleider wijst je volgende taak toe.</p>
          <button className="m-knop groot" style={{ marginTop: 12 }} onClick={() => taak.ververs()}>Opnieuw kijken</button>
        </div>
      )}
      {t && (
        <div className="kaart">
          <div className="stap">Taak #{t.nummer}{t.order ? ` · ${t.order}` : ''}</div>
          <h2 style={{ margin: '4px 0 8px' }}>{SOORT_NL[t.soort] ?? t.soort} <Pil status={t.status} /></h2>
          {t.testmodus && <Melding soort="warn">Testmodus: deze scans veranderen geen echte voorraad.</Melding>}
          {t.status === 'toegewezen' ? (
            <button className="m-knop groot" onClick={start}>Start taak</button>
          ) : regel ? (
            <>
              <div className="regel actief">
                <div className="stap">{stap === 'van' ? 'Ga naar en scan locatie' : stap === 'artikel' ? 'Scan artikel' : stap === 'aantal' ? 'Aantal' : 'Scan doel'}</div>
                <div className="groot">{stap === 'van' ? regel.van : stap === 'naar' ? (regel.naar ?? vrijDoel?.tekst) : regel.sku}</div>
                <div className="sub">{regel.product} · nog {open(regel)} van {Number(regel.verwacht)}</div>
              </div>
              {stap === 'aantal' ? (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: '64px 1fr 64px', gap: 8, alignItems: 'center' }}>
                    <button className="m-knop groot licht" aria-label="Een minder" onClick={() => setAantal((a) => Math.max(1, a - 1))}>−</button>
                    <input className="m-scan" inputMode="numeric" aria-label="Aantal" value={aantal} onChange={(e) => setAantal(Math.max(1, Number(e.target.value.replace(/\D/g, '')) || 1))} style={{ textAlign: 'center' }} />
                    <button className="m-knop groot licht" aria-label="Een meer" onClick={() => setAantal((a) => Math.min(open(regel), a + 1))}>+</button>
                  </div>
                  {gelezen?.partij && <p className="sub">Partij {gelezen.partij}{gelezen.tht ? ` · THT ${gelezen.tht}` : ''}</p>}
                  <button className="m-knop groot" style={{ marginTop: 10 }} disabled={aantal > open(regel)} onClick={naAantal}>Bevestig {aantal}</button>
                </>
              ) : (
                <form onSubmit={(e) => { e.preventDefault(); void verwerkScan(invoer) }}>
                  <label htmlFor="scan">Scan (of typ en druk op Enter)</label>
                  <input id="scan" ref={veld} className="m-scan" value={invoer} onChange={(e) => setInvoer(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} enterKeyHint="go" />
                </form>
              )}
              {stap === 'van' && <button className="m-knop licht" style={{ marginTop: 10, width: '100%' }} onClick={tekort}>Niet gevonden: tekort melden</button>}
            </>
          ) : (
            <>
              <Melding soort="ok">Alle regels zijn gedaan.</Melding>
              <button className="m-knop groot" onClick={afronden}>Taak afronden</button>
            </>
          )}
          {t.regels.length > 1 && (
            <details style={{ marginTop: 12 }}>
              <summary>Alle regels ({t.regels.length})</summary>
              {t.regels.map((r) => <div key={r.id} className={`regel ${open(r) === 0 ? 'klaar' : ''}`} style={{ marginTop: 8 }}><strong>{r.sku}</strong> · {r.van ?? '-'} → {r.naar ?? (VRIJ_DOEL[t.soort] ? 'te scannen' : '-')} · {Number(r.gedaan) + inWachtrij(r)}/{Number(r.verwacht)}</div>)}
            </details>
          )}
        </div>
      )}
      <p className="wachtrij sub" style={{ marginTop: 12 }} aria-live="polite">
        {wacht.length ? `${wacht.length} scan(s) wachten op verbinding. Ze worden vanzelf verstuurd, zonder dubbel te boeken.` : 'Alles is verstuurd.'}
        {scanner.data ? ` · Scanner ${scanner.data.serienummer} (${scanner.data.pool})` : ''}
        {vanAnderen() > 0 ? ` · ${vanAnderen()} scan(s) van een vorige gebruiker op dit apparaat wachten tot die persoon weer inlogt.` : ''}
      </p>
    </div>
  )
}
