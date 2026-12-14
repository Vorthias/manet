# -*- coding: utf-8 -*-
"""Rollen en rechten van MANET (voorstel, configureerbaar). Schrijft de seed-migratie en een markdown-tabel.
W = wijzigen, B = bekijken, E = alleen eigen taken, - = geen toegang.
Gebruik: python rollen.py <migratie.sql> <rollen.md>
"""
import sys

RECHTEN = [
    ('bedrijf_overzicht', 'Overzicht en resultaten van de eigen organisatie'),
    ('assortiment', 'Leveranciers en producten (artikelgegevens, foto\'s, barcodes, verpakking)'),
    ('inkoopprijs', 'Inkoopprijzen'),
    ('verkoopprijs', 'Verkoopprijzen'),
    ('verkooporders', 'Winkelbestellingen en orders van kantoor'),
    ('order_vrijgeven', 'Order controleren en vrijgeven voor het magazijn'),
    ('inkooporders', 'Inkooporders bij leveranciers'),
    ('plattegrond', 'Plattegrond en locaties bekijken'),
    ('magazijn_inrichting', 'Zones, locaties, docks en blokkades beheren'),
    ('magazijntaken', 'Magazijntaken bekijken en verdelen'),
    ('taak_uitvoeren', 'Ontvangen, wegzetten, tellen, picken, inpakken, verzenden'),
    ('voorraad', 'Voorraad bekijken'),
    ('voorraadcorrectie', 'Voorraad corrigeren met reden'),
    ('uitzonderingen', 'Uitzonderingen melden en afhandelen'),
    ('docks_planning', 'Docks plannen'),
    ('transport', 'Transportopdrachten en zendingen'),
    ('ritten', 'Ritten en POD'),
    ('scanners', 'Scanners en scannerpools'),
    ('printers', 'Printers, werkplekken en printopdrachten'),
    ('labelsjablonen', 'Labelsjablonen kiezen en instellen'),
    ('boekhouding', 'Facturen, betalingen, rapportages en exports'),
    ('logboek', 'Logboek van de eigen organisatie'),
    ('medewerkers', 'Account aanvragen voor medewerkers (goedkeuren doet de platformbeheerder)'),
]
R = [r for r, _ in RECHTEN]

# code, soorten, groep, naam, omschrijving, rechten (W/B/E per recht; ontbrekend = geen)
ROLLEN = [
    # groothandel: bedrijf en kantoor
    ('gh_eigenaar', ['groothandel'], 'bedrijf', 'Eigenaar groothandel', 'Beheer en overzicht van het eigen groothandelsbedrijf',
     dict(bedrijf_overzicht='W', assortiment='W', inkoopprijs='W', verkoopprijs='W', verkooporders='W', order_vrijgeven='W', inkooporders='W',
          plattegrond='B', magazijntaken='B', voorraad='B', uitzonderingen='B', docks_planning='B', transport='B', ritten='B', boekhouding='B',
          logboek='B', medewerkers='W', scanners='B', printers='B')),
    ('kantoororderbeheerder', ['groothandel'], 'kantoor', 'Kantoororderbeheerder', 'Beheert winkelbestellingen, controleert orders en geeft magazijntaken vrij',
     dict(assortiment='B', verkoopprijs='B', verkooporders='W', order_vrijgeven='W', plattegrond='B', magazijntaken='B', voorraad='B',
          uitzonderingen='B', transport='B')),
    ('inkoper_productbeheerder', ['groothandel'], 'kantoor', 'Inkoper / productbeheerder', 'Beheert leveranciers en producten, inkoopprijs en beschikbaarheid',
     dict(assortiment='W', inkoopprijs='W', verkoopprijs='B', inkooporders='W', plattegrond='B', voorraad='B', uitzonderingen='B')),
    ('gh_boekhouder', ['groothandel'], 'boekhouding', 'Boekhouder', 'Facturen, betalingen, rapportages en exports; geen magazijninstellingen',
     dict(bedrijf_overzicht='B', inkoopprijs='B', verkoopprijs='B', verkooporders='B', inkooporders='B', voorraad='B', boekhouding='W')),
    # transport en logistiek
    ('tl_eigenaar', ['vervoerder'], 'bedrijf', 'Eigenaar Transport & Logistiek', 'Beheer van de eigen T&L-organisatie',
     dict(bedrijf_overzicht='W', verkooporders='B', plattegrond='W', magazijn_inrichting='W', magazijntaken='W', voorraad='B', uitzonderingen='W',
          docks_planning='W', transport='W', ritten='W', scanners='W', printers='W', labelsjablonen='W', boekhouding='B', logboek='B', medewerkers='W')),
    ('transportmanager', ['vervoerder'], 'transport', 'Transportmanager', 'Verantwoordelijk voor vervoer, docks, vervoerders en leverstatus',
     dict(verkooporders='B', plattegrond='B', magazijntaken='B', docks_planning='W', transport='W', ritten='W', uitzonderingen='B', logboek='B')),
    ('planner_dispatcher', ['vervoerder', 'groothandel'], 'planning', 'Planner / dispatcher', 'Plant docks, ritten, leveringen, vervoerders en transportopdrachten',
     dict(verkooporders='B', plattegrond='B', magazijntaken='B', docks_planning='W', transport='W', ritten='W', uitzonderingen='B')),
    ('chauffeur', ['vervoerder'], 'transport', 'Chauffeur', 'Ziet alleen toegewezen ritten, zendingen, adressen, instructies en POD-taken',
     dict(ritten='E', transport='E')),
    ('vervoerder_boekhouder', ['vervoerder'], 'boekhouding', 'Boekhouder vervoerder', 'Facturen en betalingen van de vervoerder',
     dict(transport='B', ritten='B', boekhouding='W')),
    # magazijn (groothandel, leverancier en T&L)
    ('magazijn_manager', ['groothandel', 'leverancier', 'vervoerder'], 'magazijn', 'Magazijn Manager', 'Beheert magazijnoperatie, locaties, scanners en taakverdeling',
     dict(plattegrond='W', magazijn_inrichting='W', magazijntaken='W', taak_uitvoeren='W', voorraad='B', voorraadcorrectie='W', uitzonderingen='W',
          docks_planning='B', transport='B', scanners='W', printers='W', labelsjablonen='B', logboek='B')),
    ('magazijn_teamleider', ['groothandel', 'leverancier', 'vervoerder'], 'magazijn', 'Magazijn Teamleider', 'Verdeelt dagelijkse taken, volgt voortgang, behandelt uitzonderingen en controleert werk',
     dict(plattegrond='B', magazijntaken='W', taak_uitvoeren='W', voorraad='B', voorraadcorrectie='W', uitzonderingen='W', docks_planning='B',
          transport='B', scanners='B', printers='B')),
    ('magazijn_medewerker', ['groothandel', 'leverancier', 'vervoerder'], 'magazijn', 'Magazijn Medewerker', 'Voert toegewezen ontvangst-, opslag-, tel-, pick-, pack- en verzendtaken uit',
     dict(plattegrond='E', magazijntaken='E', taak_uitvoeren='E', voorraad='E', uitzonderingen='E', scanners='E', printers='E')),
    # leverancier en winkel (bestaande portalen)
    ('lev_eigenaar', ['leverancier'], 'bedrijf', 'Eigenaar leverancier', 'Beheer van de eigen leveranciersorganisatie',
     dict(bedrijf_overzicht='W', assortiment='W', inkoopprijs='W', verkooporders='W', plattegrond='B', magazijntaken='B', voorraad='B', boekhouding='B', logboek='B', medewerkers='W')),
    ('lev_boekhouder', ['leverancier'], 'boekhouding', 'Boekhouder leverancier', 'Facturen en betalingen van de leverancier', dict(verkooporders='B', boekhouding='W')),
    ('winkel_eigenaar', ['winkel'], 'bedrijf', 'Eigenaar winkel', 'Beheer van de eigen winkel', dict(bedrijf_overzicht='W', verkooporders='W', boekhouding='B', logboek='B', medewerkers='W')),
    ('winkelmanager', ['winkel'], 'winkel', 'Winkelmanager', 'Bestelt bij groothandels en volgt leveringen', dict(verkooporders='W')),
    ('kassamedewerker', ['winkel'], 'winkel', 'Kassamedewerker', 'Werkt op de tablet-kassa; wijzigt geen prijzen, rollen of boekhouding', dict()),
    ('winkel_boekhouder', ['winkel'], 'boekhouding', 'Boekhouder winkel', 'Boekhouding van de winkel', dict(verkooporders='B', boekhouding='W')),
]
LV = {'W': 'wijzigen', 'B': 'bekijken', 'E': 'eigen_taken'}


def q(s):
    return "'" + s.replace("'", "''") + "'"


def main(sql_out, md_out):
    sql = ['-- Rollen en rechten (voorstel, configureerbaar door de platformbeheerder). Gegenereerd door tools/rollen.py.',
           'insert into rol (code, organisatie_soorten, groep, naam, omschrijving, volgorde) values']
    rows = []
    for i, (code, soorten, groep, naam, oms, rr) in enumerate(ROLLEN):
        for k in rr:
            assert k in R, k
        rows.append('  (%s, array[%s], %s, %s, %s, %d)' % (q(code), ', '.join(q(s) for s in soorten), q(groep), q(naam), q(oms), (i + 1) * 10))
    sql.append(',\n'.join(rows) + '\non conflict (code) do nothing;')
    sql.append('insert into rol_recht (rol_code, recht, niveau) values')
    rows = []
    for code, _, _, _, _, rr in ROLLEN:
        for r in R:
            rows.append('  (%s, %s, %s)' % (q(code), q(r), q(LV.get(rr.get(r), 'geen'))))
    sql.append(',\n'.join(rows) + '\non conflict (rol_code, recht) do nothing;')
    open(sql_out, 'w').write('\n'.join(sql) + '\n')
    # tabel
    md = ['| Recht | ' + ' | '.join(r[3] for r in ROLLEN if r[2] in ('bedrijf', 'kantoor', 'planning', 'transport', 'magazijn', 'boekhouding') and 'winkel' not in r[1] and r[0] not in ('lev_eigenaar', 'lev_boekhouder')) + ' |']
    cols = [r for r in ROLLEN if r[2] in ('bedrijf', 'kantoor', 'planning', 'transport', 'magazijn', 'boekhouding') and 'winkel' not in r[1] and r[0] not in ('lev_eigenaar', 'lev_boekhouder')]
    md.append('|' + '---|' * (len(cols) + 1))
    for r, oms in RECHTEN:
        md.append('| %s | ' % oms + ' | '.join(c[5].get(r, '-') for c in cols) + ' |')
    open(md_out, 'w').write('\n'.join(md) + '\n')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
