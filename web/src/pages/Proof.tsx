import { useState } from 'react';
import PathChart from '../components/PathChart';
import { Kicker, Note } from '../components/Shell';
import { useProof } from '../lib/data';
import { mult, num, pct, tokenUrl, when } from '../lib/format';
import type { Metrics, ProofRun } from '../lib/types';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

const reasonWords: Record<string, string> = {
  buyers6h: 'too few new buyers',
  mcap: 'market cap too small',
  bundle: 'bundles held too much',
  sniper: 'too many snipers',
  top10: 'top wallets held too much',
  creator: 'the creator sold',
  age: 'too young',
  wash: 'trades looked like a loop',
};

function MetricsTable({ run }: { run: ProofRun }) {
  const cols: [string, Metrics | undefined, string][] = [
    ['Dowser', run.dowser.metrics, 'water'],
    ['Top by market cap', run.baselines.topMcap?.metrics, ''],
    ['Random launches', run.baselines.randomLaunches?.metrics, 'dust'],
  ];
  const rows: [string, (m: Metrics) => string][] = [
    ['End value, from 1', (m) => mult(m.finalMultiple)],
    ['Worst fall from a high', (m) => pct(m.maxDrawdown)],
    ['Rounds', (m) => num(m.rounds)],
    ['Coins added', (m) => num(m.adds)],
    ['Coins dropped', (m) => num(m.drops)],
    ['Trading cost paid', (m) => pct(m.costPaid, 1)],
    ['Runners caught', (m) => `${m.runnersCaught} of ${m.runnersInPeriod}`],
    ['Added coins that died', (m) => num(m.addedThatDied)],
  ];
  return (
    <div className="mt-wrap">
      <table className="mt mono">
        <thead>
          <tr>
            <th />
            {cols.map(([n, m, c]) => m && <th key={n} className={c}>{n}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, f]) => (
            <tr key={label}>
              <th>{label}</th>
              {cols.map(([n, m]) => m && <td key={n}>{f(m)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SeedStrip({ finals, dowser }: { finals: number[]; dowser: number }) {
  const logs = finals.filter((v) => v > 0).map(Math.log10);
  const lo0 = Math.min(...logs, Math.log10(dowser), 0);
  const hi0 = Math.max(...logs, Math.log10(dowser));
  const padL = (hi0 - lo0) * 0.08 || 0.1;
  const lo = lo0 - padL;
  const hi = hi0 + padL;
  const x = (v: number) => ((Math.log10(v) - lo) / (hi - lo)) * 100;
  const sorted = finals.slice().sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const beat = finals.filter((v) => v < dowser).length;
  return (
    <div className="strip">
      <div className="strip-track">
        {finals.map((v, i) => (
          <i key={i} style={{ left: `${x(v)}%`, top: `${20 + ((i * 37) % 60)}%` }} />
        ))}
        <b style={{ left: `${x(1)}%` }} className="strip-one" />
        <b style={{ left: `${x(dowser)}%` }} className="strip-dowser">
          <span className="mono">Dowser {mult(dowser)}</span>
        </b>
      </div>
      <p className="mono dim small">
        Each dot is one of {finals.length} random launch baskets, on a log scale. Their middle ended at {mult(median)}. Dowser ended above {beat} of them.
      </p>
    </div>
  );
}

function Run({ run }: { run: ProofRun }) {
  const [showParams, setShowParams] = useState(false);
  const d = run.dowser;
  return (
    <article className="run">
      <header className="run-head">
        <span className={`split split-${run.split}`}>{run.split === 'test' ? 'Test' : 'Train'}</span>
        <div>
          <h2 className="serif">
            {day(run.period.start)} to {day(run.period.end)}
          </h2>
          <p className="mono dim small">
            {run.split === 'test'
              ? 'Test: rules frozen before this period was run. Nothing was tuned on it.'
              : 'Train: the first half of history, where the rules may be tuned. Judge the rules on the test half.'}
          </p>
        </div>
      </header>

      <PathChart
        height={380}
        series={[
          ...(run.baselines.topMcap ? [{ key: 't', label: 'Top by market cap', path: run.baselines.topMcap.path, tone: 'ink' as const }] : []),
          ...(run.baselines.randomLaunches ? [{ key: 'r', label: 'Random launches', path: run.baselines.randomLaunches.path, tone: 'dust' as const }] : []),
          { key: 'd', label: 'Dowser', path: d.path, tone: 'water' as const },
        ]}
      />
      <ul className="pc-key mono">
        <li className="water">Dowser</li>
        {run.baselines.topMcap && <li>Top {run.baselineSetup?.topMcapN ?? ''} by market cap</li>}
        {run.baselines.randomLaunches && <li className="dust">Random launch buys{run.baselineSetup?.randomSeeds ? `, middle of ${run.baselineSetup.randomSeeds}` : ''}</li>}
      </ul>

      <MetricsTable run={run} />

      {run.baselines.randomLaunches?.perSeedFinal && <SeedStrip finals={run.baselines.randomLaunches.perSeedFinal} dowser={d.metrics.finalMultiple} />}

      <div className="run-lists">
        <div>
          <h3 className="serif">Runners it missed</h3>
          {d.missed?.length ? (
            <ul className="plain">
              {d.missed.map((m) => (
                <li key={m.address}>
                  <a className="mono" href={tokenUrl(m.address)} target="_blank" rel="noreferrer">
                    {m.symbol}
                  </a>{' '}
                  {m.reasons?.length ? `Held back by: ${m.reasons.map(([k]) => reasonWords[k] || k).join(', ')}.` : ''}
                </li>
              ))}
            </ul>
          ) : (
            <p className="dim">None in this period.</p>
          )}
        </div>
        <div>
          <h3 className="serif">Coins it added that died</h3>
          {d.died?.length ? (
            <ul className="plain">
              {d.died.map((m) => (
                <li key={m.address}>
                  <a className="mono" href={tokenUrl(m.address)} target="_blank" rel="noreferrer">
                    {m.symbol}
                  </a>{' '}
                  {m.addedAt ? `added ${when(m.addedAt)}, ` : ''}
                  {m.why}.
                </li>
              ))}
            </ul>
          ) : (
            <p className="dim">None in this period.</p>
          )}
        </div>
        <div>
          <h3 className="serif">Runners it caught</h3>
          {d.caught?.length ? (
            <p className="mono caught">
              {d.caught.map((m) => (
                <a key={m.address} href={tokenUrl(m.address)} target="_blank" rel="noreferrer">
                  {m.symbol}
                </a>
              ))}
            </p>
          ) : (
            <p className="dim">None in this period.</p>
          )}
        </div>
      </div>

      <footer className="run-foot mono small">
        <p>
          Run <b>{run.runId}</b>, made {when(new Date(run.at).getTime())}
          {run.commit ? `, code ${run.commit.slice(0, 7)}` : ''}
          {run.data?.trades ? `. ${num(run.data.trades)} real trades from ${num(run.data.wallets)} wallets` : ''}.
        </p>
        {run.note && <p className="dim">{run.note}</p>}
        <button className="linkish" onClick={() => setShowParams(!showParams)} aria-expanded={showParams}>
          {showParams ? 'Hide the rule settings' : 'Show the rule settings'}
        </button>
        {showParams && (
          <dl className="params">
            {Object.entries(run.params).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{String(v)}</dd>
              </div>
            ))}
          </dl>
        )}
      </footer>
    </article>
  );
}

export default function Proof() {
  const p = useProof();
  if (p.status === 'loading') return <section className="page page-head" />;
  const runs = p.status === 'ok' ? p.data.slice().sort((a, b) => (a.split === 'test' ? -1 : 1) - (b.split === 'test' ? -1 : 1)) : [];
  const hasTest = runs.some((r) => r.split === 'test');
  return (
    <>
      <section className="page page-head">
        <Kicker n="Proof">The replay</Kicker>
        <h1 className="display h1">The rules, run on Montra's real history.</h1>
        <p className="lede">
          Every trade and every wallet, round by round, with the same costs for all three: Dowser, holding the top coins by market cap, and buying random launches. Every miss is listed.
        </p>
      </section>
      <section className="section">
        {!runs.length ? (
          <Note>{p.status === 'error' ? 'The replay results could not be read just now. Try again in a minute.' : 'The replay results are not published yet.'}</Note>
        ) : (
          <>
            {!hasTest && <Note tone="warn">Only the train run is published so far. The test run, on history the rules never saw, comes next.</Note>}
            {runs.map((r) => (
              <Run key={r.runId} run={r} />
            ))}
          </>
        )}
      </section>
    </>
  );
}
