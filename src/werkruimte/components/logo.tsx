// Wat dit doet: het MANET-logo van de eigenaar (aangeleverd op 15-12-2026): vijf punten in de portaalkleuren
// vormen samen een M, met het woord MANET ernaast.
// Op een donkere achtergrond (de zijbalk) zijn de lijn en het woord wit en heeft elke punt een rand in de kleur
// van de achtergrond, anders zie je ze niet. De punten zelf houden altijd hun kleur.

const PUNTEN: [number, number, string][] = [
  [18, 77, "#6241B5"], [39, 29, "#2463C8"], [60, 59, "#1C713E"], [81, 29, "#B64C10"], [102, 77, "#B3245B"],
];

export function Logo({ licht = false, alleenTeken = false, hoogte = 40 }: { licht?: boolean; alleenTeken?: boolean; hoogte?: number }) {
  const inkt = licht ? "#FFFFFF" : "#17212B";
  const rand = licht ? "#16202B" : "#FFFFFF";
  const [viewBox, b, h] = alleenTeken ? ["14 22 112 80", 112, 80] : ["0 0 520 120", 520, 120];
  return (
    <svg className="logo" viewBox={viewBox} height={hoogte} width={Math.round((hoogte * b) / h)} role="img" aria-label="MANET">
      <g transform="translate(10 9)">
        <path d="M18 77 39 29 60 59 81 29 102 77" fill="none" stroke={inkt} strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
        {PUNTEN.map(([x, y, kleur]) => <circle key={x} cx={x} cy={y} r="10" fill={kleur} stroke={rand} strokeWidth="3" />)}
      </g>
      {!alleenTeken && (
        <text x="142" y="83" fill={inkt} fontFamily="Inter, 'Avenir Next', Arial, sans-serif" fontSize="58" fontWeight="750" letterSpacing="3">MANET</text>
      )}
    </svg>
  );
}
