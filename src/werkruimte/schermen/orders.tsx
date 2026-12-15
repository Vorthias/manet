import { useState } from 'react'
import { api, MAG, niveau, type Context, type OrderRegel } from '../lib/api'
import { Laden, Leeg, Melding, Pil, useData } from '../components/ui'

/** Kantoor: orders volgen van winkelbestelling tot POD, controleren en vrijgeven naar het magazijn. */
export function Orders({ ctx }: { ctx: Context }) {
  const orders = useData(() => api.orders(), [], 30)
  const [melding, setMelding] = useState<{ soort: 'ok' | 'err'; tekst: string } | null>(null)
  const [filter, setFilter] = useState<'open' | 'alles'>('open')
  // Het magazijn waar deze groothandel klant is (bij meer magazijnen kiest de server de koppeling na; zie controleer_order)
  const magazijnVoor = (_o: OrderRegel) => ctx.magazijnen[0]

  const actie = async (o: OrderRegel) => {
    try {
      if (o.orderstatus === 'ingediend') {
        const m = magazijnVoor(o)
        if (!m) throw new Error('Er is nog geen magazijn gekoppeld aan deze groothandel')
        await api.controleerOrder(o.order_id, m.id)
        setMelding({ soort: 'ok', tekst: `Order ${o.nummer} gecontroleerd voor ${m.naam}.` })
      } else {
        await api.geefVrij(o.order_id)
        setMelding({ soort: 'ok', tekst: `Order ${o.nummer} vrijgegeven. De picktaak staat klaar voor de teamleider.` })
      }
      await orders.ververs()
    } catch (e) { setMelding({ soort: 'err', tekst: (e as Error).message }) }
  }

  const lijst = (orders.data ?? []).filter((o) => filter === 'alles' || !['geleverd', 'geannuleerd'].includes(o.orderstatus))
  return (
    <>
      {melding && <Melding soort={melding.soort}>{melding.tekst}</Melding>}
      <div className="filters" role="group" aria-label="Filter orders">
        <button aria-pressed={filter === 'open'} onClick={() => setFilter('open')}>Open</button>
        <button aria-pressed={filter === 'alles'} onClick={() => setFilter('alles')}>Alles</button>
      </div>
      <Laden fout={orders.fout} bezig={orders.bezig} leeg={!orders.data} />
      {orders.data && lijst.length === 0 && <div className="kaart"><Leeg>Nog geen orders. Een order komt binnen via de winkel of wordt hier op kantoor ingevoerd.</Leeg></div>}
      {lijst.length > 0 && (
        <div className="t-wrap"><table className="t">
          <thead><tr><th>Order</th><th>Klant</th><th>Leverdatum</th><th>Order</th><th>Magazijn</th><th>Zending</th><th>Transport</th><th>POD</th><th></th></tr></thead>
          <tbody>
            {lijst.map((o) => {
              const magActie = niveau(ctx, 'order_vrijgeven', o.verkoper_id) >= MAG.wijzigen && ['ingediend', 'gecontroleerd'].includes(o.orderstatus)
              return (
                <tr key={o.order_id}>
                  <td><strong>{o.nummer}</strong><div className="sub">{o.bron === 'winkel' ? 'Winkel' : 'Kantoor'} · {o.regels} regel(s){o.testmodus ? ' · test' : ''}</div></td>
                  <td>{o.koper}</td>
                  <td>{o.leverdatum ?? '-'}</td>
                  <td><Pil status={o.orderstatus} /></td>
                  <td>{o.laatste_taak ? o.laatste_taak.replace(':', ' · ').replace(/_/g, ' ') : '-'}</td>
                  <td>{o.zendingstatus ? <Pil status={o.zendingstatus} /> : '-'}</td>
                  <td>{o.transportstatus ? <Pil status={o.transportstatus} /> : '-'}{o.ritdatum ? <div className="sub">rit {o.ritdatum}</div> : null}</td>
                  <td>{o.pod_aanwezig ? <Pil status="geleverd">Aanwezig</Pil> : '-'}</td>
                  <td>{magActie && <button className="m-knop" onClick={() => actie(o)}>{o.orderstatus === 'ingediend' ? 'Controleren' : 'Vrijgeven'}</button>}</td>
                </tr>
              )
            })}
          </tbody>
        </table></div>
      )}
    </>
  )
}
