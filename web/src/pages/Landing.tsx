import { useEffect, useRef, useState } from 'react';
import HeroScene from '../components/HeroScene';
import { useWho, whoLine } from '../components/WhoBought';
import { whyWords } from '../components/Live';
import { compositeUrl, useChecks, useFeedState, useNow, useProof, useRounds } from '../lib/data';
import { ago, bar as barX, dur, hype, listWords, mult, restWords, num, pct, tokenUrl, txUrl } from '../lib/format';
import { reveal, useComposites, useLatest, useLineage, useMontraStats } from '../lib/live';
import * as montra from '../lib/montra';
import type { ApiComposite, ApiLeg, ApiToken } from '../lib/montra';
import type { FeedState } from '../lib/types';
import { checkEntry, RULE, type EntryCheck, type Trade } from '../lib/rule';
import { Link, useRoute } from '../lib/router';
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
  const c = useChecks();
  const launches = useLatest(50);
  const st = s.status === 'ok' ? s.data : undefined;
  return (
    <section className="hero">
      <HeroScene launches={launches} state={st} rounds={r.status === 'ok' ? r.data : undefined} checks={c.status === 'ok' ? c.data : undefined} />
      <div className="hero-copy">
        <h1>A Montra composite that rebuilds itself.</h1>
        <p>Dowser holds one Montra composite and changes it by rule. When a launch draws a real crowd in its first two minutes, Dowser opens a new composite with that coin inside and moves every holder across in one transaction. Put in HYPE, leave any time.</p>
        <div className="hero-cta">
          <Link to="/vault" className="btn btn-light btn-lg">
            Get DOWSER
          </Link>
          <Link to="/#composite" className="link-light">
            See every composite it made
          </Link>
        </div>
      </div>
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
          <p className="kicker">02 · Why launches</p>
          <h2>The good launches move in minutes. You find them in hours.</h2>
          <p className="body">
            {stats ? `${num(stats.launched24h)} coins launched on Montra in the last day.` : 'Hundreds of coins launch on Montra every day.'} The ones worth owning draw their crowd in the first two minutes, long before they reach
            anyone's timeline.
          </p>
          <p className="body">Nobody can watch every launch. Dowser watches all of them, day and night.</p>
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
/** A vertical run of steps: the line draws down the page and each step lights as it reaches the middle of the screen. */
function useSpine(dep: unknown = 0): [React.RefObject<HTMLOListElement>, number] {
  const box = useRef<HTMLOListElement>(null);
  const [on, setOn] = useState(-1);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const run = () => {
      const b = el.getBoundingClientRect();
      const mid = window.innerHeight * 0.62;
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
  }, [dep]);
  return [box, on];
}

function How() {
  const s = useFeedState();
  const c = useChecks();
  const st = s.status === 'ok' ? s.data : undefined;
  const rw = restWords(st);
  const r = st?.rule || RULE;
  const checks = c.status === 'ok' ? c.data.slice(0, 3) : [];
  const rr = useRounds();
  const boughtSet = new Set((rr.status === 'ok' ? rr.data : []).filter((x) => x.kind === 'buy').map((x) => x.token.toLowerCase()));
  const [box, on] = useSpine();
  return (
    <section className="sec sec-tint" id="how">
      <div className="wrap">
        <p className="kicker">03 · How it works</p>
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
                    <span>{whyWords(x, r.buyers, r.maxPx, boughtSet.has(x.token.toLowerCase()))}</span>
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
              <p>
                {rw
                  ? `The vault holds one composite: cash, ${rw.names} (Montra's own ${rw.many ? 'baskets' : 'basket'}) and the coins it owns. Each trade opens a fresh one and moves everyone into it in a single transaction.`
                  : 'The vault holds one composite: its cash plus the coins it owns. Each buy or sell opens a fresh one and moves everyone into it in a single transaction.'}
              </p>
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
              <p>You take your share of everything the vault holds, exactly as it holds it, even if Dowser stops.</p>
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

// Montra's own composites the vault can rest in
const RESTS: Record<string, string> = { BEDROCK: 'Bedrock', ELON: 'Elon', MEGACAP: 'Megacap', COMPUTE: 'Compute' };
const isBedrock = (l: ApiLeg) => l.symbol in RESTS;
function holds(c: ApiComposite | undefined) {
  if (!c) return '';
  const coins = c.legs.filter((l) => l.kind !== 'wrapped');
  if (!coins.length) return 'All cash';
  const cash = c.legs.filter((l) => l.kind === 'wrapped').reduce((n, l) => n + l.weightBps, 0);
  // read from the chain while Montra's API is down: the coins, without weights
  if (!c.legs.some((l) => l.weightBps > 0)) {
    const names = coins.map((l) => (isBedrock(l) ? RESTS[l.symbol] : l.symbol));
    return listWords(c.legs.some((l) => l.kind === 'wrapped') ? ['Cash', ...names] : names);
  }
  return `${Math.round(cash / 100)}% cash, ${coins.map((l) => (isBedrock(l) ? `${Math.round(l.weightBps / 100)}% ${RESTS[l.symbol]}` : l.symbol)).join(', ')}`;
}
/** What the trade behind a composite was, read from what it holds against the one before. */
function stepName(c?: ApiComposite, before?: ApiComposite, first = false, test = false): string {
  // rounds two and three were one test trade run by hand before the bot went live
  if (test) {
    const s = stepName(c, before, first);
    return `Test trade: ${s.charAt(0).toLowerCase()}${s.slice(1)}`;
  }
  if (!c) return 'A new composite';
  const coins = (x: ApiComposite) => x.legs.filter((l) => l.kind !== 'wrapped').map((l) => l.symbol);
  const now = coins(c);
  if (!before) return first ? (now.length ? `Started with ${now.join(', ')}` : 'Started in cash') : c.symbol;
  const was = coins(before);
  const bought = now.filter((x) => !was.includes(x));
  const sold = was.filter((x) => !now.includes(x));
  // moving resting money into Montra's own basket is not a coin buy
  const rests = Object.keys(RESTS).filter((k) => now.includes(k)).map((k) => RESTS[k]);
  if (bought.length && bought.every((x) => x in RESTS) && !sold.length) return `Rested in ${listWords(rests)}`;
  if (!bought.length && !sold.length && rests.length > 1) return 'Set the baskets back to equal parts';
  if (sold.length === 1 && sold[0] in RESTS && !bought.length) return `Left ${RESTS[sold[0]]}`;
  if (bought.length && sold.length) return `Sold ${sold.join(', ')}, bought ${bought.join(', ')}`;
  if (bought.length) return `Bought ${bought.join(', ')}`;
  if (sold.length) return `Sold ${sold.join(', ')}`;
  return c.symbol;
}
const madeOn = (t: number) => new Date(t).toLocaleDateString('en', { month: 'short', day: 'numeric' });

/** 03. The lineage: every composite the vault has lived in, straight from Montra and the chain. */
function Lineage() {
  const s = useFeedState();
  const st = s.status === 'ok' ? s.data : undefined;
  const rw = restWords(st);
  const list = useLineage(st?.contracts.lineage, st?.round || 0);
  const info = useComposites(list);
  const [box, on] = useSpine(list?.length || 0);
  const total = st?.round || list?.length || 0;
  const first = list ? total - list.length + 1 : 1;
  return (
    <section className="sec" id="composite" ref={reveal}>
      <div className="wrap">
        <p className="kicker">01 · The composite</p>
        <h2>A composite is a fixed basket. Dowser makes one that moves.</h2>
        <p className="body body-wide">
          Every trade Dowser makes opens a new composite from Montra's own factory and carries every holder across in the same transaction. Each one below is real. Open it on Montra and redeem it yourself.
        </p>
        <ol className="roll-steps">
          <li>
            <b>Montra's factory makes the next composite</b>
            <span>with what the vault will hold after the trade.</span>
          </li>
          <li>
            <b>The vault swaps and moves in</b>
            <span>its cash, its coins and every holder's share, together.</span>
          </li>
          <li>
            <b>The lineage records it on chain</b>
            <span>so every state the vault has been in can be opened and checked.</span>
          </li>
        </ol>
        <p className="small dim">All three happen in one transaction. If any part fails, nothing moves.</p>
        {rw && (
          <p className="body body-wide">
            Between launches, part of the vault rests in {rw.names}, Montra's own {rw.many ? 'baskets, in equal parts' : 'basket'}. So the composite Dowser holds is a basket of baskets, and it changes itself by rule.
          </p>
        )}
        {st?.rotation && <Rotation r={st.rotation} held={st.reserve?.token} />}
        <ol className="spine spine-rounds" ref={box}>
          {(list || []).map((a, i) => {
            const n = first + i;
            const cur = n === total;
            const c = info[a.toLowerCase()];
            const before = i > 0 ? info[list![i - 1].toLowerCase()] : undefined;
            return (
              <li key={a} className={`${on >= i ? 'lit' : ''} ${cur ? 'cur' : 'old'}`}>
                <div className="spine-text">
                  <h3>
                    {stepName(c, before, n === 1, n === 2 || n === 3)}
                    {cur && <em>holding the vault now</em>}
                  </h3>
                  <p>
                    {c ? `${holds(c)}.${c.createdAt ? ` Made ${madeOn(c.createdAt)}` : ''}${cur ? (c.createdAt ? '.' : '') : `${c.createdAt ? ',' : ''} ${c.createdAt ? 'then retired' : 'Retired'} when the vault moved on.`}` : 'Reading this one from the chain.'}
                  </p>
                  <a href={compositeUrl(a)} target="_blank" rel="noreferrer">
                    {c ? `Open ${c.symbol} on Montra` : 'Open on Montra'}
                  </a>
                </div>
                <div className="spine-art" aria-hidden="true">
                  {c && c.legs.some((l) => l.weightBps > 0) ? <Donut legs={c.legs} /> : <i className="ring" />}
                </div>
              </li>
            );
          })}
          {list && (
            <li className={`next ${on >= list.length ? 'lit' : ''}`}>
              <div className="spine-text">
                <h3>The next trade</h3>
                <p>Its composite opens the moment Dowser buys or sells.</p>
              </div>
              <div className="spine-art" aria-hidden="true">
                <i className="ring" />
              </div>
            </li>
          )}
        </ol>
        {!list && <p className="dim">Reading the composites from the chain.</p>}
        <p className="chain-key">
          <i style={{ background: 'var(--blue)' }} /> Cash
          <i style={{ background: TONES[0] }} /> Coins it bought, by weight
        </p>
      </div>
    </section>
  );
}

/** Where resting money sits among Montra's own composites, and why. */
export function Rotation({ r, held }: { r: NonNullable<FeedState['rotation']>; held?: string }) {
  const now = useNow(60_000);
  return (
    <div className="rot">
      <p className="rot-head">
        <b>Which basket, and why.</b> Once a day Dowser compares Montra's own composites. A composite's pool can trade above or below what its basket really holds, and Montra publishes both. Resting money sits in the healthy one whose pool is cheapest against its basket, and moves only when another is at least one point cheaper, so the move pays for its cost.
      </p>
      <ul className="rot-list">
        {r.candidates.map((c) => (
          <li key={c.asset} className={`${c.asset === (held || r.target) ? 'on' : ''} ${c.healthy ? '' : 'out'}`}>
            <a href={compositeUrl(c.asset)} target="_blank" rel="noreferrer">
              {c.name}
            </a>
            <b>{c.premiumBps === null ? 'n/a' : `${c.premiumBps >= 0 ? '+' : ''}${(c.premiumBps / 100).toFixed(2)}%`}</b>
            <span>{c.asset === (held || r.target) ? 'Held now' : c.healthy ? c.why.replace(/^pool/, 'Pool') : `Left out: ${c.why}`}</span>
          </li>
        ))}
      </ul>
      <p className="small dim">
        Every look and every move is published with its reason.{' '}
        <a href="https://github.com/jenzylove/dowser/blob/main/docs/spikes/rotation.md" target="_blank" rel="noreferrer">
          How it was chosen
        </a>
      </p>
      {r.lastWhy && (
        <p className="small dim">
          Last look {r.lastLook ? ago(r.lastLook, now) : ''}: {r.lastWhy} Next look in {dur(Math.max(0, r.nextLook - now))}.
        </p>
      )}
    </div>
  );
}

/** 04. Try it: judge a real launch the way the bot does. */
function Try() {
  const [coins, setCoins] = useState<ApiToken[]>([]);
  const [pick, setPick] = useState<ApiToken | null>(null);
  const [res, setRes] = useState<EntryCheck | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'fail'>('idle');
  const [shown, setShown] = useState(0);
  const [tradesOf, setTradesOf] = useState<{ token: string; trades: Trade[] } | null>(null);
  // The last launch that passed the live check leads, then today's busiest coins.
  const checks = useChecks();
  const ready = checks.status !== 'loading';
  const won = checks.status === 'ok' ? checks.data.filter((x) => x.pass).sort((a, b) => b.at - a.at)[0]?.token : undefined;
  useEffect(() => {
    if (!ready) return;
    let live = true;
    Promise.all([montra.busiest().catch(() => [] as ApiToken[]), won ? montra.token(won).catch(() => null) : Promise.resolve(null)]).then(([busy, first]) => {
      if (!live) return;
      const rest = busy.filter((t) => (!t.quote || t.quote.native) && t.address.toLowerCase() !== won?.toLowerCase());
      setCoins(first ? [first, ...rest.slice(0, 4)] : rest.slice(0, 5));
    });
    return () => {
      live = false;
    };
  }, [ready, won]);
  // Each coin is read once and kept, so a second look is instant.
  const cache = useRef(new Map<string, Promise<EntryCheck>>());
  const tradesBy = useRef(new Map<string, Trade[]>());
  const load = (t: ApiToken) => {
    let p = cache.current.get(t.address);
    if (!p) {
      p = montra.tradesUntil(t.address, t.launchedAt + RULE.checkMs).then((trades) => {
        tradesBy.current.set(t.address, trades);
        return checkEntry(t.launchedAt, trades);
      });
      p.catch(() => cache.current.delete(t.address));
      cache.current.set(t.address, p);
    }
    return p;
  };
  const turn = useRef(0);
  const run = async (t: ApiToken) => {
    const mine = ++turn.current;
    setPick(t);
    setRes(null);
    setShown(0);
    setState('busy');
    try {
      const r = await load(t);
      if (mine !== turn.current) return;
      setTradesOf({ token: t.address, trades: tradesBy.current.get(t.address) || [] });
      setRes(r);
      setState('done');
      [1, 2, 3].forEach((n) => setTimeout(() => mine === turn.current && setShown(n), n * 420));
    } catch {
      if (mine === turn.current) setState('fail');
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
        // Read the other coins in the background, one at a time, so a tap answers at once.
        coins.slice(1).reduce((q, t) => q.then(() => load(t).then(() => {}, () => {})), Promise.resolve());
      },
      { rootMargin: '900px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [coins]);
  const who = useWho(tradesOf?.token, pick?.launchedAt, pick?.creator, tradesOf && pick && tradesOf.token === pick.address ? tradesOf.trades : undefined);
  const px = res && res.firstPrice ? res.lastPrice / res.firstPrice : 0;
  const okBuyers = !!res && res.buyers >= RULE.buyers;
  const okPx = !!res && px > 0 && px <= RULE.maxPx;
  const times = (x: number) => (x >= 10 ? Math.round(x).toLocaleString('en-US') : x.toFixed(1));
  const sym = pick?.symbol || '';
  const ppl = (n: number) => `${num(n)} different ${n === 1 ? 'person' : 'people'}`;
  const crowd = !res
    ? ''
    : res.buyers === 0
      ? `Nobody bought ${sym} in its first two minutes. Dowser needs at least ${RULE.buyers} different buyers.`
      : okBuyers
        ? `${ppl(res.buyers)} bought ${sym} in its first two minutes. Dowser needs at least ${RULE.buyers}.`
        : `Only ${ppl(res.buyers)} bought ${sym} in its first two minutes. Dowser needs at least ${RULE.buyers}.`;
  const early = !res
    ? ''
    : !px
      ? 'Nobody had traded it, so there was no price to judge.'
      : px > RULE.maxPx
        ? `In those two minutes the price had already climbed to ${times(px)} times the launch price. Dowser only buys while it is still under ${RULE.maxPx} times.`
        : px < 1
          ? 'At two minutes the price was still under the launch price, so the run had not started.'
          : `At two minutes the price was ${times(px)} times the launch price, under Dowser's limit of ${RULE.maxPx} times.`;
  const why = !res
    ? ''
    : res.pass
      ? 'The crowd had arrived and the price had not moved yet. That is exactly when Dowser buys.'
      : okBuyers
        ? `${sym} made its run inside its first two minutes, before the check. Buying at ${times(px)} times the launch price means paying the people who got in first. Dowser buys before the run, never after it.`
        : okPx
          ? 'Too few people were buying. Without a real crowd there is nobody to sell to later, so Dowser waits for the next launch.'
          : 'Few people were buying and the price had already jumped. Dowser waits for the next launch.';
  return (
    <section className="sec sec-tint" ref={reveal}>
      <div className="wrap split split-top">
        <div>
          <p className="kicker">04 · Try it</p>
          <h2>Pick a coin. See if Dowser would have bought it.</h2>
          <p className="body">Dowser does not chase coins that have already run. It wants the launch where the crowd has arrived and the price has not moved yet. Tap a coin and see how Dowser judged it. No wallet needed.</p>
          <div className="picks">
            {coins.map((t) => (
              <button key={t.address} className={pick?.address === t.address ? 'on' : ''} onClick={() => run(t)}>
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
          {state === 'busy' && (
            <p className="tryout-wait">
              <i className="spin" />
              Reading every trade from {sym}'s first two minutes.
            </p>
          )}
          {state === 'fail' && <p className="tryout-wait">Montra did not answer just now. Try another coin.</p>}
          {state === 'done' && res && pick && (
            <>
              <p className="tryout-goal">
                <Face t={pick} size={34} />
                <span>
                  <b>{pick.symbol}</b>
                  <em>Checked once, two minutes after it launched. Dowser buys only if both answers are yes.</em>
                </span>
              </p>
              <ul className="ticks">
                <li className={`${shown >= 1 ? 'show' : ''} ${okBuyers ? 'yes' : 'no'}`}>
                  <span className="q">Had a real crowd bought it by two minutes?</span>
                  <b>{okBuyers ? 'Yes' : 'No'}</b>
                  <span className="a">{crowd}</span>
                </li>
                <li className={`${shown >= 2 ? 'show' : ''} ${okPx ? 'yes' : 'no'}`}>
                  <span className="q">Was the price still near the launch price?</span>
                  <b>{okPx ? 'Yes' : 'No'}</b>
                  <span className="a">{early}</span>
                </li>
              </ul>
              <div className={`stamp ${shown >= 3 ? 'show' : ''} ${res.pass ? 'yes' : 'no'}`}>
                <p>{res.pass ? `Dowser would have bought ${pick.symbol}.` : `Dowser would not have bought ${pick.symbol}.`}</p>
                <span>{why}</span>
              </div>
              {shown >= 3 && who.who && <p className="small dim">{whoLine(who.who)}</p>}
              {shown >= 3 && (
                <p className="small">
                  <Link to={`/demo?coin=${pick.address}`}>{res.pass ? `See how the ${pick.symbol} trade would have ended` : `See ${pick.symbol} trade by trade`}</Link>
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
  const launches = d ? d.weeks.reduce((a, w) => a + w.launches, 0) : 0; // the three weeks shown, nothing else
  return (
    <section className="sec sec-blue" ref={reveal}>
      <div className="wrap">
        <p className="kicker">05 · Proof</p>
        <h2>Tested on {launches ? num(launches) : 'every'} real launches before it touched money.</h2>
        <div className="figs">
          <div>
            <b>{fast ? `+${((fast.mean - 1) * 100).toFixed(1)}%` : ''}</b>
            <span>per trade on a sealed week the rule had never seen, with a bot that reacts in seconds</span>
          </div>
          <div>
            <b>{fast ? `${fast.trades} trades` : ''}</b>
            <span>made by the rule in that week, each one replayed on the coin's real trades</span>
          </div>
          <div>
            <b>69 tests</b>
            <span>on the contracts that hold the money, and a real buy and sell on mainnet</span>
          </div>
        </div>
        <p className="body body-wide on-blue">Every run is published with its method and its numbers, so you can check the work yourself.</p>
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
          <h2>Your money stays yours.</h2>
        </div>
        <div className="keep">
          <div>
            <h3>Leave any time</h3>
            <p>
              Take out whenever you like. You get your share of everything the vault holds in one transaction.{' '}
              {exit && (
                <a href={txUrl(exit.tx)} target="_blank" rel="noreferrer">
                  See a real exit
                </a>
              )}
            </p>
          </div>
          <div>
            <h3>Only you can withdraw</h3>
            <p>The bot has no way to withdraw, pause, upgrade or charge a fee. Only the holder of DOWSER can take money out, at any time.</p>
          </div>
          <div>
            <h3>No fee, no lock</h3>
            <p>Dowser takes nothing. You pay Montra's normal trading fee and the network's gas, and that is all.</p>
          </div>
        </div>
      </div>
    </section>
  );
}

function Start() {
  const w = useWallet();
  const [box, on] = useSpine();
  return (
    <section className="sec sec-tint" ref={reveal}>
      <div className="wrap">
        <p className="kicker">07 · Start</p>
        <h2>Three steps, about a minute.</h2>
        <ol className="spine spine-solo" ref={box}>
          <li className={on >= 0 ? 'lit' : ''}>
            <div className="spine-text">
              <h3>Have HYPE on Elysium.</h3>
              <p>
                Montra's bridge brings it over from HyperEVM.{' '}
                <a href="https://montramarkets.xyz/bridge" target="_blank" rel="noreferrer">
                  Open the bridge
                </a>
              </p>
            </div>
          </li>
          <li className={on >= 1 ? 'lit' : ''}>
            <div className="spine-text">
              <h3>Connect your wallet.</h3>
              {w.me ? <p className="okline">Connected as {short(w.me)}</p> : <p>Any wallet that works on Elysium, such as Rabby or MetaMask.</p>}
            </div>
          </li>
          <li className={on >= 2 ? 'lit' : ''}>
            <div className="spine-text">
              <h3>Put in any amount.</h3>
              <p>
                You get DOWSER in the same transaction, and it starts working for you at once.{' '}
                <Link to="/vault">Open the vault</Link>
              </p>
            </div>
          </li>
        </ol>
      </div>
    </section>
  );
}

function Faq() {
  const s = useFeedState();
  const st = s.status === 'ok' ? s.data : undefined;
  const rw = restWords(st);
  const qa: [string, string][] = [
    ['What is DOWSER?', rw ? `One token that is your share of a vault. The vault holds cash, ${rw.names} (Montra's own ${rw.many ? 'baskets' : 'basket'}) and, when a launch passes the check, up to five coins. Its value follows what it holds.` : 'One token that is your share of a vault. The vault holds cash and, when a launch passes the check, up to five coins. Its value follows what it holds.'],
    ['How many DOWSER are there?', 'Only as many as people have bought. New DOWSER is made when someone puts HYPE in, at the vault\'s value that minute, and it is burned when they take out. Nobody can print more, so your share is never watered down.'],
    ['What does it buy?', `New Montra launches that reach ${RULE.buyers} different buyers in their first two minutes while the price is still within ${barX(RULE.maxPx)} of the first trade. Nothing else.`],
    ['How often does it trade?', 'Every time a launch passes the check. In the busiest test week that was more than ten times a day. ' + (rw ? `Between launches, part of your money rests in ${rw.names}, Montra's own ${rw.many ? 'baskets, in equal parts' : 'basket'}, and the rest waits in cash.` : 'When nothing is worth buying, your money waits in cash.')],
    ['Why does resting money sit in Montra\'s baskets?', 'So DOWSER stays a basket of baskets between launches. 60% waits in cash for the next buy, and 40% sits in Bedrock, Elon, Megacap and Compute, Montra\'s own composites, so it follows Montra\'s market as well as HYPE. Equal parts won a test written down before it ran: of five ways to rest, it kept the most value and had the smallest worst drop, 5.8% against 16.7% for Bedrock alone.'],
    ['Who decides?', 'One fixed rule, written in code. No person and no AI picks coins.'],
    ['Where does my money sit?', 'In the vault contract on Elysium, inside a Montra composite. Only you can take your share out.'],
    ['What does it cost?', 'Nothing to Dowser. Trades inside the vault pay Montra\'s normal fees.'],
  ];
  return (
    <section className="sec" ref={reveal}>
      <div className="wrap split split-top">
        <div>
          <p className="kicker">Questions</p>
          <h2>Quick answers.</h2>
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
    ['Montra composites made', st ? num(st.round) : ''],
    ['Holding the vault now', st ? `DWSR${st.round}` : ''],
    ['In the vault now', st ? hype(st.vault.navHype) : ''],
    ['Launches watched', k ? num(k.launches) : ''],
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
  const w = useWallet();
  const { go } = useRoute();
  const join = async () => {
    if (await w.connect()) go('/vault');
  };
  return (
    <section className="close">
      <div className="wrap">
        <h2>Let it watch the launches.</h2>
        {w.me ? (
          <Link to="/vault" className="btn btn-light btn-lg">
            Put in HYPE
          </Link>
        ) : (
          <button className="btn btn-light btn-lg" onClick={join} disabled={w.busy}>
            {w.busy ? 'Check your wallet' : 'Connect wallet'}
          </button>
        )}
        {!w.me && w.error && <p className="close-note">{w.error}</p>}
      </div>
    </section>
  );
}

export default function Landing() {
  return (
    <div className="home">
      <Hero />
      <Now />
      <Lineage />
      <Problem />
      <How />
      <Try />
      <Proof />
      <Safety />
      <Start />
      <Faq />
      <Close />
    </div>
  );
}
