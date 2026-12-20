import { useEffect, useMemo, useRef, useState } from 'react';
import { CoinFace } from '../components/Coin';
import { Kicker, Note } from '../components/Shell';
import { useProof, useState_ } from '../lib/data';
import { age, ago, change, compact, num, pct, short, tokenUrl, when } from '../lib/format';
import * as montra from '../lib/montra';
import type { Evidence } from '../lib/types';

function EvList({ e }: { e: Evidence }) {
  const rows: [string, string][] = [];
  if (e.holders !== undefined) rows.push(['Holders', num(e.holders)]);
  if (e.buyers6h !== undefined) rows.push(['New buyers, 6 h', num(e.buyers6h)]);
  if (e.finders !== undefined) rows.push(['Finders holding', num(e.finders)]);
  if (e.snipersShare !== undefined) rows.push(['Snipers share', pct(e.snipersShare)]);
  if (e.bundleShare !== undefined) rows.push(['Bundle share', pct(e.bundleShare)]);
  if (e.top10Share !== undefined) rows.push(['Top 10 hold', pct(e.top10Share)]);
  if (e.creatorSoldFrac !== undefined) rows.push(['Creator sold', pct(e.creatorSoldFrac)]);
  if (e.mcapHype !== undefined) rows.push(['Market cap', `${num(e.mcapHype)} HYPE`]);
  if (e.changeSinceEntry !== undefined) rows.push(['Since entry', change(e.changeSinceEntry)]);
  return (
    <dl className="ev mono">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function Demo() {
  const s = useState_();
  const p = useProof();
  const state = s.status === 'ok' ? s.data : undefined;
  const params = p.status === 'ok' ? p.data[0]?.params : undefined;
  const [q, setQ] = useState('');
  const [list, setList] = useState<montra.ApiToken[] | null>(null);
  const [listErr, setListErr] = useState(false);
  const [pick, setPick] = useState<montra.ApiToken | null>(null);
  const [top, setTop] = useState<{ pct: number; creator: number } | null>(null);
  const [topErr, setTopErr] = useState(false);
  const [readAt, setReadAt] = useState(0);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const ac = new AbortController();
    const t = setTimeout(() => {
      setListErr(false);
      (q.trim() ? montra.search(q.trim(), ac.signal) : montra.topVolume(ac.signal))
        .then(setList)
        .catch((e) => {
          if ((e as Error).name !== 'AbortError') setListErr(true);
        });
    }, q ? 280 : 0);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [q]);

  useEffect(() => {
    if (!pick) return;
    const ac = new AbortController();
    setTop(null);
    setTopErr(false);
    montra
      .holders(pick.address, ac.signal)
      .then((h) => {
        setTop({ pct: h.slice(0, 10).reduce((a, x) => a + x.pct, 0) / 100, creator: h.filter((x) => x.isCreator).reduce((a, x) => a + x.pct, 0) / 100 });
        setReadAt(Date.now());
      })
      .catch((e) => {
        if ((e as Error).name !== 'AbortError') setTopErr(true);
      });
    setReadAt(Date.now());
    if (window.innerWidth < 900) setTimeout(() => panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
    return () => ac.abort();
  }, [pick]);

  const engine = useMemo(() => {
    if (!pick || !state) return null;
    const a = pick.address.toLowerCase();
    const inB = state.basket.find((c) => c.address.toLowerCase() === a);
    if (inB) return { kind: 'basket' as const, coin: inB };
    const w = state.watching?.find((c) => c.address.toLowerCase() === a);
    if (w) return { kind: 'watch' as const, coin: w };
    return { kind: 'none' as const };
  }, [pick, state]);

  const mcap = pick?.marketCap ? Number(pick.marketCap) : undefined;
  const vol = montra.units(pick?.volume24h);
  const ageH = pick ? (Date.now() - pick.launchedAt) / 3600e3 : 0;
  const hypeQuoted = pick?.quote?.native || pick?.quote?.symbol === 'HYPE';

  const verdict = !pick
    ? ''
    : !state
      ? 'The engine has not published a view yet, so only the live facts show.'
      : engine?.kind === 'basket'
        ? `In the basket as a ${engine.coin.layer === 'core' ? 'Core' : 'Rising'} coin, with ${pct(engine.coin.weight, 1)} of the weight.`
        : engine?.kind === 'watch'
          ? 'On the watch list. Close, but not in yet.'
          : 'Not in the basket and not on the watch list at the last engine tick.';

  return (
    <>
      <section className="page page-head">
        <Kicker n="Demo">No wallet needed</Kicker>
        <h1 className="display h1">Hold the rod over any Montra coin.</h1>
        <p className="lede">Pick a coin. See what Montra says about it right now, and what the engine made of it at its last tick. Each part says where it comes from.</p>
      </section>
      <section className="section demo">
        <div className="demo-pick">
          <label className="search">
            <span className="sr">Search Montra coins</span>
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d="M5 3 L12 13 L19 3 M12 13 V17" />
              <ellipse cx="12" cy="20.5" rx="5" ry="1.4" />
            </svg>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, symbol or address" autoComplete="off" spellCheck={false} />
          </label>
          <p className="mono dim small">{q.trim() ? 'Matches, live from Montra' : 'Busiest by volume right now, live from Montra'}</p>
          {listErr && <Note>Montra's list could not be read just now. Try again in a minute.</Note>}
          <ul className="pick-list">
            {list?.map((t) => (
              <li key={t.address}>
                <button className={pick?.address === t.address ? 'is-on' : ''} onClick={() => setPick(t)}>
                  <CoinFace symbol={t.symbol} imageUrl={t.imageUrl} size={28} />
                  <span className="pick-sym mono">{t.symbol}</span>
                  <span className="pick-name">{t.name}</span>
                  <span className="pick-h mono dim">{num(t.holders)} holders</span>
                </button>
              </li>
            ))}
            {list && !list.length && <li className="dim">No coin matches that.</li>}
          </ul>
        </div>

        <div className="demo-panel" ref={panel}>
          {!pick ? (
            <div className="demo-empty">
              <svg viewBox="0 0 200 140" aria-hidden className="demo-empty-art">
                {[60, 46, 33, 21, 10].map((r, i) => (
                  <ellipse key={r} cx="100" cy="100" rx={r * 1.5} ry={r * 0.55} className={i > 2 ? 'd-water-line' : 'd-line'} />
                ))}
                <path d="M70 8 L100 60 L130 8 M100 60 V78" className="d-ink rod-swing" />
              </svg>
              <p className="serif">Pick a coin on the left.</p>
            </div>
          ) : (
            <article className="reading">
              <header className="reading-head">
                <CoinFace symbol={pick.symbol} imageUrl={pick.imageUrl} size={52} />
                <div>
                  <h2 className="display">{pick.symbol}</h2>
                  <p className="mono dim small">
                    {pick.name}, {short(pick.address)}{' '}
                    <a href={tokenUrl(pick.address)} target="_blank" rel="noreferrer">
                      Montra page
                    </a>
                  </p>
                </div>
              </header>
              <p className={`verdict serif verdict-${engine?.kind || 'none'}`}>{verdict}</p>

              <div className="reading-cols">
                <section>
                  <p className="src mono">
                    <span className="dot-live" /> Live from Montra{readAt ? `, read ${when(readAt)}` : ''}
                  </p>
                  <dl className="ev mono">
                    <div>
                      <dt>Holders</dt>
                      <dd>{num(pick.holders)}</dd>
                    </div>
                    <div>
                      <dt>Age</dt>
                      <dd>{age(pick.launchedAt)}</dd>
                    </div>
                    {vol !== undefined && (
                      <div>
                        <dt>Volume, 24 h</dt>
                        <dd>
                          {compact(vol)} {pick.quote?.symbol || 'HYPE'}
                        </dd>
                      </div>
                    )}
                    {mcap !== undefined && (
                      <div>
                        <dt>Market cap</dt>
                        <dd>
                          {compact(mcap)} {pick.quote?.symbol || 'HYPE'}
                        </dd>
                      </div>
                    )}
                    {typeof pick.change24hPct === 'number' && (
                      <div>
                        <dt>Price, 24 h</dt>
                        <dd>{change(pick.change24hPct / 100)}</dd>
                      </div>
                    )}
                    <div>
                      <dt>Top 10 hold, of supply</dt>
                      <dd>{top ? pct(top.pct) : topErr ? 'not readable now' : 'reading'}</dd>
                    </div>
                    {top && top.creator > 0 && (
                      <div>
                        <dt>Creator holds</dt>
                        <dd>{pct(top.creator, 1)}</dd>
                      </div>
                    )}
                    {pick.lastTradeAt && (
                      <div>
                        <dt>Last trade</dt>
                        <dd>{ago(pick.lastTradeAt)}</dd>
                      </div>
                    )}
                  </dl>
                  {params && (
                    <div className="lines">
                      <p className="mono dim small">Live facts beside the lines the replay rules used</p>
                      <ul className="plain small">
                        {!hypeQuoted && <li>This coin trades against {pick.quote?.symbol}. The replay only used coins traded against HYPE.</li>}
                        {params.RISING_MIN_AGE_H !== undefined && (
                          <li className={ageH >= params.RISING_MIN_AGE_H ? 'ok' : 'no'}>
                            Age {age(pick.launchedAt)}. The engine never buys in a coin's first {params.RISING_MIN_AGE_H} hours.
                          </li>
                        )}
                        {params.G_MIN_MCAP_HYPE !== undefined && mcap !== undefined && hypeQuoted && (
                          <li className={mcap >= params.G_MIN_MCAP_HYPE ? 'ok' : 'no'}>
                            Market cap {compact(mcap)} HYPE. The line is {params.G_MIN_MCAP_HYPE} HYPE.
                          </li>
                        )}
                        {params.G_TOP10 !== undefined && top && (
                          <li>
                            Top 10 wallets hold {pct(top.pct)} of all supply. The engine measures the top 10 share of what traders hold, with a line of {pct(params.G_TOP10)}, so the two can differ.
                          </li>
                        )}
                        <li>Finders, snipers and bundles need every trade back to launch, so only the engine judges those.</li>
                      </ul>
                    </div>
                  )}
                </section>
                <section>
                  <p className="src mono">{state ? `From the last engine tick, ${when(state.generatedAt)}` : 'From the engine'}</p>
                  {!state && <Note>The engine view is not published yet.</Note>}
                  {engine?.kind === 'basket' && (
                    <>
                      <p className="reason">{engine.coin.reason}</p>
                      <EvList e={engine.coin.evidence} />
                    </>
                  )}
                  {engine?.kind === 'watch' && (
                    <>
                      <p className="reason">{engine.coin.reason}</p>
                      <EvList e={engine.coin.evidence} />
                    </>
                  )}
                  {engine?.kind === 'none' && (
                    <p className="reason">
                      The engine did not pick this coin and is not watching it. Most launches never get real buyers. If this one does, it shows up on the watch list first.
                    </p>
                  )}
                </section>
              </div>
            </article>
          )}
        </div>
      </section>
    </>
  );
}
