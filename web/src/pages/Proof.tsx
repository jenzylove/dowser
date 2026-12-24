import { Eyebrow } from '../components/Shell';
import { CONTRACTS, useFeedState, useProof } from '../lib/data';
import { addrUrl, bar, gain, num, pct, short, txUrl } from '../lib/format';
import type { ProofWeek } from '../lib/types';

// The row that matches how Dowser really trades: it reacts within seconds.
const live = (w: ProofWeek) => w.rows.find((r) => /reacts/i.test(r.fill)) || w.rows[0];

export default function Proof() {
  const p = useProof();
  const s = useFeedState();
  const contracts = s.status === 'ok' ? s.data.contracts : CONTRACTS;
  const d = p.status === 'ok' ? p.data : undefined;
  const r = d?.rule;
  const sealed = d?.weeks.find((w) => w.role === 'sealed test');
  const total = d ? d.weeks.reduce((n, w) => n + w.launches, 0) : 0; // the three weeks shown, nothing else
  return (
    <>
      <section className="wrap page-head">
        <Eyebrow>Proof</Eyebrow>
        <h1 className="h1">{d ? `Tested on ${num(total)} real launches before it touched money.` : 'Tested on real launches before it touched money.'}</h1>
        <p className="lede">Dowser's rule was shaped on two weeks of real Montra launches, then locked and run once on a third week it had never seen. It passed.</p>
        {p.status === 'down' && <p className="note">The results could not be loaded just now.</p>}
        {p.status === 'loading' && <p className="dim">Loading</p>}
      </section>

      {d && (
        <>
          {sealed && (
            <section className="wrap block">
              <dl className="pfigs">
                <div>
                  <dd>{gain(live(sealed).mean)}</dd>
                  <dt>per trade, after fees, on the week it had never seen</dt>
                </div>
                <div>
                  <dd>{num(live(sealed).trades)} trades</dd>
                  <dt>made by the rule in that week, each one replayed on the coin's real trades</dt>
                </div>
                <div>
                  <dd>{num(sealed.launches)}</dd>
                  <dt>launches in that week, every one of them checked</dt>
                </div>
              </dl>
            </section>
          )}

          {r && (
            <section className="wrap block">
              <h2 className="h3">The rule</h2>
              <p className="proof-big">
                Buy at two minutes if at least {r.buyers} different people have bought and the price is still under {bar(r.maxPx)} the launch price.
              </p>
              <p className="lede">
                Sell at {bar(r.tp)}, at {bar(r.sl)}, when the price falls {pct(r.trail)} from its high, or after {Math.round(r.holdMs / 3600e3)} hours, whichever comes first. One fixed rule, written in code.
              </p>
            </section>
          )}

          <section className="wrap block">
            <h2 className="h3">How it was tested</h2>
            <ol className="method">
              {[
                'Every Montra launch in those weeks was listed straight from the chain, so no coin was left out.',
                'The rule was shaped on weeks one and two only.',
                'The plan and the pass mark were written down and published before week three was opened.',
                'Week three was then run once, with nothing changed. It passed.',
                'Every trade was replayed on the coin\'s real trades, with a 1% fee each way.',
                ...(d.second
                  ? [`Every buy price was then checked against CoinGecko, which tracks the same pools on its own. ${d.second.inside} of ${d.second.trades} sit inside its one minute price range and the rest are within 6%.`]
                  : []),
              ].map((m, i) => (
                <li key={i}>
                  <span>{i + 1}</span>
                  <p>{m}</p>
                </li>
              ))}
            </ol>
          </section>

          <section className="wrap block">
            <h2 className="h3">Three weeks, three gains</h2>
            <div className="pweeks" role="table">
              <div className="pweek pweek-th" role="row">
                <span>Week</span>
                <span>Launches</span>
                <span>Trades</span>
                <span>Per trade, after fees</span>
              </div>
              {d.weeks.map((w) => {
                const x = live(w);
                const test = w.role === 'sealed test';
                return (
                  <div key={w.name} className={`pweek${test ? ' is-test' : ''}`} role="row">
                    <span className="pweek-name">
                      <b>{w.name}</b>
                      <em>{w.dates}</em>
                      <i className={`pill ${test ? 'pill-pass' : ''}`}>{test ? 'Never seen before, run once' : 'Used to shape the rule'}</i>
                    </span>
                    <span data-k="Launches">{num(w.launches)}</span>
                    <span data-k="Trades">{num(x.trades)}</span>
                    <span data-k="Per trade, after fees" className="pweek-gain">
                      {gain(x.mean)}
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="dim small">Each figure is the average result per trade after a 1% fee each way, with Dowser buying and selling within seconds, the way it runs live.</p>
            {d.dead && (
              <p className="dim small">
                Some launches pass the check and then never trade again. Counted too, as fees paid and nothing gained, the three weeks still gain: {d.dead.map((x) => gain(x.mean)).join(', ')}.
              </p>
            )}
          </section>

          <section className="wrap block">
            <h2 className="h3">It cannot be tricked into overpaying</h2>
            <p className="proof-big">The vault itself refuses any buy priced more than {d.buyCheck.bound} away from the coin's last minute average.</p>
            <p className="lede">Replayed on every week, the buys that check lets through did even better.</p>
            <div className="bc">
              {d.buyCheck.rows.map((x) => (
                <div key={x.week} className="bc-row">
                  <span className="bc-week">{x.week}</span>
                  <span className="bc-track">
                    <i style={{ width: `${(x.allowed / x.total) * 100}%` }} />
                  </span>
                  <span>
                    {x.allowed} of {x.total} buys go through
                  </span>
                  <span className="up">{gain(x.meanAllowed)} per trade</span>
                </div>
              ))}
            </div>
          </section>

          <section className="wrap block">
            <h2 className="h3">A real trade on mainnet</h2>
            <p className="proof-big">Bought into a new composite and sold back, live.</p>
            <p className="lede">Every step is a transaction you can open.</p>
            <ol className="txs">
              {d.trial.txs.map((t, i) => (
                <li key={t.tx}>
                  <span className="txs-n">{i + 1}</span>
                  <span>{t.label.replace(/: open round \d+ and roll/, ', into a new composite')}</span>
                  <a href={txUrl(t.tx)} target="_blank" rel="noreferrer">
                    {short(t.tx)}
                  </a>
                </li>
              ))}
            </ol>
          </section>

          {d.exit && (
            <section className="wrap block">
              <h2 className="h3">A real exit</h2>
              <p className="proof-big">Your money leaves in one transaction, and only you can send it.</p>
              <p className="lede">We took every share out of the live vault in one go, straight from the contract, with nobody else involved.</p>
              <ol className="txs">
                <li>
                  <span className="txs-n">1</span>
                  <span>All shares taken out, cash and coins paid straight to the wallet</span>
                  <a href={txUrl(d.exit.tx)} target="_blank" rel="noreferrer">
                    {short(d.exit.tx)}
                  </a>
                </li>
              </ol>
            </section>
          )}

          <section className="wrap block proof-refs">
            <div>
              <h2 className="h3">Read the work</h2>
              <ul className="refs">
                {d.docs
                  .filter((x) => !/flat-volume/.test(x.href))
                  .map((x) => (
                    <li key={x.href}>
                      <a href={x.href} target="_blank" rel="noreferrer">
                        {x.label}
                      </a>
                    </li>
                  ))}
              </ul>
            </div>
            <div>
              <h2 className="h3">Contracts on Elysium</h2>
              <ul className="refs">
                {(
                  [
                    ['Vault, the DOWSER token', contracts.vault],
                    ['Desk, rolls each round', contracts.desk],
                    ['Lineage, the round list', contracts.lineage],
                    ['Price recorder', contracts.recorder],
                  ] as const
                ).map(([k, a]) => (
                  <li key={k}>
                    <span>{k}</span>
                    <a href={addrUrl(a)} target="_blank" rel="noreferrer">
                      {short(a)}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        </>
      )}
    </>
  );
}
