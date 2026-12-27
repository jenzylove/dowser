import { useEffect, useRef, useState } from 'react';
import { CoinFace } from '../components/Coin';
import PathChart from '../components/PathChart';
import WhoBought, { useWho } from '../components/WhoBought';
import { Eyebrow } from '../components/Shell';
import { age, bar, dur, gain, mult, num, short, tokenUrl, when } from '../lib/format';
import * as montra from '../lib/montra';
import { checkEntry, replayExit, RULE, type EntryCheck, type Replay, type Trade } from '../lib/rule';

const reasonWord: Record<string, string> = {
  target: `it reached ${RULE.tp}x the buy price`,
  floor: 'it fell to half the buy price',
  trail: `it fell ${RULE.trail * 100}% from its high`,
  time: 'six hours passed',
};

type Run =
  | { status: 'idle' }
  | { status: 'young'; at: number }
  | { status: 'reading'; n: number }
  | { status: 'failed' }
  | { status: 'done'; trades: Trade[]; entry: EntryCheck; replay?: Replay; end: number; readAt: number };

function Gauge({ label, value, bar: line, fmt, fmtBar, good, max }: { label: string; value: number; bar: number; fmt: (x: number) => string; fmtBar?: (x: number) => string; good: boolean; max: number }) {
  const f = (x: number) => Math.min(100, (x / max) * 100);
  return (
    <div className={`gauge ${good ? 'is-good' : 'is-bad'}`}>
      <p className="gauge-lbl">{label}</p>
      <p className="gauge-val">{fmt(value)}</p>
      <div className="gauge-track">
        <i className="gauge-fill" style={{ width: `${f(value)}%` }} />
        <b className="gauge-bar" style={{ left: `${f(line)}%` }}>
        </b>
      </div>
      <p className="gauge-say">
        {good ? 'Passes' : 'Misses'} the bar of {(fmtBar || fmt)(line)}
      </p>
    </div>
  );
}

export default function Demo() {
  const [q, setQ] = useState('');
  const [list, setList] = useState<montra.ApiToken[] | null>(null);
  const [listErr, setListErr] = useState(false);
  const [pick, setPick] = useState<montra.ApiToken | null>(null);
  const [run, setRun] = useState<Run>({ status: 'idle' });
  const [linkErr, setLinkErr] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  // A link like /demo?coin=0x... opens with that coin already judged.
  useEffect(() => {
    let ac: AbortController | null = null;
    const load = () => {
      ac?.abort();
      const coin = new URLSearchParams(window.location.search).get('coin')?.trim();
      setLinkErr(false);
      if (!coin) return;
      if (!/^0x[0-9a-fA-F]{40}$/.test(coin)) {
        setLinkErr(true);
        return;
      }
      ac = new AbortController();
      const signal = ac.signal;
      montra
        .token(coin, signal)
        .then((t) => {
          if (t && t.address) setPick(t);
          else setLinkErr(true);
        })
        .catch((e) => {
          if ((e as Error).name !== 'AbortError') setLinkErr(true);
        });
    };
    load();
    window.addEventListener('popstate', load);
    window.addEventListener('dowser:route', load);
    return () => {
      ac?.abort();
      window.removeEventListener('popstate', load);
      window.removeEventListener('dowser:route', load);
    };
  }, []);

  useEffect(() => {
    const ac = new AbortController();
    const t = setTimeout(
      () => {
        setListErr(false);
        (q.trim() ? montra.search(q.trim(), ac.signal) : montra.busiest(ac.signal)).then(setList).catch((e) => {
          if ((e as Error).name !== 'AbortError') setListErr(true);
        });
      },
      q ? 280 : 0,
    );
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [q]);

  useEffect(() => {
    if (!pick) return;
    const ac = new AbortController();
    const now = Date.now();
    const T = pick.launchedAt + RULE.checkMs;
    if (now < T) {
      setRun({ status: 'young', at: T });
      return;
    }
    setRun({ status: 'reading', n: 0 });
    const until = Math.min(now, T + RULE.holdMs + 2 * 3600e3);
    montra
      .tradesUntil(pick.address, until, (n) => setRun({ status: 'reading', n }), ac.signal)
      .then((trades) => {
        const entry = checkEntry(pick.launchedAt, trades);
        const r = replayExit(pick.launchedAt, trades, now);
        const replay = entry.pass ? r : undefined;
        const end = replay?.exit
          ? Math.min(until, replay.exit.t + Math.max(10 * 60e3, (replay.exit.t - pick.launchedAt) * 0.2))
          : Math.min(until, T + RULE.holdMs);
        setRun({ status: 'done', trades, entry, replay, end, readAt: Date.now() });
      })
      .catch((e) => {
        if ((e as Error).name !== 'AbortError') setRun({ status: 'failed' });
      });
    if (window.innerWidth < 900) setTimeout(() => panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
    return () => ac.abort();
  }, [pick]);

  const hypeQuoted = !pick?.quote || pick.quote.native || pick.quote.symbol === 'HYPE';
  const who = useWho(pick?.address, pick?.launchedAt, pick?.creator, run.status === 'done' ? run.trades : undefined);

  return (
    <>
      <section className="wrap page-head">
        <Eyebrow>Check a coin</Eyebrow>
        <h1 className="h1">Put any Montra coin through the rule.</h1>
        <p className="lede">Pick a coin. This page reads all of its real trades from Montra and judges it at two minutes exactly as Dowser does. If it passes, it plays the sale out trade by trade. No wallet needed.</p>
      </section>
      <section className="wrap demo">
        <div className="demo-pick">
          <p className="demo-step">
            <span>1</span> Pick a coin
          </p>
          <label className="search">
            <span className="sr">Search Montra coins</span>
            <svg viewBox="0 0 24 24" aria-hidden>
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="M15.5 15.5 L21 21" />
            </svg>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, symbol or address" autoComplete="off" spellCheck={false} />
          </label>
          <p className="dim small">{q.trim() ? 'Matches, live from Montra' : 'Busiest right now, live from Montra'}</p>
          {linkErr && <p className="note">The coin in that link could not be loaded. Pick one from the list instead.</p>}
          {listErr && <p className="note">Montra's list could not be read just now. Try again in a minute.</p>}
          <ul className="pick-list">
            {list?.map((t) => (
              <li key={t.address}>
                <button className={pick?.address === t.address ? 'is-on' : ''} onClick={() => { setLinkErr(false); setPick(t); }}>
                  <CoinFace symbol={t.symbol} imageUrl={t.imageUrl} size={28} />
                  <span className="pick-sym">{t.symbol}</span>
                  <span className="pick-name">{t.name}</span>
                  <span className="pick-h dim">{age(t.launchedAt)} old</span>
                </button>
              </li>
            ))}
            {list && !list.length && <li className="dim">No coin matches that.</li>}
          </ul>
        </div>

        <div className="demo-panel" ref={panel}>
          {!pick ? (
            <div className="demo-empty">
              <p>Pick a coin to start.</p>
              <p className="dim">Its buyers, its price and the verdict show here.</p>
            </div>
          ) : (
            <article className="reading" key={pick.address}>
              <header className="reading-head">
                <CoinFace symbol={pick.symbol} imageUrl={pick.imageUrl} size={52} />
                <div>
                  <h2>{pick.symbol}</h2>
                  <p className="dim small">
                    {pick.name}, {short(pick.address)}, launched {when(pick.launchedAt)}.{' '}
                    <a href={tokenUrl(pick.address)} target="_blank" rel="noreferrer">
                      Montra page
                    </a>
                  </p>
                </div>
              </header>
              {!hypeQuoted && <p className="note">This coin trades against {pick.quote?.symbol}, not HYPE. Dowser only buys HYPE coins, so read this as context.</p>}

              {run.status === 'young' && <p className="verdict">This coin is not two minutes old yet. Its check lands at {when(run.at)}.</p>}
              {run.status === 'failed' && <p className="note">Montra's trades for this coin could not be read just now. Try again in a minute.</p>}
              {run.status === 'reading' && (
                <div className="reading-wait">
                  <span className="dot" />
                  <p>Reading every trade from launch{run.n ? `, ${num(run.n)} so far` : ''}</p>
                </div>
              )}

              {run.status === 'done' && (
                <>
                  <div className="demo-block">
                    <p className="demo-step">
                      <span>2</span> Two minutes after launch
                    </p>
                    <div className="gauges">
                      <Gauge label="Different buyers" value={run.entry.buyers} bar={RULE.buyers} fmt={(x) => num(x)} good={run.entry.buyers >= RULE.buyers} max={RULE.buyers * 2} />
                      <Gauge
                        label="Last price over first trade"
                        value={run.entry.firstPrice ? run.entry.lastPrice / run.entry.firstPrice : 0}
                        bar={RULE.maxPx}
                        fmt={(x) => mult(x)}
                        fmtBar={bar}
                        good={!!run.entry.firstPrice && run.entry.lastPrice / run.entry.firstPrice <= RULE.maxPx}
                        max={RULE.maxPx * 2}
                      />
                    </div>
                    <p className={`verdict ${run.entry.pass ? 'verdict-pass' : ''}`}>
                      {run.entry.pass
                        ? 'Passes. Dowser would buy it.'
                        : run.entry.reason === 'no trades'
                          ? 'No trades in its first two minutes. Dowser would skip it.'
                          : run.entry.buyers < RULE.buyers
                            ? `Skipped. Only ${run.entry.buyers} different buyers by two minutes. The rule wants ${RULE.buyers}.`
                            : `Skipped. It was already ${mult(run.entry.lastPrice / run.entry.firstPrice)} its first trade. The rule stops at ${bar(RULE.maxPx)}, so it was too late to buy.`}
                    </p>
                  </div>

                  <div className="demo-block">
                    <p className="demo-step">
                      <span>3</span> Who bought it at two minutes
                    </p>
                    <WhoBought {...who} />
                  </div>

                  <div className="demo-block">
                    <p className="demo-step">
                      <span>4</span> {run.entry.pass ? 'The sale' : 'What happened next, for context'}
                    </p>
                    {run.replay?.exit && (
                      <p className="result-big">
                        <b className={(run.replay.mult ?? 1) >= 1 ? 'up' : 'down'}>{mult(run.replay.mult)}</b>
                        <span>
                          Sold {dur(run.replay.exit.t - run.replay.entry!.t)} after the buy, because {reasonWord[run.replay.exit.reason]}. That is {gain(run.replay.mult)} before fees.
                        </span>
                      </p>
                    )}
                    {run.replay?.open && (
                      <p className="result-big">
                        <b>{mult(run.replay.mult)}</b>
                        <span>Still inside its six hours with no exit hit. This is where it stands now, before fees.</span>
                      </p>
                    )}
                    {run.replay?.noTrade && <p className="note">It passed, but nothing traded after two minutes, so there was nothing to buy.</p>}
                    <PathChart trades={run.trades} launchedAt={pick.launchedAt} rule={RULE} replay={run.replay} end={run.end} />
                    <p className="dim small">
                      A replay of this coin's real trades from Montra, {num(run.trades.length)} of them. Read{' '}
                      {when(run.readAt)}.
                    </p>
                  </div>
                </>
              )}
            </article>
          )}
        </div>
      </section>
    </>
  );
}
