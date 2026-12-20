import Reveal from './Reveal';

const steps = [
  {
    t: 'Watch',
    d: 'Every few hours the engine reads every Montra coin: its trades, its buyers, its holders.',
    art: (
      <g>
        {[40, 30, 20, 11].map((r, i) => (
          <ellipse key={r} cx="80" cy="72" rx={r * 1.6} ry={r * 0.7} className={`d-line d-draw${i === 3 ? ' d-water' : ''}`} style={{ animationDelay: `${i * 0.12}s` }} />
        ))}
        <path d="M62 10 L80 40 L98 10" className="d-ink d-draw d-rod" />
        <path d="M80 40 V52" className="d-ink d-draw" />
        {[
          [18, 30], [140, 26], [30, 96], [132, 92], [146, 60], [12, 64],
        ].map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="2" className="d-dust d-pop" style={{ animationDelay: `${0.4 + i * 0.07}s` }} />
        ))}
        <circle cx="80" cy="72" r="3.5" className="d-fill-water d-pop" style={{ animationDelay: '0.8s' }} />
      </g>
    ),
  },
  {
    t: 'Score buyers',
    d: 'It sorts who bought. Finders who caught earlier runners and held count for a coin. Snipers who dump in minutes and bundles from one source count against it.',
    art: (
      <g>
        <circle cx="80" cy="56" r="13" className="d-line d-draw" />
        {[[22, 22], [18, 58], [26, 92]].map(([x, y], i) => (
          <g key={i} className="d-pop" style={{ animationDelay: `${0.2 + i * 0.1}s` }}>
            <circle cx={x} cy={y} r="4" className="d-fill-water" />
            <path d={`M${x + 7} ${y} L${66} ${56 + (y - 56) * 0.25}`} className="d-water-line d-draw" style={{ animationDelay: `${0.3 + i * 0.1}s` }} />
          </g>
        ))}
        <g className="d-pop" style={{ animationDelay: '0.6s' }}>
          <circle cx="118" cy="22" r="3.5" className="d-dust" />
          <path d="M93 48 L136 12" className="d-dust-line d-draw" style={{ animationDelay: '0.7s' }} />
          <path d="M128 12 H136 V20" className="d-dust-line d-draw" style={{ animationDelay: '0.8s' }} />
        </g>
        <g className="d-pop" style={{ animationDelay: '0.9s' }}>
          {[[124, 82], [134, 86], [128, 94], [138, 96]].map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r="3" className="d-dust" />
          ))}
          <path d="M120 78 L144 100 M144 78 L120 100" className="d-dust-line d-draw" style={{ animationDelay: '1s' }} />
        </g>
      </g>
    ),
  },
  {
    t: 'New recipe',
    d: 'Dead coins are dropped. Coins that earned real buyers come in small and grow each round their evidence holds.',
    art: (
      <g>
        {[
          [14, 26, 0.9, ''], [14, 46, 0.7, ''], [14, 66, 0.45, 'd-dry'], [14, 86, 0.3, 'd-new'],
        ].map(([x, y, w, c], i) => (
          <g key={i}>
            <rect x={x as number} y={y as number} width={132 * (w as number)} height="10" rx="1" className={`d-bar ${c} d-grow`} style={{ animationDelay: `${0.15 + i * 0.12}s` }} />
          </g>
        ))}
        <path d="M14 71 H90" className="d-dust-line d-draw" style={{ animationDelay: '0.9s' }} />
        <text x="140" y="96" className="d-tag d-pop" style={{ animationDelay: '1s' }} textAnchor="end">
          in
        </text>
        <text x="140" y="76" className="d-tag d-tag-dust d-pop" style={{ animationDelay: '1s' }} textAnchor="end">
          out
        </text>
      </g>
    ),
  },
  {
    t: 'Roll in kind',
    d: 'The keeper moves the whole vault in one transaction. Coins that stay are never traded. Only what leaves is sold and only what comes in is bought.',
    art: (
      <g>
        <circle cx="42" cy="56" r="30" className="d-line d-draw" />
        <circle cx="118" cy="56" r="30" className="d-line d-draw" style={{ animationDelay: '0.15s' }} />
        {[[34, 46], [50, 44], [40, 64]].map(([x, y], i) => (
          <g key={i}>
            <circle cx={x} cy={y} r="4" className="d-fill-ink" />
            <circle cx={x + 76} cy={y} r="4" className="d-fill-ink d-pop" style={{ animationDelay: `${0.6 + i * 0.08}s` }} />
            <path d={`M${x + 6} ${y} H${x + 70}`} className="d-faint d-draw" style={{ animationDelay: `${0.4 + i * 0.08}s` }} />
          </g>
        ))}
        <circle cx="54" cy="68" r="4" className="d-dust d-fade" style={{ animationDelay: '0.9s' }} />
        <path d="M58 74 L68 100" className="d-dust-line d-draw" style={{ animationDelay: '1s' }} />
        <circle cx="128" cy="68" r="4.5" className="d-fill-water d-pop" style={{ animationDelay: '1.2s' }} />
        <path d="M150 104 L132 74" className="d-water-line d-draw" style={{ animationDelay: '1.1s' }} />
      </g>
    ),
  },
];

export default function RoundDiagram() {
  return (
    <Reveal as="ol" className="round-steps" threshold={0.2}>
      {steps.map((s, i) => (
        <li key={s.t} className="round-step" style={{ ['--i' as string]: i }}>
          <span className="round-n mono">{String(i + 1).padStart(2, '0')}</span>
          <svg viewBox="0 0 160 110" className="round-art" aria-hidden>
            {s.art}
          </svg>
          <h3 className="serif">{s.t}</h3>
          <p>{s.d}</p>
        </li>
      ))}
    </Reveal>
  );
}
