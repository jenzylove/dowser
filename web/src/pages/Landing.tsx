import { useEffect, useMemo, useState } from 'react';
import Springs, { type Spring } from '../components/Springs';
import RoundDiagram from '../components/RoundDiagram';
import PathChart from '../components/PathChart';
import Reveal from '../components/Reveal';
import { CoinFace } from '../components/Coin';
import { Kicker, Note } from '../components/Shell';
import { isLive, isStale, useProof, useRounds, useState_ } from '../lib/data';
import { ago, compact, mult, num, pct, until, when } from '../lib/format';
import * as montra from '../lib/montra';
import { Link } from '../lib/router';
import type { Round, State } from '../lib/types';

export function springsFrom(state?: State, last?: Round): Spring[] {
  if (!state) return [];
  const added = new Set((last?.added || []).map((a) => a.address.toLowerCase()));
  const out: Spring[] = state.basket.map((c) => ({
    id: c.address,
    symbol: c.symbol,
    weight: c.weight,
    kind: added.has(c.address.toLowerCase()) ? 'new' : c.layer,
    buyers: c.evidence?.buyers6h,
    note: c.reason,
  }));
  for (const w of state.watching || []) out.push({ id: w.address, symbol: w.symbol, weight: 0, kind: 'watch', note: w.reason });
  for (const d of last?.dropped || []) out.push({ id: d.address + 'dust', symbol: d.symbol, weight: 0, kind: 'dust', note: d.reason });
  return out;
}

function Hero() {
  const s = useState_();
  const r = useRounds();
  const state = s.status === 'ok' ? s.data : undefined;
  const last = r.status === 'ok' ? r.data.slice().sort((a, b) => b.round - a.round)[0] : undefined;
  const springs = useMemo(() => springsFrom(state, last), [state, last]);
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((t) => t + 1), 30_000);
    return () => clearInterval(id);
  }, []);
  return (
    <section className="hero">
      <Springs
        springs={springs}
        className="hero-map"
        region={{ x0: 0.56, x1: 0.93, y0: 0.12, y1: 0.7 }}
        mobileRegion={{ x0: 0.08, x1: 0.84, y0: 0.13, y1: 0.36 }}
      />
      <div className="hero-copy">
        <p className="kicker mono hero-kicker">
          <span className="dot-live" /> Montra composites that move
        </p>
        <h1 className="display hero-title">
          One token that always holds what is <em>running</em> on Montra.
        </h1>
        <p className="hero-sub">Dead coins get dropped. Coins that earn real buyers get added. The basket moves itself.</p>
        <div className="hero-cta">
          <Link to="/basket" className="btn btn-water">
            See the basket
          </Link>
          <Link to="/demo" className="btn btn-ghost">
            Try any coin
          </Link>
        </div>
      </div>
      <div className="hero-read mono">
        {state ? (
          <>
            <div>
              <span>Round</span>
              <b>{state.round}</b>
            </div>
            <div>
              <span>Coins inside</span>
              <b>{state.basket.length}</b>
            </div>
            <div>
              <span>Next check</span>
              <b>{until(state.nextCheckAt)}</b>
            </div>
            <div className="hero-read-time">{isStale(state) ? `Last engine view ${ago(state.generatedAt)}` : `Engine view ${ago(state.generatedAt)}`}</div>
          </>
        ) : s.status === 'loading' ? (
          <div className="hero-read-time">Reading the basket</div>
        ) : (
          <div className="hero-read-time">The first round is not published yet.</div>
        )}
      </div>
      <ul className="hero-legend mono" aria-label="How to read the map">
        <li>
          <i className="lg-spring" /> coin, size is its weight
        </li>
        <li>
          <i className="lg-ripple" /> ripple is fresh buyers
        </li>
        <li>
          <i className="lg-watch" /> watching
        </li>
        <li>
          <i className="lg-dust" /> dropped, dried to dust
        </li>
      </ul>
      <a className="hero-down mono" href="#problem" aria-label="Scroll to the problem">
        <span />
      </a>
    </section>
  );
}

function Graveyard() {
  const [stats, setStats] = useState<montra.ApiStats | null>(null);
  const [fresh, setFresh] = useState<montra.ApiToken[] | null>(null);
  const [comp, setComp] = useState<Awaited<ReturnType<typeof montra.composites>> | null>(null);
  const [readAt, setReadAt] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    Promise.allSettled([montra.stats(), montra.newest(100), montra.composites()]).then(([a, b, c]) => {
      if (a.status === 'fulfilled') setStats(a.value);
      if (b.status === 'fulfilled') setFresh(b.value);
      if (c.status === 'fulfilled') setComp(c.value);
      if (a.status === 'rejected' && b.status === 'rejected') setFailed(true);
      setReadAt(Date.now());
    });
  }, []);
  const zero = fresh?.filter((t) => t.holders === 0).length;
  const ten = fresh?.filter((t) => t.holders >= 10).length;
  const span = fresh && fresh.length > 1 ? (fresh[0].launchedAt - fresh[fresh.length - 1].launchedAt) / 3600e3 : 0;
  const biggest = comp?.composites.slice().sort((a, b) => (b.heldUsd || 0) - (a.heldUsd || 0))[0];
  const held = comp ? comp.totals.heldUsd + (comp.totals.untrustedHeldUsd || 0) : 0;

  return (
    <section className="section problem" id="problem">
      <Kicker n="01">The problem, in Montra's own numbers</Kicker>
      <div className="problem-grid">
        <div className="problem-text">
          <h2 className="display h2">The launchpad is a graveyard.</h2>
          {stats && (
            <p className="big-stat">
              <b className="mono">{num(stats.tokensLaunched)}</b> coins launched on Montra so far.
              <br />
              <b className="mono">{num(stats.launched24h)}</b> in the last day alone.
            </p>
          )}
          {fresh && (
            <p className="lede">
              Of the newest {fresh.length}, launched over the last {Math.max(1, Math.round(span))} hours, <b>{zero}</b> have no holders at all. <b>{ten}</b>{' '}
              {ten === 1 ? 'has' : 'have'} reached ten holders.
            </p>
          )}
          <p>Runners still happen, and most keep running for days. But a buyer cannot find them among hundreds of launches a day, and a new coin cannot find its buyers.</p>
          {failed && <Note>Montra's numbers could not be read just now. They load live from Montra each visit.</Note>}
          {readAt > 0 && !failed && <p className="source mono">Read live from api.montramarkets.xyz, {when(readAt)}</p>}
        </div>
        <div className="field" aria-label="The newest launches, one mark each">
          {fresh ? (
            <>
              <div className="field-grid">
                {fresh.map((t, i) => (
                  <a
                    key={t.address}
                    href={`https://montramarkets.xyz/token/${t.address}`}
                    target="_blank"
                    rel="noreferrer"
                    className={`well ${t.holders >= 10 ? 'well-water' : t.holders > 0 ? 'well-damp' : 'well-dry'}`}
                    style={{ animationDelay: `${(i % 20) * 30 + Math.floor(i / 20) * 60}ms` }}
                    title={`${t.symbol}, ${t.holders} holders`}
                  />
                ))}
              </div>
              <ul className="field-key mono">
                <li>
                  <i className="well well-dry" /> no holders
                </li>
                <li>
                  <i className="well well-damp" /> 1 to 9
                </li>
                <li>
                  <i className="well well-water" /> 10 or more
                </li>
              </ul>
            </>
          ) : (
            !failed && <div className="field-wait mono">Reading the newest launches</div>
          )}
        </div>
      </div>

      <div className="problem-grid problem-grid-b">
        <div className="strata-wrap">
          {biggest && (
            <>
              <div className="strata" aria-label={`${biggest.name} recipe`}>
                {biggest.legs.map((l, i) => (
                  <div key={l.symbol + i} className="stratum" style={{ flexGrow: l.weightBps }}>
                    <span className="mono">
                      {l.symbol} {pct(l.weightBps / 1e4)}
                    </span>
                  </div>
                ))}
              </div>
              <p className="source mono">
                {biggest.name}, the largest composite by value. Its recipe was set on {new Date(biggest.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} and can never
                change.
              </p>
            </>
          )}
        </div>
        <div className="problem-text">
          <h2 className="display h2">Composites are frozen.</h2>
          <blockquote className="quote serif">
            “Weights drift. Nothing rebalances.”
            <cite className="mono">Montra docs</cite>
          </blockquote>
          {comp && (
            <p className="lede">
              <b>{comp.totals.composites}</b> composites hold about <b>${compact(held)}</b> for <b>{comp.totals.holders}</b> holders. A recipe is fixed forever, so a dead coin stays
              inside and a new runner can never get in.
            </p>
          )}
          <p className="meet serif">Buyers need something that finds the runners and drops the dead. Composites need a way to move. Dowser is both.</p>
        </div>
      </div>
    </section>
  );
}

function HowRound() {
  return (
    <section className="section how" id="how">
      <Kicker n="02">How a round works</Kicker>
      <h2 className="display h2 narrow">Every round is a new Montra composite. The vault rolls into it in kind.</h2>
      <RoundDiagram />
      <p className="how-foot">
        You buy once and hold one Dowser token. The vault holds the current composite for everyone. Code decides from fixed published rules. No model picks coins.
      </p>
    </section>
  );
}

function LiveBasket() {
  const s = useState_();
  if (s.status === 'loading') return null;
  return (
    <section className="section live" id="basket">
      <Kicker n="03">The live basket</Kicker>
      {s.status !== 'ok' ? (
        <Note>The basket is published with round one. It shows here the moment it lands.</Note>
      ) : (
        <>
          <div className="live-head">
            <h2 className="display h2">
              Round {s.data.round}, {s.data.basket.length} coins.
            </h2>
            <p className="mono dim">
              {isStale(s.data) ? 'This view is late. Showing the last good data from ' : 'Engine view from '}
              {when(s.data.generatedAt)}
            </p>
          </div>
          <ol className="ledger">
            {s.data.basket
              .slice()
              .sort((a, b) => b.weight - a.weight)
              .slice(0, 8)
              .map((c) => (
                <li key={c.address} className="ledger-row">
                  <CoinFace symbol={c.symbol} imageUrl={c.imageUrl} />
                  <span className="ledger-sym mono">{c.symbol}</span>
                  <span className={`layer layer-${c.layer}`}>{c.layer === 'core' ? 'Core' : 'Rising'}</span>
                  <span className="level" aria-hidden>
                    <i style={{ width: `${Math.min(100, (c.weight / 0.16) * 100)}%` }} />
                  </span>
                  <span className="ledger-w mono">{pct(c.weight, 1)}</span>
                  <span className="ledger-why">{c.reason}</span>
                </li>
              ))}
          </ol>
          <Link to="/basket" className="more mono">
            Every coin and its evidence
          </Link>
        </>
      )}
    </section>
  );
}

function LatestMoves() {
  const r = useRounds();
  if (r.status === 'loading') return null;
  const rounds = r.status === 'ok' ? r.data.slice().sort((a, b) => b.round - a.round) : [];
  const last = rounds[0];
  return (
    <section className="section moves-teaser">
      <Kicker n="04">The latest moves</Kicker>
      {!last ? (
        <Note>No round has moved yet. Every add and drop shows here with its reason and its transaction.</Note>
      ) : (
        <Reveal className="mv">
          <h2 className="display h2">
            Round {last.round}, {ago(last.at)}.
          </h2>
          <ul className="mv-list">
            {last.added.map((a) => (
              <li key={'a' + a.address} className="mv-item mv-add">
                <i className="mv-icon" />
                <span className="mono">Added {a.symbol}</span>
                <span>{a.reason}</span>
              </li>
            ))}
            {last.dropped.map((a) => (
              <li key={'d' + a.address} className="mv-item mv-drop">
                <i className="mv-icon" />
                <span className="mono">Dropped {a.symbol}</span>
                <span>{a.reason}</span>
              </li>
            ))}
            {last.trimmed.map((a) => (
              <li key={'t' + a.address} className="mv-item mv-trim">
                <i className="mv-icon" />
                <span className="mono">
                  Trimmed {a.symbol} {pct(a.from)} to {pct(a.to)}
                </span>
                <span>{a.reason}</span>
              </li>
            ))}
            {!last.added.length && !last.dropped.length && !last.trimmed.length && <li className="mv-item">No coin changed this round.</li>}
          </ul>
          {last.waiting && <Note tone="warn">{last.waitReason || last.reason || 'This roll is waiting for prices to settle. It retries on its own.'}</Note>}
          <Link to="/moves" className="more mono">
            Every round
          </Link>
        </Reveal>
      )}
    </section>
  );
}

function ProofTeaser() {
  const p = useProof();
  if (p.status === 'loading') return null;
  const run = p.status === 'ok' ? p.data.find((x) => x.split === 'test') || p.data[0] : undefined;
  return (
    <section className="section proof-teaser">
      <Kicker n="05">Proof</Kicker>
      {!run ? (
        <Note>The replay results are not published yet.</Note>
      ) : (
        <div className="pt-grid">
          <div>
            <h2 className="display h2">The rules, replayed on Montra's real history.</h2>
            <p className="lede">
              {run.split === 'test' ? 'Test run' : 'Train run'}, {new Date(run.period.start).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} to{' '}
              {new Date(run.period.end).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}. Same rules and the same costs for Dowser, the top coins by market cap, and random
              launch buys.
            </p>
            <dl className="pt-stats mono">
              <div>
                <dt>Dowser</dt>
                <dd className="water">{mult(run.dowser.metrics.finalMultiple)}</dd>
              </div>
              {run.baselines.topMcap && (
                <div>
                  <dt>Top by market cap</dt>
                  <dd>{mult(run.baselines.topMcap.metrics.finalMultiple)}</dd>
                </div>
              )}
              {run.baselines.randomLaunches && (
                <div>
                  <dt>Random launches</dt>
                  <dd>{mult(run.baselines.randomLaunches.metrics.finalMultiple)}</dd>
                </div>
              )}
              <div>
                <dt>Runners caught</dt>
                <dd>
                  {run.dowser.metrics.runnersCaught} of {run.dowser.metrics.runnersInPeriod}
                </dd>
              </div>
            </dl>
            <Link to="/proof" className="more mono">
              Every number, every miss
            </Link>
          </div>
          <PathChart
            compact
            height={220}
            series={[
              ...(run.baselines.topMcap ? [{ key: 't', label: 'Top', path: run.baselines.topMcap.path, tone: 'ink' as const }] : []),
              ...(run.baselines.randomLaunches ? [{ key: 'r', label: 'Random', path: run.baselines.randomLaunches.path, tone: 'dust' as const }] : []),
              { key: 'd', label: 'Dowser', path: run.dowser.path, tone: 'water' as const },
            ]}
          />
        </div>
      )}
    </section>
  );
}

function Honest() {
  const s = useState_();
  const open = s.status === 'ok' && isLive(s.data.contracts.vault);
  return (
    <section className="section honest" id="honest">
      <Kicker n="06">Plainly</Kicker>
      <div className="honest-box">
        <h2 className="display h2">What is real, and what it costs.</h2>
        <ul className="honest-list">
          <li>
            <b>Real.</b> Every coin, buyer and holder count comes from Montra and the chain. Every round is a real composite made on Montra's factory, linked to its transaction.
            {!open && ' The vault opens with round one.'}
          </li>
          <li>
            <b>The worst case.</b> Launch pools carry fees and jump when coins run. A roll may lose up to 5% on a trade in a rough round. When prices run past that limit, the roll waits
            and tries again.
          </li>
          <li>
            <b>Your coins.</b> The vault has no owner, no pause, no upgrade and no fee. You can take your share of the current basket out at any time, even if the keeper stops.
          </li>
          <li>
            <b>No promises.</b> It moves on evidence, so it is late into runners and late out of dumps by design. Coins inside can fall to almost nothing.
          </li>
        </ul>
      </div>
    </section>
  );
}

export default function Landing() {
  return (
    <>
      <Hero />
      <Graveyard />
      <HowRound />
      <LiveBasket />
      <LatestMoves />
      <ProofTeaser />
      <Honest />
    </>
  );
}

