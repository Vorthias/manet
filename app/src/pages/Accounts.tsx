import { useState } from 'react'
import { api } from '../lib/api'
import { Laden, Leeg, Melding, tijd, useData } from '../components/ui'

/** Alleen voor de platformbeheerder: accountaanvragen goedkeuren of afwijzen. Organisaties kunnen dit zelf niet. */
export function Accounts() {
  const lijst = useData(() => api.aanvragen(), [])
  const [melding, setMelding] = useState<{ soort: 'ok' | 'err'; tekst: string } | null>(null)
  const keur = async (id: string, actie: 'goedkeuren' | 'afwijzen') => {
    try { await api.keur(id, actie); setMelding({ soort: 'ok', tekst: actie === 'goedkeuren' ? 'Account geactiveerd.' : 'Aanvraag afgewezen.' }); await lijst.ververs() }
    catch (e) { setMelding({ soort: 'err', tekst: (e as Error).message }) }
  }
  return (
    <>
      <Melding soort="info">Uitnodigen per e-mail via Outlook is nog niet gekoppeld. Een nieuw account maak je nu aan in Supabase (Authentication), daarna vraagt de eigenaar van de organisatie de rol aan en keur jij hier goed.</Melding>
      {melding && <Melding soort={melding.soort}>{melding.tekst}</Melding>}
      <Laden fout={lijst.fout} bezig={lijst.bezig} leeg={!lijst.data} />
      {lijst.data && lijst.data.length === 0 && <div className="kaart"><Leeg>Geen open aanvragen.</Leeg></div>}
      {lijst.data && lijst.data.length > 0 && (
        <table className="t">
          <thead><tr><th>Persoon</th><th>Organisatie</th><th>Rol</th><th>Aangevraagd</th><th></th></tr></thead>
          <tbody>{lijst.data.map((a) => (
            <tr key={a.id}><td><strong>{a.naam}</strong></td><td>{a.organisatie}<div className="sub">{a.soort}</div></td><td>{a.rol}</td>
              <td>{tijd(a.aangemaakt_op)}<div className="sub">door {a.aangevraagd_door ?? '-'}</div></td>
              <td style={{ whiteSpace: 'nowrap' }}><button className="knop" onClick={() => keur(a.id, 'goedkeuren')}>Goedkeuren</button> <button className="knop licht" onClick={() => keur(a.id, 'afwijzen')}>Afwijzen</button></td></tr>
          ))}</tbody>
        </table>
      )}
    </>
  )
}
