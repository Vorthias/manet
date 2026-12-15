// Wat dit doet: haalt één keer per gebruiker op wie je bent in MANET (rollen, rechten, magazijnen),
// zodat het menu en de schermen hetzelfde antwoord gebruiken. Ook het gekozen magazijn staat hier,
// bewaard in de browser zodat je na herladen in hetzelfde magazijn verder werkt.

import { useEffect, useState, useSyncExternalStore } from "react";
import { api, type Context } from "./api";

const cache = new Map<string, Promise<Context>>();
const opnieuwGeladen = new Set<() => void>();

/** De context van deze gebruiker. Met `opnieuw` wordt hij opnieuw opgehaald en krijgt alles wat meekijkt de nieuwe stand. */
export function laadContext(gebruikerId: string, opnieuw = false): Promise<Context> {
  let p = cache.get(gebruikerId);
  if (!p || opnieuw) {
    p = api.context();
    cache.set(gebruikerId, p);
    p.catch(() => cache.delete(gebruikerId));
    if (opnieuw) void p.finally(() => opnieuwGeladen.forEach((f) => f()));
  }
  return p;
}

export function useManetContext(gebruikerId: string) {
  const [stand, setStand] = useState<{ ctx: Context | null; fout: string | null }>({ ctx: null, fout: null });
  const [teller, setTeller] = useState(0);
  useEffect(() => {
    const f = () => setTeller((t) => t + 1);
    opnieuwGeladen.add(f);
    return () => { opnieuwGeladen.delete(f); };
  }, []);
  useEffect(() => {
    let weg = false;
    laadContext(gebruikerId)
      .then((ctx) => { if (!weg) setStand({ ctx, fout: null }); })
      .catch((e: Error) => { if (!weg) setStand({ ctx: null, fout: e.message }); });
    return () => { weg = true; };
  }, [gebruikerId, teller]);
  return { ...stand, ververs: () => { void laadContext(gebruikerId, true).catch(() => undefined); } };
}

// Het gekozen magazijn: in localStorage, met een melding aan alles wat meekijkt (menu en scherm).
const SLEUTEL = "manet.magazijn";
const luisteraars = new Set<() => void>();
let geheugen: string | null = null; // voor als de browser niets mag bewaren (privémodus)

function leesMagazijn(): string | null {
  try { return window.localStorage.getItem(SLEUTEL) ?? geheugen; } catch { return geheugen; }
}

export function kiesMagazijn(id: string) {
  geheugen = id;
  try { window.localStorage.setItem(SLEUTEL, id); } catch { /* privémodus: dan alleen voor dit tabblad */ }
  luisteraars.forEach((f) => f());
}

export function useGekozenMagazijn(): string | null {
  return useSyncExternalStore(
    (f) => { luisteraars.add(f); return () => { luisteraars.delete(f); }; },
    leesMagazijn,
    () => null,
  );
}
