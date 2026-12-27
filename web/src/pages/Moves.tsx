import { Eyebrow } from '../components/Shell';
import PositionRow from '../components/PositionRow';
import { blind, FeedNote, modeLine, modeWord, whyWords } from '../components/Live';
import { compositeUrl, useChecks, useFeedState, useNow, useRounds } from '../lib/data';
import { ago, bar, clock, gain, hype, mult, num, tokenUrl, txUrl } from '../lib/format';
import { RULE } from '../lib/rule';

const day = (t: number) => new Date(t).toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const reasonWord: Record<string, string> = { target: 'hit the target', floor: 'hit the floor', trail: 'fell from its peak', time: 'six hours up' };
const kindWord: Record<string, string> = { buy: 'Bought', sell: 'Sold', rest: 'Rested in', leave: 'Left', 'trial buy': 'Trial buy', 'trial sell': 'Trial sale' };
const restName = (s: string) => ({ BEDROCK: 'Bedrock', ELON: 'Elon', MEGACAP: 'Megacap', COMPUTE: 'Compute', SPREAD: 'Bedrock, Elon, Megacap and Compute' } as Record<string, string>)[s] || s;

export default function Moves() {
  const s = useFeedState();
  const r = useRounds();
  const c = useChecks();
  const now = useNow(15_000);
  const st = s.status === 'ok' ? s.data : undefined;
  const rule = st?.rule || RULE;
  const rounds = r.status === 'ok' ? r.data.slice().sort((a, b) => b.round - a.round || b.at - a.at) : [];
  const checks = c.status === 'ok' ? c.data.slice().sort((a, b) => b.at - a.at) : [];
  const passed = checks.filter((x) => x.pass).length;
  return (
    <>
      <section className="wrap page-head">
        <Eyebrow>Trades</Eyebrow>
        <h1 className="h1">Every check. Every trade.</h1>
        <p className="lede">Each buy and each sale is a new Montra composite, linked to its transaction. Below them is every launch that reached the two minute check, passed or not.</p>
        {st && (
          <p className="status">
            <span className={`dot${st.mode === 'live' && !blind(st) ? '' : ' dot-idle'}`} />
            <b>{modeWord(st)}.</b> {modeLine(st)}
          </p>
        )}
      </section>

      {st && st.positions.length > 0 && (
        <section className="wrap block">
          <h2 className="h3">Held now</h2>
          <ol className="positions">
            {st.positions.map((p) => (
              <PositionRow key={p.token} p={p} s={st} now={now} />
            ))}
          </ol>
        </section>
      )}

      <section className="wrap block">
        <h2 className="h3">Trades</h2>
        <FeedNote load={r} />
        {r.status === 'loading' && <p className="dim">Loading</p>}
        {r.status === 'ok' && !rounds.length && (
          <p className="empty">No trade yet. The next launch that passes the check shows here.</p>
        )}
        {rounds.length > 0 && (
          <ol className="trades">
            {rounds.map((x) => {
              const leave = x.kind === 'leave';
              const sell = x.kind.includes('sell') || leave;
              const rest = x.kind === 'rest' || leave;
              return (
                <li key={`${x.round}${x.tx}`} className="trade">
                  <span className="tr-round">DWSR{x.round}</span>
                  <span className={`pill ${sell ? '' : 'pill-pass'}`}>{kindWord[x.kind] || x.kind}</span>
                  <a className="tr-sym" href={rest ? compositeUrl(x.token) : tokenUrl(x.token)} target="_blank" rel="noreferrer">
                    {rest ? restName(x.symbol) : x.symbol}
                  </a>
                  <span className="tr-hype">
                    {leave ? 'got ' : sell ? 'got ' : rest ? 'moved ' : 'spent '}
                    {hype(x.hype)}
                  </span>
                  <span className={`tr-mult ${sell ? ((x.mult ?? 1) >= 1 ? 'up' : 'down') : ''}`}>
                    {sell && !leave && x.mult !== undefined ? `${mult(x.mult)}, ${gain(x.mult, 0)}` : ''}
                    {sell && !leave && x.reason ? <em>{reasonWord[x.reason] || x.reason}</em> : null}
                    {rest ? <em>{x.reason || "Montra's own basket"}</em> : null}
                  </span>
                  <span className="tr-when dim">{ago(x.at, now)}</span>
                  <a className="tr-tx" href={txUrl(x.tx)} target="_blank" rel="noreferrer">
                    Transaction
                  </a>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section className="wrap block">
        <h2 className="h3">Why every trade is a new composite</h2>
        <p className="body body-wide">A Montra composite never changes what it holds. So when Dowser buys or sells, it makes a new composite with the new mix and moves the whole vault into it in the same transaction.</p>
        <p className="body body-wide">Each earlier composite stays on Montra as a record of what the vault held at that step, with one starter share left inside.</p>
        <p className="body body-wide">From DWSR8 on, each one is also named by its number, Dowser 8, Dowser 9 and so on, so the composite holding the vault is easy to find on Montra.</p>
      </section>
      <section className="wrap block">
        <h2 className="h3">Two minute checks</h2>
        {checks.length > 0 && (
          <p className="dim block-sub">
            {num(checks.length)} shown, {num(passed)} passed. To pass, a launch needs {rule.buyers} buyers and a price of at most {bar(rule.maxPx)} its first trade.
          </p>
        )}
        <FeedNote load={c} />
        {c.status === 'loading' && <p className="dim">Loading</p>}
        {c.status === 'ok' && !checks.length && (
          <p className="empty">
            No launch has reached the check yet{st ? `. Dowser started watching ${ago(st.startedAt, now)}` : ''}. Only launches with twelve buyers at forty seconds get this far.
          </p>
        )}
        {checks.length > 0 && (
          <div className="checks" role="table" aria-label="Two minute checks">
            <div className="ck ck-head" role="row">
              <span>Coin</span>
              <span>Buyers</span>
              <span>Price</span>
              <span>Result</span>
              <span>Time, UTC</span>
            </div>
            {checks.map((x, i) => {
              const bOk = x.buyers >= rule.buyers;
              const pOk = x.px !== null && x.px <= rule.maxPx;
              return (
                <div key={i} role="row" className="ck">
                  <a className="ck-sym" href={tokenUrl(x.token)} target="_blank" rel="noreferrer">
                    {x.symbol}
                  </a>
                  <span className="ck-buyers">
                    <b className={bOk ? '' : 'down'}>{x.buyers}</b>
                    <span className="ck-gauge" aria-hidden>
                      <i className={bOk ? 'ok' : ''} style={{ width: `${Math.min(100, (x.buyers / (rule.buyers * 2)) * 100)}%` }} />
                      <u />
                    </span>
                  </span>
                  <span className={`ck-px ${x.px === null ? 'dim' : pOk ? '' : 'down'}`}>{x.px === null ? 'none' : mult(x.px)}</span>
                  <span className="ck-res">
                    <span className={`pill ${x.pass ? 'pill-pass' : ''}`}>{x.pass ? 'Passed' : 'Skipped'}</span>
                    {whyWords(x, rule.buyers, rule.maxPx, rounds.some((b) => b.kind === 'buy' && b.token.toLowerCase() === x.token.toLowerCase())).replace(/^Passed( the check)?\.\s?/, '').replace(/^Dowser was still in watch mode\.$/, 'In watch mode, not bought.')}
                  </span>
                  <span className="ck-time dim">{day(x.at)} {clock(x.at)}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
