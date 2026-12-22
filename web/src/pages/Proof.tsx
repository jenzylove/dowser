import { Kicker } from '../components/Shell';
import Reveal from '../components/Reveal';
import { CONTRACTS, useFeedState, useProof } from '../lib/data';
import { addrUrl, bar, gain, mult, num, pct, short, txUrl } from '../lib/format';
import type { ProofWeek } from '../lib/types';

function Week({ w }: { w: ProofWeek }) {
  const sealed = w.role === 'sealed test';
  return (
    <div className={`wk ${sealed ? 'is-sealed' : ''}`}>
      <div className="wk-head">
        <p className="mono wk-role">{sealed ? 'Sealed test, run once' : 'Tuned on'}</p>
        <h3 className="display">{w.name}</h3>
        <p className="mono dim small">
          {w.dates}. {num(w.launches)} launches, {num(w.pulled)} with full trade history read.
        </p>
      </div>
      <div className="wk-table" role="table">
        <div className="wk-row wk-th mono" role="row">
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
            <span className="wk-fill">{r.fill}</span>
            <span className="mono">{num(r.trades)}</span>
            <span className={`mono wk-mean ${r.mean >= 1 ? 'water' : 'dust'}`}>
              {mult(r.mean, 3)} <em>{gain(r.mean)}</em>
            </span>
            <span className="mono">{mult(r.median, 3)}</span>
            <span className="mono">{pct(r.wins)}</span>
            <span className="mono">
              {mult(r.lo, 3)} to {mult(r.hi, 3)}
            </span>
            <span className="mono">{pct(r.under1)}</span>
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
      <section className="page page-head">
        <Kicker n="Proof">Three weeks of real Montra history</Kicker>
        <h1 className="display h1">Tuned on two weeks. Tested once on a third.</h1>
        {r && (
          <p className="lede">
            The rule: two minutes after launch, at least {r.buyers} different buyers and a price no more than {bar(r.maxPx)} the first trade. Sell at {bar(r.tp)}, at {bar(r.sl)}, {pct(r.trail)} off the high, or
            after {Math.round(r.holdMs / 3600e3)} hours, whichever comes first.
          </p>
        )}
        {p.status === 'down' && <p className="note">The research results are not published yet.</p>}
        {p.status === 'loading' && <p className="mono dim">Reading the results</p>}
      </section>

      {d && (
        <>
          <section className="section proof-sec">
            <Kicker n="01">Method</Kicker>
            <ol className="method">
              {d.method.map((m, i) => (
                <li key={i}>
                  <span className="mono">{String(i + 1).padStart(2, '0')}</span>
                  <p>{m}</p>
                </li>
              ))}
            </ol>
          </section>

          <section className="section proof-sec">
            <Kicker n="02">The weeks</Kicker>
            <div className="weeks">
              {d.weeks.map((w) => (
                <Week key={w.name} w={w} />
              ))}
            </div>
            <p className="mono dim small">Every number is a multiple per trade after a 1% fee each way. Middle is the median trade. Range under 1x is the share of resampled runs that lost.</p>
            <Reveal className="verdict-big">
              <p className="mono wk-role">Verdict</p>
              <p className="display">{d.verdict}</p>
            </Reveal>
          </section>

          <section className="section proof-sec">
            <Kicker n="03">The buy check on chain</Kicker>
            <h2 className="display h2 narrow">The vault refuses a buy more than {d.buyCheck.bound} off the recorded sixty second average.</h2>
            <p className="lede">Replayed on every week, this is how many buys that check would let through, and what those trades made.</p>
            <div className="bc">
              {d.buyCheck.rows.map((x) => (
                <div key={x.week} className="bc-row">
                  <span className="bc-week">{x.week}</span>
                  <span className="bc-track">
                    <i style={{ width: `${(x.allowed / x.total) * 100}%` }} />
                  </span>
                  <span className="mono">
                    {x.allowed} of {x.total} allowed
                  </span>
                  <span className="mono water">
                    {mult(x.meanAllowed, 3)} {gain(x.meanAllowed)}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="section proof-sec">
            <Kicker n="04">A real round trip</Kicker>
            <p className="lede">{d.trial.note}</p>
            <ol className="txs">
              {d.trial.txs.map((t, i) => (
                <li key={t.tx}>
                  <span className="mono txs-n">{i + 1}</span>
                  <span>{t.label}</span>
                  <a className="mono" href={txUrl(t.tx)} target="_blank" rel="noreferrer">
                    {short(t.tx)}
                  </a>
                </li>
              ))}
            </ol>
          </section>

          <section className="section proof-sec">
            <Kicker n="05">What went wrong on the way</Kicker>
            <div className="misses">
              {d.misses.map((m) => (
                <div key={m.title} className="miss">
                  <h3 className="display">{m.title}</h3>
                  <p>{m.body}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="section proof-sec proof-refs">
            <div>
              <Kicker n="06">Read the work</Kicker>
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
              <Kicker n="07">Contracts on Elysium</Kicker>
              <ul className="refs mono">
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
