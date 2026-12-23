import { useEffect, useRef, useState } from 'react';
import HeroScene from '../components/HeroScene';
import { whyWords } from '../components/Live';
import { compositeUrl, useChecks, useFeedState, useNow, useProof, useRounds } from '../lib/data';
import { ago, bar as barX, dur, hype, mult, num, pct, tokenUrl, txUrl } from '../lib/format';
import { reveal, useComposites, useLatest, useLineage, useMontraStats } from '../lib/live';
import * as montra from '../lib/montra';
import type { ApiComposite, ApiLeg, ApiToken } from '../lib/montra';
import { checkEntry, RULE, type EntryCheck } from '../lib/rule';
import { Link } from '../lib/router';
import { useWallet } from '../lib/wallet';
import { short } from '../lib/format';

const Face = ({ t, size = 36 }: { t: { symbol: string; imageUrl?: string }; size?: number }) => (
  <span className="face" style={{ width: size, height: size }}>
    {t.imageUrl ? <img src={t.imageUrl} alt="" loading="lazy" /> : <b>{t.symbol.slice(0, 1)}</b>}
  </span>
);

function Hero() {
  const s = useFeedState();
  const r = useRounds();
  const launches = useLatest(50);
  const st = s.status === 'ok' ? s.data : undefined;
  const k = st?.counts;
  return (
    <section className="hero">
      <HeroScene launches={launches} state={st} rounds={r.status === 'ok' ? r.data : undefined} />
      <div className="hero-copy">
        <h1>One token that trades Montra launches for you.</h1>
        <p>Dowser checks every new launch at two minutes, buys the few with a real crowd and sells them fast. Put in HYPE, leave any time.</p>
        <div className="hero-cta">
          <Link to="/vault" className="btn btn-light btn-lg">
            Get DOWSER
          </Link>
          <Link to="/#how" className="link-light">
            How it works
          </Link>
        </div>
      </div>
      <p className="hero-live" aria-live="polite">
        <i className="dot" />
        {k ? `Live on Elysium. ${num(k.launches)} launches judged so far, ${num(k.passed)} passed.` : 'Live on Elysium.'}
      </p>
    </section>
  );
}

/** 01. The problem, with Montra's newest launches arriving live. */
function Problem() {
  const list = useLatest(50);
  const stats = useMontraStats();
  const now = useNow(1000);
  const rows = list.slice(0, 6);
  return (
    <section className="sec" ref={reveal}>
      <div className="wrap split">
        <div>
          <p className="kicker">01 · The problem</p>
          <h2>The good launches move in minutes. You find them in hours.</h2>
          <p className="body">
            {stats ? `${num(stats.launched24h)} coins launched on Montra in the last day.` : 'Hundreds of coins launch on Montra every day.'} The ones worth owning draw their crowd in the first two minutes, long before they reach
            anyone's timeline.
          </p>
          <p className="body">Nobody can watch every launch. A program can.</p>
        </div>
        <div className="feed" aria-label="The newest launches on Montra">
          <p className="feed-head">
            <i className="dot dot-blue" />
            Launching on Montra right now
          </p>
          <ul>
            {rows.map((t) => (
              <li key={t.address}>
                <Face t={t} />
                <a href={tokenUrl(t.address)} target="_blank" rel="noreferrer">
                  {t.symbol}
                </a>
                <span className="dim">{ago(t.launchedAt, now)}</span>
                <span className="feed-end">{t.swaps ? `${num(t.swaps)} ${t.swaps === 1 ? 'trade' : 'trades'}` : 'no trades yet'}</span>
              </li>
            ))}
            {!rows.length && <li className="dim">Reading Montra's newest launches.</li>}
          </ul>
        </div>
      </div>
    </section>
  );
}

/** 02. How it works: one line drawn down the page, one step lit at a time. */
function How() {
  const s = useFeedState();
  const c = useChecks();
  const st = s.status === 'ok' ? s.data : undefined;
  const r = st?.rule || RULE;
  const checks = c.status === 'ok' ? c.data.slice(0, 3) : [];
  const box = useRef<HTMLOListElement>(null);
  const [on, setOn] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const run = () => {
      const b = el.getBoundingClientRect();
      const mid = window.innerHeight * 0.58;
      el.style.setProperty('--p', String(Math.max(0, Math.min(1, (mid - b.top) / b.height))));
      let i = -1;
      el.querySelectorAll<HTMLElement>(':scope > li').forEach((li, n) => li.getBoundingClientRect().top < mid && (i = n));
      setOn(i);
    };
    run();
    window.addEventListener('scroll', run, { passive: true });
    window.addEventListener('resize', run);
    return () => {
      window.removeEventListener('scroll', run);
      window.removeEventListener('resize', run);
    };
  }, []);
  return (
    <section className="sec sec-tint" id="how">
      <div className="wrap">
        <p className="kicker">02 · How it works</p>
        <h2>You hold one token. It does the watching.</h2>
        <ol className="spine" ref={box}>
          <li className={on >= 0 ? 'lit' : ''}>
            <div className="spine-text">
              <h3>Put in HYPE, get DOWSER.</h3>
              <p>DOWSER is your share of everything the vault holds. No fee, no lock.</p>
            </div>
            <div className="spine-art art-swap" aria-hidden="true">
              <span className="chip">HYPE</span>
              <i className="arrow" />
              <span className="chip chip-blue">DOWSER</span>
            </div>
          </li>
          <li className={on >= 1 ? 'lit' : ''}>
            <div className="spine-text">
              <h3>It checks every launch at two minutes.</h3>
              <p>
                A launch is bought only with {r.buyers} or more different buyers and a price no higher than {barX(r.maxPx)} its first trade. A real crowd that has not pumped yet.
              </p>
            </div>
            <div className="spine-art art-checks">
              {checks.length ? (
                checks.map((x) => (
                  <p key={x.token + x.at} className={x.pass ? 'ok' : ''}>
                    <b>{x.symbol}</b>
                    <span>{whyWords(x, r.buyers, r.maxPx, st?.mode)}</span>
                  </p>
                ))
              ) : (
                <p>
                  <span>Its latest verdicts show here.</span>
                </p>
              )}
            </div>
          </li>
          <li className={on >= 2 ? 'lit' : ''}>
            <div className="spine-text">
              <h3>Every trade makes a new Montra composite.</h3>
              <p>The vault holds one composite: its cash plus the coins it owns. Each buy or sell opens a fresh one and moves everyone into it in a single transaction.</p>
            </div>
            <div className="spine-art art-rings" aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
          </li>
          <li className={on >= 3 ? 'lit' : ''}>
            <div className="spine-text">
              <h3>It sells fast. You leave when you like.</h3>
              <p>You take your share of the cash and of every coin, exactly as the vault holds them, even if Dowser stops.</p>
            </div>
            <div className="spine-art art-exits">
              <p>
                <b>{barX(r.tp)}</b> the buy price
              </p>
              <p>
                <b>Half</b> the buy price
              </p>
              <p>
                <b>{pct(r.trail)}</b> below its peak
              </p>
              <p>
                <b>{dur(r.holdMs)}</b> held
              </p>
            </div>
          </li>
        </ol>
      </div>
    </section>
  );
}

/** 03. A basket that moves: the lineage of real Montra composites. */
const TONES = ['#0a0e1e', '#8ea2ff', '#0a9d5b', '#f2a01f', '#b455e0'];

/** A round drawn as what it holds: cash in blue, each coin its own slice, sized by weight. */
function Donut({ legs }: { legs: ApiLeg[] }) {
  const R = 38;
  const C = 2 * Math.PI * R;
  const gap = legs.length > 1 ? 3 : 0;
  let off = 0;
  let k = 0;
  return (
    <svg className="donut" viewBox="0 0 96 96" aria-hidden="true">
      {legs.map((l) => {
        const len = (l.weightBps / 10000) * C;
        const dash = Math.max(1, len - gap);
        const el = (
          <circle
            key={l.address}
            cx="48"
            cy="48"
            r={R}
            fill="none"
            strokeWidth="13"
            stroke={l.kind === 'wrapped' ? 'var(--blue)' : TONES[k++ % TONES.length]}
            strokeDasharray={`${dash} ${C - dash}`}
            strokeDashoffset={-off}
            transform="rotate(-90 48 48)"
          />
        );
        off += len;
        return el;
      })}
    </svg>
  );
}

function holds(c: ApiComposite | undefined) {
  if (!c) return '';
  const coins = c.legs.filter((l) => l.kind !== 'wrapped');
  if (!coins.length) return 'All cash';
  const cash = c.legs.filter((l) => l.kind === 'wrapped').reduce((n, l) => n + l.weightBps, 0);
  return `${Math.round(cash / 100)}% cash, ${coins.map((l) => l.symbol).join(', ')}`;
}
const madeOn = (t: number) => new Date(t).toLocaleDateString('en', { month: 'short', day: 'numeric' });

/** 03. The lineage: every composite the vault has lived in, straight from Montra and the chain. */
function Lineage() {
  const s = useFeedState();
  const st = s.status === 'ok' ? s.data : undefined;
  const list = useLineage(st?.contracts.lineage, st?.round || 0);
  const info = useComposites(list);
  const total = st?.round || list?.length || 0;
  const first = list ? total - list.length + 1 : 1;
  return (
    <section className="sec" ref={reveal}>
      <div className="wrap">
        <p className="kicker">03 · Built on Montra composites</p>
        <h2>A composite is a fixed basket. Dowser makes one that moves.</h2>
        <p className="body body-wide">
          Each round below is a real composite, made by Montra's own factory. When the vault trades, it mints the next one and carries every holder across. Open any of them on Montra and redeem it yourself.
        </p>
        <div className="chain" role="list">
          {(list || []).map((a, i) => {
            const n = first + i;
            const cur = n === total;
            const c = info[a.toLowerCase()];
            return (
              <a key={a} role="listitem" className={`link ${cur ? 'cur' : 'old'}`} href={compositeUrl(a)} target="_blank" rel="noreferrer" style={{ transitionDelay: `${i * 90}ms` }}>
                {c ? <Donut legs={c.legs} /> : <i className="ring" />}
                <b>Round {n}</b>
                <span className="chain-what">{holds(c) || 'Reading from Montra'}</span>
                <span>{cur ? 'Holding the vault now' : c ? `Made ${madeOn(c.createdAt)}, retired` : 'Retired'}</span>
                <span className="chain-go">{c ? `${c.symbol} on Montra` : 'Open on Montra'}</span>
              </a>
            );
          })}
          {list && (
            <span className="link next" role="listitem">
              <i className="ring" />
              <b>Round {total + 1}</b>
              <span className="chain-what">Not made yet</span>
              <span>Opens on the next trade</span>
            </span>
          )}
          {!list && <p className="dim">Reading the rounds from the chain.</p>}
        </div>
        <p className="chain-key">
          <i style={{ background: 'var(--blue)' }} /> Cash
          <i style={{ background: TONES[0] }} /> Coins it bought, by weight
        </p>
      </div>
    </section>
  );
}

/** 04. Try it: judge a real launch the way the keeper does. */
function Try() {
  const [coins, setCoins] = useState<ApiToken[]>([]);
  const [pick, setPick] = useState<ApiToken | null>(null);
  const [res, setRes] = useState<EntryCheck | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'fail'>('idle');
  const [shown, setShown] = useState(0);
  useEffect(() => {
    montra.busiest().then((x) => setCoins(x.filter((t) => !t.quote || t.quote.native).slice(0, 5))).catch(() => {});
  }, []);
  const run = async (t: ApiToken) => {
    setPick(t);
    setRes(null);
    setShown(0);
    setState('busy');
    try {
      const trades = await montra.tradesUntil(t.address, t.launchedAt + RULE.checkMs);
      setRes(checkEntry(t.launchedAt, trades));
      setState('done');
      [1, 2, 3].forEach((n) => setTimeout(() => setShown(n), n * 520));
    } catch {
      setState('fail');
    }
  };
  // Nobody should arrive at an empty box: the first coin is judged as the section scrolls in.
  const box = useRef<HTMLDivElement>(null);
  const auto = useRef(false);
  useEffect(() => {
    const el = box.current;
    if (!el || !coins.length || auto.current) return;
    const io = new IntersectionObserver(
      (es) => {
        if (!es.some((e) => e.isIntersecting) || auto.current) return;
        auto.current = true;
        io.disconnect();
        run(coins[0]);
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [coins]);
  const px = res && res.firstPrice ? res.lastPrice / res.firstPrice : 0;
  const okBuyers = !!res && res.buyers >= RULE.buyers;
  const okPx = !!res && px > 0 && px <= RULE.maxPx;
  return (
    <section className="sec sec-tint" ref={reveal}>
      <div className="wrap split split-top">
        <div>
          <p className="kicker">04 · Try it</p>
          <h2>Pick a coin. See if Dowser would have bought it.</h2>
          <p className="body">This runs the real rule on the coin's real first two minutes. Nothing to connect.</p>
          <div className="picks">
            {coins.map((t) => (
              <button key={t.address} className={pick?.address === t.address ? 'on' : ''} onClick={() => run(t)} disabled={state === 'busy'}>
                <Face t={t} size={26} />
                {t.symbol}
              </button>
            ))}
          </div>
          <p className="small">
            <Link to="/demo">Check any other coin</Link>
          </p>
        </div>
        <div className="tryout" aria-live="polite" ref={box}>
          {state === 'idle' && <p className="tryout-wait">Choose one of today's busiest coins on Montra.</p>}
          {state === 'busy' && <p className="tryout-wait">Reading {pick?.symbol}'s first two minutes from Montra.</p>}
          {state === 'fail' && <p className="tryout-wait">Montra did not answer just now. Try another coin.</p>}
          {state === 'done' && res && pick && (
            <>
              <p className="tryout-goal">
                <Face t={pick} size={30} /> {pick.symbol}, two minutes after launch
              </p>
              <ul className="ticks">
                <li className={`${shown >= 1 ? 'show' : ''} ${okBuyers ? 'yes' : 'no'}`}>
                  <i />
                  <span>{RULE.buyers} or more different buyers</span>
                  <b>{num(res.buyers)}</b>
                </li>
                <li className={`${shown >= 2 ? 'show' : ''} ${okPx ? 'yes' : 'no'}`}>
                  <i />
                  <span>Price no higher than {barX(RULE.maxPx)} its first trade</span>
                  <b>{px ? mult(px) : 'no trades'}</b>
                </li>
              </ul>
              <p className={`stamp ${shown >= 3 ? 'show' : ''} ${res.pass ? 'yes' : 'no'}`}>{res.pass ? 'Passed. Dowser buys this.' : 'Skipped. Dowser leaves this alone.'}</p>
              {shown >= 3 && (
                <p className="small">
                  <Link to={`/demo?coin=${pick.address}`}>{res.pass ? 'See how the trade would have ended' : 'See the full check'}</Link>
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}

/** 05. The proof, on the brand colour. */
function Proof() {
  const p = useProof();
  const d = p.status === 'ok' ? p.data : undefined;
  const sealed = d?.weeks.find((w) => w.role === 'sealed test');
  const fast = sealed?.rows.find((x) => /seconds/i.test(x.fill)) || sealed?.rows[1];
  const quiet = d?.quiet;
  const launches = d ? d.weeks.reduce((a, w) => a + w.launches, 0) + (quiet?.launches || 0) : 0;
  return (
    <section className="sec sec-blue" ref={reveal}>
      <div className="wrap">
        <p className="kicker">05 · Proof</p>
        <h2>Tested on {launches ? num(launches) : 'every'} real launches before it touched money.</h2>
        <div className="figs">
          <div>
            <b>{fast ? `+${((fast.mean - 1) * 100).toFixed(1)}%` : ''}</b>
            <span>per trade on a sealed week the rule had never seen, with a keeper that reacts in seconds</span>
          </div>
          <div>
            <b>{quiet ? `${quiet.trades} trades` : ''}</b>
            <span>in last week's quiet market, each about flat. With no crowd to buy, it stays in cash</span>
          </div>
          <div>
            <b>69 tests</b>
            <span>on the contracts that hold the money, and a real buy and sell on mainnet</span>
          </div>
        </div>
        <p className="body body-wide on-blue">Most trades lose a little. The gain comes from a few runners, so this is a small edge, not a promise. Every run is published, the misses too.</p>
        <Link to="/proof" className="btn btn-light">
          Read every run
        </Link>
      </div>
    </section>
  );
}

function Safety() {
  const p = useProof();
  const exit = p.status === 'ok' ? p.data.exit : undefined;
  return (
    <section className="sec" ref={reveal}>
      <div className="wrap split split-top">
        <div>
          <p className="kicker">06 · Your money</p>
          <h2>What can and cannot happen to it.</h2>
        </div>
        <div className="rows">
          <details open>
            <summary>You can leave at any moment</summary>
            <p>
              Taking out sends you your share of the cash and of each coin, as they are. It needs no keeper and no permission.{' '}
              {exit && (
                <a href={txUrl(exit.tx)} target="_blank" rel="noreferrer">
                  See a real exit, made with no keeper involved
                </a>
              )}
            </p>
          </details>
          <details>
            <summary>The keeper can trade. It cannot withdraw</summary>
            <p>Only holders can take money out. Every buy is checked on chain against a price recorded over the last minute, so the keeper cannot overpay, and every sale carries a lowest price it will accept.</p>
          </details>
          <details>
            <summary>There is no fee and no lock</summary>
            <p>Dowser takes nothing. You pay Montra's normal trading fees inside each trade and the network's gas when you put in or take out.</p>
          </details>
          <details>
            <summary>You can still lose money</summary>
            <p>These are brand new meme coins and they can go to zero. The rule limits each coin to one slot in five and sells quickly, but it cannot make a bad week good.</p>
          </details>
        </div>
      </div>
    </section>
  );
}

function Start() {
  const w = useWallet();
  return (
    <section className="sec sec-tint" ref={reveal}>
      <div className="wrap">
        <p className="kicker">07 · Start</p>
        <h2>Three steps, about a minute.</h2>
        <ol className="start">
          <li>
            <b>1</b>
            <h3>Have HYPE on Elysium</h3>
            <p>
              Montra's bridge brings it over.{' '}
              <a href="https://montramarkets.xyz/bridge" target="_blank" rel="noreferrer">
                Open the bridge
              </a>
            </p>
          </li>
          <li>
            <b>2</b>
            <h3>Connect your wallet</h3>
            <p>
              {w.me ? (
                <span className="okline">Connected as {short(w.me)}</span>
              ) : (
                <button className="btn btn-sm" onClick={w.connect} disabled={w.busy}>
                  {w.busy ? 'Check your wallet' : 'Connect wallet'}
                </button>
              )}
            </p>
            {w.error && <p className="small warn">{w.error}</p>}
          </li>
          <li>
            <b>3</b>
            <h3>Put in any amount</h3>
            <p>
              You get DOWSER in the same transaction.{' '}
              <Link to="/vault">Open the vault</Link>
            </p>
          </li>
        </ol>
      </div>
    </section>
  );
}

function Faq() {
  const s = useFeedState();
  const st = s.status === 'ok' ? s.data : undefined;
  const qa: [string, string][] = [
    ['What is DOWSER?', 'One token that is your share of a vault. The vault holds cash and, when a launch passes the check, up to five coins. Its value follows what it holds.'],
    ['What does it buy?', `New Montra launches that reach ${RULE.buyers} different buyers in their first two minutes while the price is still within ${barX(RULE.maxPx)} of the first trade. Nothing else.`],
    ['How often does it trade?', 'Only when a launch passes. In a busy week that was more than ten times a day. In a quiet week it can be a handful of trades, and the vault waits in cash.'],
    ['Who decides?', 'One fixed rule, written in code. No person and no AI picks coins.'],
    ['Where does my money sit?', `In the vault contract on Elysium, inside a Montra composite${st ? ` (round ${st.round} right now)` : ''}. Only you can take your share out.`],
    ['What does it cost?', 'Nothing to Dowser. Trades inside the vault pay Montra\'s normal fees.'],
  ];
  return (
    <section className="sec" ref={reveal}>
      <div className="wrap split split-top">
        <div>
          <p className="kicker">Questions</p>
          <h2>Before you put money in.</h2>
        </div>
        <div className="rows">
          {qa.map(([q, a], i) => (
            <details key={q} open={i === 0}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function Now() {
  const s = useFeedState();
  const st = s.status === 'ok' ? s.data : undefined;
  const k = st?.counts;
  const items: [string, string][] = [
    ['Launches judged', k ? num(k.launches) : ''],
    ['Passed the check', k ? num(k.passed) : ''],
    ['In the vault', st ? hype(st.vault.navHype) : ''],
    ['Composites made', st ? num(st.round) : ''],
  ];
  return (
    <section className="now" aria-label="Right now">
      <div className="wrap now-in">
        {items.map(([l, v]) => (
          <p key={l}>
            <b>{v || ' '}</b>
            <span>{l}</span>
          </p>
        ))}
      </div>
    </section>
  );
}

function Close() {
  return (
    <section className="close">
      <div className="wrap">
        <h2>Let it watch the launches.</h2>
        <Link to="/vault" className="btn btn-light btn-lg">
          Get DOWSER
        </Link>
      </div>
    </section>
  );
}

export default function Landing() {
  return (
    <div className="home">
      <Hero />
      <Now />
      <Problem />
      <How />
      <Lineage />
      <Try />
      <Proof />
      <Safety />
      <Start />
      <Faq />
      <Close />
    </div>
  );
}
