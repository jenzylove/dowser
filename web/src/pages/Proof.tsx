import { Eyebrow } from '../components/Shell';
import { CONTRACTS, useFeedState, useProof } from '../lib/data';
import { addrUrl, bar, gain, mult, num, pct, short, txUrl } from '../lib/format';
import type { ProofWeek } from '../lib/types';

function Week({ w }: { w: ProofWeek }) {
  const sealed = w.role === 'sealed test';
  return (
    <div className={`wk ${sealed ? 'is-sealed' : ''}`}>
      <div className="wk-head">
        <h3>
          {w.name} <span className={`pill ${sealed ? 'pill-pass' : ''}`}>{sealed ? 'Sealed test, run once' : 'Tuned on'}</span>
        </h3>
        <p className="dim small">
          {w.dates}. {num(w.launches)} launches, {num(w.pulled)} with full trade history read.
        </p>
      </div>
      <div className="wk-table" role="table">
        <div className="wk-row wk-th" role="row">
          <span>How it fills</span>
          <span>Trades</span>
          <span>Mean</span>
          <span>Middle</span>
          <span>Won</span>
          <span>Likely range</span>
          <span>Range under 1x</span>
        </div>
        {w.rows.map((r) => (
          <div key={r.fill} className="wk-row" role="row">
            <span className="wk-fill">{r.fill.replace(/^Keeper/, "Dowser")}</span>
            <span data-k="Trades">{num(r.trades)}</span>
            <span data-k="Mean" className={`wk-mean ${r.mean >= 1 ? 'up' : 'down'}`}>
              {mult(r.mean, 3)} <em>{gain(r.mean)}</em>
            </span>
            <span data-k="Middle">{mult(r.median, 3)}</span>
            <span data-k="Won">{pct(r.wins)}</span>
            <span data-k="Likely range">
              {mult(r.lo, 3)} to {mult(r.hi, 3)}
            </span>
            <span data-k="Range under 1x">{pct(r.under1)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Proof() {
  const p = useProof();
  const s = useFeedState();
  const contracts = s.status === 'ok' ? s.data.contracts : CONTRACTS;
  const d = p.status === 'ok' ? p.data : undefined;
  const r = d?.rule;
  return (
    <>
      <section className="wrap page-head">
        <Eyebrow>Proof</Eyebrow>
        <h1 className="h1">Tuned on two weeks. Tested once on a third.</h1>
        {r && (
          <p className="lede">
            The rule: two minutes after launch, at least {r.buyers} different buyers and a price no more than {bar(r.maxPx)} the first trade. Sell at {bar(r.tp)}, at {bar(r.sl)}, {pct(r.trail)} off the high, or
            after {Math.round(r.holdMs / 3600e3)} hours, whichever comes first.
          </p>
        )}
        {p.status === 'down' && <p className="note">The research results are not published yet.</p>}
        {p.status === 'loading' && <p className="dim">Reading the results</p>}
      </section>

      {d && (
        <>
          <section className="wrap block">
            <h2 className="h3">Method</h2>
            <ol className="method">
              {d.method.map((m, i) => (
                <li key={i}>
                  <span>{i + 1}</span>
                  <p>{m}</p>
                </li>
              ))}
            </ol>
          </section>

          <section className="wrap block">
            <h2 className="h3">The weeks</h2>
            <div className="weeks">
              {d.weeks.map((w) => (
                <Week key={w.name} w={w} />
              ))}
            </div>
            <p className="dim small">Every number is a multiple per trade after a 1% fee each way. Middle is the median trade. Range under 1x is the share of resampled runs that lost.</p>
            <div className="verdict-big">
              <p className="eyebrow">Verdict</p>
              <p>{d.verdict}</p>
            </div>
          </section>

          {d.quiet && (
            <section className="wrap block">
              <h2 className="h3">The week after: a quiet market</h2>
              <p className="proof-big">
                {num(d.quiet.launches)} launches, {d.quiet.trades} trades, {mult(d.quiet.mean, 3)} each.
              </p>
              <p className="lede">{d.quiet.note}</p>
              <p className="dim small">
                {d.quiet.name}, {d.quiet.dates}. Written down before it was run, like the others. When no launch draws a crowd, the rule stays in cash.
              </p>
            </section>
          )}

          <section className="wrap block">
            <h2 className="h3">The buy check on chain</h2>
            <p className="proof-big">The vault refuses a buy more than {d.buyCheck.bound} off the recorded sixty second average.</p>
            <p className="lede">Replayed on every week, this is how many buys that check would let through, and what those trades made.</p>
            <div className="bc">
              {d.buyCheck.rows.map((x) => (
                <div key={x.week} className="bc-row">
                  <span className="bc-week">{x.week}</span>
                  <span className="bc-track">
                    <i style={{ width: `${(x.allowed / x.total) * 100}%` }} />
                  </span>
                  <span>
                    {x.allowed} of {x.total} allowed
                  </span>
                  <span className="up">
                    {mult(x.meanAllowed, 3)} {gain(x.meanAllowed)}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="wrap block">
            <h2 className="h3">A real round trip</h2>
            <p className="lede">{d.trial.note}</p>
            <ol className="txs">
              {d.trial.txs.map((t, i) => (
                <li key={t.tx}>
                  <span className="txs-n">{i + 1}</span>
                  <span>{t.label}</span>
                  <a href={txUrl(t.tx)} target="_blank" rel="noreferrer">
                    {short(t.tx)}
                  </a>
                </li>
              ))}
            </ol>
          </section>

          {d.exit && (
            <section className="wrap block">
              <h2 className="h3">The exit drill</h2>
              <p className="proof-big">Leaving does not need Dowser to be running.</p>
              <p className="lede">{d.exit.note}</p>
              <ol className="txs">
                <li>
                  <span className="txs-n">1</span>
                  <span>All shares taken out, paid in kind</span>
                  <a href={txUrl(d.exit.tx)} target="_blank" rel="noreferrer">
                    {short(d.exit.tx)}
                  </a>
                </li>
              </ol>
            </section>
          )}

          <section className="wrap block">
            <h2 className="h3">What went wrong on the way</h2>
            <div className="misses">
              {d.misses.map((m) => (
                <div key={m.title} className="miss">
                  <h3>{m.title}</h3>
                  <p>{m.body}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="wrap block proof-refs">
            <div>
              <h2 className="h3">Read the work</h2>
              <ul className="refs">
                {d.docs.map((x) => (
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
