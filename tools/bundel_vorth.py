# Maakt compacte versies van de migraties om in de vorth-database te zetten (zonder commentaar, rechtenlijst compact).
# Elke versie schrijft zichzelf in manet.migratie. Gebruik: python3 tools/bundel_vorth.py <uitvoermap>
import glob, os, re, sys
uit = sys.argv[1]; os.makedirs(uit, exist_ok=True)
NIV = {'wijzigen': 'W', 'bekijken': 'B', 'eigen_taken': 'E', 'geen': 'G'}
for f in sorted(glob.glob('supabase/migrations/*.sql')):
    versie = os.path.basename(f).split('_')[0]
    s = open(f).read()
    if 'rollen' in f:
        # rol_recht-regels samenvatten per rol
        m = re.search(r"insert into rol_recht \(rol_code, recht, niveau\) values\n(.*?)\non conflict \(rol_code, recht\) do nothing;", s, re.S)
        rijen = re.findall(r"\('([\w]+)', '([\w]+)', '([\w]+)'\)", m.group(1))
        per = {}
        for r, recht, niv in rijen: per.setdefault(r, []).append(f"{recht}:{NIV[niv]}")
        waarden = ",\n".join(f"('{r}','{','.join(v)}')" for r, v in per.items())
        compact = ("insert into rol_recht (rol_code, recht, niveau)\nselect v.r, split_part(x, ':', 1), case split_part(x, ':', 2) when 'W' then 'wijzigen' when 'B' then 'bekijken' when 'E' then 'eigen_taken' else 'geen' end\n"
                   f"from (values\n{waarden}) v(r, s), unnest(string_to_array(v.s, ',')) x\non conflict (rol_code, recht) do nothing;")
        s = s[:m.start()] + compact + s[m.end():]
        assert len(rijen) > 400, len(rijen)
    regels = [re.sub(r'^\s+', ' ', l) for l in s.split('\n') if l.strip() and not l.strip().startswith('--')]
    s = '\n'.join(regels)
    s = s.replace('\n reset search_path;', '').replace('\nreset search_path;', '')
    s += f"\ninsert into manet.migratie (versie) values ('{versie}') on conflict do nothing;\nreset search_path;\n"
    open(os.path.join(uit, os.path.basename(f)), 'w').write(s)
    print(os.path.basename(f), len(s))
