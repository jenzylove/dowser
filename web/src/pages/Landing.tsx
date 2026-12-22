import { useMemo } from 'react';
import Springs, { type Spring } from '../components/Springs';
import Reveal from '../components/Reveal';
import BrandMark from '../components/BrandMark';
import { Kicker } from '../components/Shell';
import { FeedNote, modeLine, modeWord, whyWords } from '../components/Live';
import { FEED_DOWN, useChecks, useFeedState, useNow, useProof } from '../lib/data';
import { ago, bar as barX, dur, gain, mult, num, pct } from '../lib/format';
import { RULE } from '../lib/rule';
import { Link } from '../lib/router';
import type { FeedCheck, FeedState, ProofRow } from '../lib/types';

function springsFrom(s?: FeedState, checks?: FeedCheck[]): Spring[] {
  if (!s) return [];
  const total = s.positions.reduce((a, p) => a + p.valueHype, 0) || 1;
  const out: Spring[] = s.positions.map((p) => ({
    id: p.token,
    symbol: p.symbol,
    weight: Math.max(0.05, p.valueHype / total),
    kind: 'core',
    note: `Bought ${ago(p.entryAt)}. Now ${mult(p.mult)} of the buy price.`,
  }));
  for (const r of s.recording) out.push({ id: 'r' + r.token, symbol: r.symbol, weight: 0, kind: 'watch', note: `Recording its price. ${r.buyers} buyers at forty seconds.` });
  const held = new Set(s.positions.map((p) => p.token.toLowerCase()));
  for (const c of (checks || []).slice(0, 8)) {
    if (held.has(c.token.toLowerCase())) continue;
    out.push({ id: 'c' + c.token, symbol: c.symbol, weight: 0, kind: c.pass ? 'watch' : 'dust', note: whyWords(c, s.rule.buyers, s.rule.maxPx, s.mode) });
  }
  return out;
}

/** A two minute dial: the clock every launch is judged on. */
function Dial() {
  const ticks = Array.from({ length: 120 }, (_, i) => i);
  const at = (sec: number, r: number) => {
    const a = (sec / 120) * Math.PI * 2 - Math.PI / 2;
    return [Math.cos(a) * r, Math.sin(a) * r] as const;
  };
  const [rx, ry] = at(40, 118);
  const [cx, cy] = at(0, 118);
  return (
    <svg className="dial" viewBox="-160 -160 320 320" aria-hidden>
      <circle r={140} className="dial-ring" />
      {ticks.map((i) => {
        const [x1, y1] = at(i, i % 10 === 0 ? 124 : 130);
        const [x2, y2] = at(i, 138);
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} className={i % 10 === 0 ? 'dial-tick dial-tick-b' : 'dial-tick'} />;
      })}
      <path d={`M0 -140 A140 140 0 0 1 ${at(40, 140)[0]} ${at(40, 140)[1]}`} className="dial-arc-rec" />
      <circle r={140} className="dial-arc-run" pathLength={1} />
      <circle cx={rx} cy={ry} r={5} className="dial-dot" />
      <text x={rx - 14} y={ry + 4} textAnchor="end" className="dial-lbl">
        0:40 record
      </text>
      <circle cx={cx} cy={cy} r={6} className="dial-dot dial-dot-check" />
      <text x={cx} y={cy + 24} textAnchor="middle" className="dial-lbl dial-lbl-check">
        2:00 check
      </text>
      <g className="dial-hand">
        <line x1={0} y1={-96} x2={0} y2={-136} />
        <circle r={4} />
      </g>
    </svg>
  );
}

function Hero() {
  const s = useFeedState();
  const c = useChecks();
  const now = useNow(5000);
  const state = s.status === 'ok' ? s.data : undefined;
  const checks = c.status === 'ok' ? c.data.slice().sort((a, b) => b.at - a.at) : undefined;
  const springs = useMemo(() => springsFrom(state, checks), [state, checks]);
  const last = checks?.[0];
  return (
    <section className="hero">
      <Springs springs={springs} className="hero-map" region={{ x0: 0.55, x1: 0.95, y0: 0.14, y1: 0.66 }} mobileRegion={{ x0: 0.1, x1: 0.86, y0: 0.12, y1: 0.32 }} />
      <div className="hero-dial">
        <Dial />
        <BrandMark className="hero-mark" live />
      </div>
      <div className="hero-copy">
        <p className="kicker mono hero-kicker">
          <span className="dot-live" /> One token on Montra
        </p>
        <h1 className="display hero-title">
          Two minutes in, Dowser buys what is <em>running.</em> It sells before it dies.
        </h1>
        <p className="hero-sub">Every Montra launch gets the same tested check at two minutes. The few that pass are bought into a new composite, then sold within seconds of turning.</p>
        <div className="hero-cta">
          <Link to="/demo" className="btn btn-water">
            Check any coin
          </Link>
          <Link to="/moves" className="btn btn-ghost">
            Watch it live
          </Link>
        </div>
      </div>
      <div className="hero-strip mono" aria-live="polite">
        {state ? (
          <>
            <div className={`hs-mode hs-${state.mode}`}>
              <span className="dot-live" />
              <b>{modeWord(state)}</b>
              <span className="hs-sub">{modeLine(state)}</span>
            </div>
            <div>
              <span>Round</span>
              <b>{state.round}</b>
            </div>
            <div>
              <span>Holding</span>
              <b>
                {state.positions.length} of 5
              </b>
            </div>
            <div>
              <span>Recording</span>
              <b>{state.recording.length}</b>
            </div>
            <div className="hs-last">
              <span>Last check</span>
              {last ? (
                <b>
                  {last.symbol} <i className={last.pass ? 'water' : 'dust'}>{last.pass ? 'passed' : 'no'}</i>{' '}
                  <em>
                    {whyWords(last, state.rule.buyers, state.rule.maxPx, state.mode)} Checked {ago(last.at, now)}.
                  </em>
                </b>
              ) : (
                <b>
                  <em>None yet. The keeper started {ago(state.startedAt, now)}.</em>
                </b>
              )}
            </div>
          </>
        ) : s.status === 'loading' ? (
          <div className="hs-wait">Reading the keeper</div>
        ) : (
          <div className="hs-wait">{FEED_DOWN}</div>
        )}
      </div>
    </section>
  );
}

function Ticker() {
  const c = useChecks();
  const s = useFeedState();
  if (c.status !== 'ok' || !c.data.length) return null;
  const rule = s.status === 'ok' ? s.data.rule : RULE;
  const list = c.data.slice().sort((a, b) => b.at - a.at).slice(0, 24);
  const row = list.map((x, i) => (
    <span key={i} className={x.pass ? 'tk-pass' : ''}>
      <b>{x.symbol}</b> {x.buyers} buyers{x.px ? `, ${mult(x.px)}` : ''}, {x.pass ? 'passed' : 'no'}
    </span>
  ));
  return (
    <div className="ticker mono" aria-label="Latest two minute checks">
      <div className="ticker-run" style={{ animationDuration: `${Math.max(30, list.length * 4)}s` }}>
        {row}
        {row}
      </div>
      <span className="sr">The rule needs {rule.buyers} buyers.</span>
    </div>
  );
}

function Steps() {
  const s = useFeedState();
  const st = s.status === 'ok' ? s.data : undefined;
  const r = st?.rule || RULE;
  const k = st?.counts;
  const since = k ? `since the keeper started ${ago(k.since)}` : '';
  const n = (x: number, one: string, many: string) => `${num(x)} ${x === 1 ? one : many}`;
  const steps = [
    {
      time: '0:00',
      title: 'Watch every launch.',
      body: 'The keeper sees each new Montra coin the moment its pool opens. Dead or alive, every one is in the count.',
      live: k ? `${n(k.launches, 'launch', 'launches')} seen ${since}.` : '',
      art: 'watch',
    },
    {
      time: '0:40',
      title: 'Start recording the busy ones.',
      body: 'At forty seconds, a launch with twelve or more buyers gets its pool price written on chain, every few seconds. That record is what the vault checks a buy against later.',
      live: k ? `${num(k.recorded)} recorded ${since}. ${st!.recording.length} being recorded right now.` : '',
      art: 'record',
    },
    {
      time: '2:00',
      title: 'Check it at exactly two minutes.',
      body: `It needs at least ${r.buyers} different buyers, and its last price at most ${barX(r.maxPx)} its first trade. Real crowd, not yet pumped. Most launches fail here.`,
      live: k ? `${num(k.checked)} checked and ${num(k.passed)} passed, ${since}.` : '',
      art: 'check',
    },
    {
      time: '2:00',
      title: 'Buy into a new composite.',
      body: 'A pass spends one equal slot of the cash, up to five coins at once. On chain that opens a new Montra composite holding the cash and every coin, and the vault rolls into it in one transaction. The vault refuses the buy if the price is more than 10% off the recorded sixty second average.',
      live: st ? `Holding ${st.positions.length} of 5 now, in round ${st.round}. ${num(k!.bought)} bought ${since}.` : '',
      art: 'buy',
    },
    {
      time: 'then',
      title: 'Sell fast, before it dies.',
      body: `Whichever comes first: ${r.tp}x the buy price, half of it, ${pct(r.trail)} below the highest price since the buy, or ${dur(r.holdMs)}. The keeper sells within seconds, and every sale carries its own minimum price or the vault refuses it. That speed is the whole edge.`,
      live: k ? `${num(k.sold)} sold ${since}.` : '',
      art: 'sell',
    },
  ];
  return (
    <section className="section steps" id="how">
      <Kicker n="01">How it works</Kicker>
      <h2 className="display h2 narrow">One launch, from its first second to the sale.</h2>
      <FeedNote load={s}>{FEED_DOWN} The steps below still hold; their live counts come back with it.</FeedNote>
      <ol className="story">
        {steps.map((x, i) => (
          <Reveal as="div" key={x.title} className="story-step" threshold={0.35}>
            <div className="story-time display">{x.time}</div>
            <div className="story-body">
              <p className="story-n mono">Step {i + 1}</p>
              <h3 className="display">{x.title}</h3>
              <p>{x.body}</p>
              {x.live && (
                <p className="story-live mono">
                  <span className="dot-live" /> {x.live}
                </p>
              )}
            </div>
            <StepArt kind={x.art} />
          </Reveal>
        ))}
      </ol>
    </section>
  );
}

function StepArt({ kind }: { kind: string }) {
  if (kind === 'watch') return <BrandMark className="art art-mark" live />;
  if (kind === 'record')
    return (
      <svg className="art" viewBox="0 0 200 140" aria-hidden>
        {Array.from({ length: 12 }, (_, i) => (
          <circle key={i} cx={30 + (i % 6) * 28} cy={i < 6 ? 46 : 74} r={5} className="art-buyer" style={{ animationDelay: `${i * 0.12}s` }} />
        ))}
        <circle cx="30" cy="112" r="5" className="art-rec" />
        <text x="44" y="116" className="art-lbl">
          recording on chain
        </text>
      </svg>
    );
  if (kind === 'check')
    return (
      <svg className="art" viewBox="0 0 200 140" aria-hidden>
        {Array.from({ length: 50 }, (_, i) => {
          const a = (i / 50) * Math.PI * 2 - Math.PI / 2;
          return <line key={i} x1={70 + Math.cos(a) * 40} y1={70 + Math.sin(a) * 40} x2={70 + Math.cos(a) * 52} y2={70 + Math.sin(a) * 52} className="art-tick" style={{ animationDelay: `${i * 0.03}s` }} />;
        })}
        <text x="70" y="76" textAnchor="middle" className="art-big">
          50
        </text>
        <line x1="140" y1="120" x2="140" y2="20" className="art-line" />
        <line x1="132" y1="50" x2="170" y2="50" className="art-water-line" />
        <text x="174" y="54" className="art-lbl">
          1.5x
        </text>
        <rect x="134" y="70" width="12" height="50" className="art-bar" />
      </svg>
    );
  if (kind === 'buy')
    return (
      <svg className="art" viewBox="0 0 200 140" aria-hidden>
        {['cash', 'coin', 'coin', 'new'].map((k, i) => (
          <rect key={i} x="40" y={100 - i * 22} width="120" height="18" rx="2" className={`art-layer art-layer-${k}`} style={{ animationDelay: `${i * 0.25}s` }} />
        ))}
        <text x="100" y="113" textAnchor="middle" className="art-lbl art-lbl-in">
          cash
        </text>
        <text x="100" y="47" textAnchor="middle" className="art-lbl art-lbl-in">
          new coin
        </text>
      </svg>
    );
  return (
    <svg className="art" viewBox="0 0 200 140" aria-hidden>
      <path d="M10 110 L40 100 L60 80 L80 60 L100 34 L116 44 L128 40 L142 70 L170 104 L190 116" className="art-path" />
      <path d="M40 116 L60 101 L80 86 L100 68 L116 68 L128 68 L142 68" className="art-trail" />
      <circle cx="100" cy="34" r="4" className="art-peak" />
      <circle cx="142" cy="70" r="6" className="art-exit" />
      <text x="150" y="64" className="art-lbl">
        sold
      </text>
    </svg>
  );
}

function bar(m: number, lo: number, hi: number) {
  // position on a scale from 0.85x to 1.25x
  const f = (v: number) => Math.min(100, Math.max(0, ((v - 0.85) / 0.4) * 100));
  return { left: f(Math.min(1, m)), width: Math.abs(f(m) - f(1)), lo: f(lo), hi: f(hi), one: f(1) };
}

function fillName(f: string) {
  return f.split('(')[0].trim();
}

function Result() {
  const p = useProof();
  if (p.status === 'loading') return null;
  const wk = p.status === 'ok' ? p.data.weeks.find((w) => w.role === 'sealed test') : undefined;
  const keeper = wk?.rows.find((r) => /second/i.test(r.fill)) || wk?.rows[1];
  return (
    <section className="section result" id="result">
      <Kicker n="02">The honest result</Kicker>
      {!wk || !keeper ? (
        <p className="note">The research results are not published yet.</p>
      ) : (
        <>
          <div className="result-head">
            <h2 className="display h2">
              On a sealed week it never saw: <em>{gain(keeper.mean)}</em> per trade.
            </h2>
            <p className="lede">
              Tuned on two weeks of real Montra history, then run once on {wk.name.toLowerCase()}, {wk.dates}: {num(wk.launches)} launches, every one of them, dead coins included. That is with a keeper that reacts within
              seconds, after a 1% fee each way.
            </p>
          </div>
          <Reveal className="bars">
            <div className="bars-scale mono">
              <span style={{ left: '0%' }}>0.85x</span>
              <span style={{ left: `${bar(1, 1, 1).one}%` }}>1x, break even</span>
              <span style={{ left: '100%' }}>1.25x</span>
            </div>
            {wk.rows.map((r: ProofRow) => {
              const b = bar(r.mean, r.lo, r.hi);
              const best = r === keeper;
              return (
                <div key={r.fill} className={`bar-row${best ? ' is-best' : ''}`}>
                  <p className="bar-name">{fillName(r.fill)}</p>
                  <div className="bar-track">
                    <i className="bar-one" style={{ left: `${b.one}%` }} />
                    <i className="bar-range" style={{ left: `${b.lo}%`, width: `${b.hi - b.lo}%` }} />
                    <i className={`bar-fill ${r.mean >= 1 ? 'up' : 'down'}`} style={{ left: `${r.mean >= 1 ? b.one : b.left}%`, width: `${b.width}%` }} />
                  </div>
                  <p className="bar-val mono">
                    {mult(r.mean, 3)} <span>{gain(r.mean)} per trade</span>
                  </p>
                </div>
              );
            })}
            <p className="bars-key mono">Bar is the mean per trade. The faint band is the likely range around it.</p>
          </Reveal>
          <div className="truths">
            <p>
              <b className="mono">{mult(keeper.median, 3)}</b>
              The middle trade. Most trades lose a little.
            </p>
            <p>
              <b className="mono">{pct(keeper.wins)}</b>
              of trades won. A few runners carry the rest.
            </p>
            <p>
              <b className="mono">{num(keeper.trades)}</b>
              trades in the sealed week.
            </p>
          </div>
          <p className="verdict-line serif">{p.status === 'ok' && p.data.verdict}</p>
        </>
      )}
    </section>
  );
}

function Doors() {
  return (
    <section className="section doors">
      <Kicker n="03">See for yourself</Kicker>
      <div className="door-list">
        <Link to="/demo" className="door">
          <span className="mono">No wallet</span>
          <b className="display">Check any coin</b>
          <p>Replay the rule on any Montra coin's real trades, second by second.</p>
        </Link>
        <Link to="/moves" className="door">
          <span className="mono">Live</span>
          <b className="display">Watch it work</b>
          <p>Every two minute check and every buy and sale, with its transaction.</p>
        </Link>
        <Link to="/vault" className="door">
          <span className="mono">On chain</span>
          <b className="display">The vault</b>
          <p>What it holds now, how close each coin is to its exit, and your way out.</p>
        </Link>
        <Link to="/proof" className="door">
          <span className="mono">Research</span>
          <b className="display">The proof</b>
          <p>Three weeks of history, the sealed test, and everything that went wrong.</p>
        </Link>
      </div>
    </section>
  );
}

export default function Landing() {
  return (
    <>
      <Hero />
      <Ticker />
      <Steps />
      <Result />
      <Doors />
    </>
  );
}
