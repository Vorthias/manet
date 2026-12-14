# -*- coding: utf-8 -*-
"""Haalt de geometrie en codes uit de bestaande plattegrond (pages_plan.py van PlattegrondDC, versie 1797262688-8aed)
en schrijft ze naar plattegrond.json. Niets wordt hier bedacht: zones, docks, banen, yard-plekken, poort en stellingen
komen 1-op-1 uit de tekening. Gangnummers volgen de regel van de plattegrond: van west naar oost.

Gebruik: python plattegrond_export.py <map met pages_plan.py> <uitvoer.json>
"""
import json, os, sys

SRC, OUT = sys.argv[1], sys.argv[2]
sys.path.insert(0, SRC)
os.chdir(SRC)
import pages_plan as P  # noqa: E402

rects = []
P.rect_m = lambda d, x, y, w, h, st: rects.append((round(x, 3), round(y, 3), round(w, 3), round(h, 3)))


class Dummy:
    def text(self, *a, **k):
        pass


def rack_set(zone, *args, **kw):
    rects.clear()
    mids = P.racks(Dummy(), *args, **kw)
    racks = [dict(zone=zone, x=r[0], y=r[1], w=r[2], h=r[3]) for r in rects]
    y0, y1 = args[2], args[3]
    gangen = [dict(zone=zone, nr='%02d' % (i + 1), code='%s-%02d' % (zone, i + 1), x=round(m, 3), y0=y0, y1=y1) for i, m in enumerate(mids)]
    return racks, gangen


plan = {'bron': 'PlattegrondDC.dc.html, schermvoorbeelden versie 1797262688-8aed (pages_plan.py)',
        'eenheid': 'meter; x van west naar oost, y van noord naar zuid; pand 150 x 100',
        'pand': dict(w=150, h=100, oppervlak_m2=15000, bron_oppervlak='eigenaar', overige_maten='voorstel'),
        'zones': [], 'stellingen': [], 'gangen': [], 'docks': [], 'banen': [], 'yard': [], 'bulkvakken': [],
        'poorten': [], 'werkplekken': [], 'locatiecode': {}}
G = {k: v[1] for k, v in P.GROUPS.items()}
for c, name, x, y, w, h, g, what, temp, stap in P.ZONES:
    plan['zones'].append(dict(code=c, naam=name, x=x, y=y, w=w, h=h, groep=g, groepnaam=G[g], omschrijving=what, temperatuur=temp, stap=stap))

# stellingen precies zoals plattegrond() ze tekent
for zone, args, kw in [
    ('A', (30, 130, 5.4, 35.5, P.GROUPS['opsl'][0]), {}),
    ('V', (1, 29, 16, 30.5, P.GROUPS['temp'][0]), {}),
    ('K', (1, 29, 38, 60.5, P.GROUPS['temp'][0]), {}),
    ('P', (33, 69, 45.5, 60.5, P.GROUPS['out'][0]), dict(double=1.2, aisle=2.4, single=False)),
    ('S', (71, 129, 45.5, 58, P.GROUPS['out'][0]), dict(single=False)),
]:
    r, gg = rack_set(zone, *args, **kw)
    plan['stellingen'] += r
    plan['gangen'] += gg

for i, xs in enumerate(P.IN_DOCKS):
    plan['docks'].append(dict(code='DOCK-IN-%d' % (i + 1), richting='in', x=xs - 1.75, y=99.2, w=3.5, h=1.8))
    plan['banen'].append(dict(code='WACHT-IN-%d' % (i + 1), zone='WACHT-IN', dock='DOCK-IN-%d' % (i + 1), x=xs - 1.6, y=88.6, w=3.2, h=10.4))
for i, xs in enumerate(P.OUT_DOCKS):
    plan['docks'].append(dict(code='DOCK-UIT-%d' % (i + 1), richting='uit', x=xs - 1.75, y=99.2, w=3.5, h=1.8))
    plan['banen'].append(dict(code='WACHT-UIT-%d' % (i + 1), zone='WACHT-UIT', dock='DOCK-UIT-%d' % (i + 1), x=xs - 1.6, y=88.6, w=3.2, h=10.4))
# gelijkvloerse deur voor bestelbussen: getekend, maar zonder code in de plattegrond
plan['docks'].append(dict(code=None, richting='gelijkvloers', x=73, y=99.2, w=4, h=1.8, opmerking='Gelijkvloerse deur voor bestelbussen; code nog te bevestigen'))
for i, (x, y) in enumerate(P.YARD_SPOTS):
    plan['yard'].append(dict(code='YARD-%02d' % (i + 1), x=x, y=y, w=4, h=14))
# bulkvakken: getekend als 8 vakken, nummering niet in de plattegrond (voorbeeldcode B-03) -> nummering nog te bevestigen
k = 0
for by in (25, 34, 43, 52):
    for bx in (131.5, 140.5):
        k += 1
        plan['bulkvakken'].append(dict(code='B-%02d' % k, x=bx, y=by, w=8, h=7.5, opmerking='volgorde noord-zuid, west-oost: nog te bevestigen'))
plan['poorten'].append(dict(code='POORT-1', x=2, y=148.6, w=16, h=2.6, richting='in en uit'))
# labelprinters (voorstel in de plattegrond): drie werkplekken
plan['werkplekken'] = [
    dict(code='WP-ONTVANGST', naam='Ontvangst: pallet- en productlabel', zone='WACHT-IN', x=42, y=79.2, printer='ZD421', aantal='nog te bevestigen'),
    dict(code='WP-INPAK', naam='Inpakken: doos- en SSCC-label', zone='INPAK', x=91, y=79.4, printer='ZD421', aantal='nog te bevestigen'),
    dict(code='WP-EXPEDITIE', naam='Expeditie: transportlabel', zone='WACHT-UIT', x=90.4, y=90.6, printer='ZD421', aantal='nog te bevestigen'),
    dict(code='LAAD', naam='Laadplek scanners en heftrucks', zone='LAAD', x=75, y=74.5, printer=None, aantal=None),
]
plan['locatiecode'] = dict(opbouw='zone-gang-stelling-schap-vak', voorbeelden=[list(c) for c in P.LOC_CODES],
                           regels='Gangen van west naar oost, stellingen van noord naar zuid, schappen van onder naar boven (plattegrond, voorstel). '
                                  'Aantal stellingen, schappen en vakken per gang bepaalt de stellingleverancier: nog te bevestigen.')
plan['deskundige'] = P.DESKUNDIGE
json.dump(plan, open(OUT, 'w'), ensure_ascii=False, indent=1)
print('zones', len(plan['zones']), 'stellingen', len(plan['stellingen']), 'gangen', {z: sum(1 for g in plan['gangen'] if g['zone'] == z) for z in 'AVKPS'},
      'docks', len(plan['docks']), 'banen', len(plan['banen']), 'yard', len(plan['yard']))
