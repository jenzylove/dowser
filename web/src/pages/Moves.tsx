import { Kicker } from '../components/Shell';
import { FeedNote, modeLine, modeWord, whyWords } from '../components/Live';
import { useChecks, useFeedState, useNow, useRounds } from '../lib/data';
import { ago, bar, clock, gain, hype, mult, num, tokenUrl, txUrl } from '../lib/format';
import { RULE } from '../lib/rule';

const reasonWord: Record<string, string> = { target: 'hit the target', floor: 'hit the floor', trail: 'trailing stop', time: 'six hours up' };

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
      <section className="page page-head">
        <Kicker n="Moves">The live audit trail</Kicker>
        <h1 className="display h1">Every check. Every trade.</h1>
        <p className="lede">Each buy and each sale is a new Montra composite, linked to its transaction. Below them, every launch that reached the two minute check, pass or not.</p>
        {st && (
          <p className={`mode-line mono hs-${st.mode}`}>
            <span className="dot-live" /> {modeWord(st)}. {modeLine(st)}
          </p>
        )}
      </section>

      <section className="section moves-sec">
        <h2 className="display h2">Trades</h2>
        <FeedNote load={r} />
        {r.status === 'ok' && !rounds.length && (
          <p className="empty serif">
            No trade yet. {st?.mode === 'watch' ? 'The keeper is watching, so nothing is sent.' : 'The first pass at two minutes shows here.'}
          </p>
        )}
        {rounds.length > 0 && (
          <ol className="trades">
            {rounds.map((x) => {
              const sell = x.kind.includes('sell');
              return (
                <li key={`${x.round}${x.tx}`} className={`trade ${sell ? 'is-sell' : 'is-buy'}${x.kind.startsWith('trial') ? ' is-trial' : ''}`}>
                  <span className="tr-round mono">#{x.round}</span>
                  <span className="tr-kind mono">{x.kind}</span>
                  <a className="tr-sym display" href={tokenUrl(x.token)} target="_blank" rel="noreferrer">
                    {x.symbol}
                  </a>
                  <span className="tr-hype mono">
                    {sell ? 'got ' : 'spent '}
                    {hype(x.hype)}
                  </span>
                  <span className={`tr-mult mono ${sell ? ((x.mult ?? 1) >= 1 ? 'water' : 'dust') : 'dim'}`}>
                    {sell && x.mult !== undefined ? `${mult(x.mult)} ${gain(x.mult, 0)}` : ''}
                  </span>
                  <span className="tr-why">{sell && x.reason ? reasonWord[x.reason] || x.reason : ''}</span>
                  <span className="tr-when mono dim">{ago(x.at, now)}</span>
                  <a className="tr-tx mono" href={txUrl(x.tx)} target="_blank" rel="noreferrer">
                    tx
                  </a>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section className="section checks-sec">
        <div className="checks-head">
          <h2 className="display h2">Two minute checks</h2>
          {checks.length > 0 && (
            <p className="mono dim">
              {num(checks.length)} shown, {num(passed)} passed. The bars: {rule.buyers} buyers, at most {bar(rule.maxPx)}.
            </p>
          )}
        </div>
        <FeedNote load={c} />
        {c.status === 'ok' && !checks.length && (
          <p className="empty serif">
            No launch has reached the check yet{st ? `; the keeper started ${ago(st.startedAt, now)}` : ''}. Only launches with twelve buyers at forty seconds get this far.
          </p>
        )}
        {checks.length > 0 && (
          <div className="checks" role="table" aria-label="Two minute checks">
            <div className="ck ck-head mono" role="row">
              <span>Time, UTC</span>
              <span>Coin</span>
              <span>Buyers</span>
              <span>Price</span>
              <span>Result</span>
            </div>
            {checks.map((x, i) => {
              const bOk = x.buyers >= rule.buyers;
              const pOk = x.px !== null && x.px <= rule.maxPx;
              return (
                <div key={i} role="row" className={`ck ${x.pass ? 'is-pass' : ''}`}>
                  <span className="mono dim">{clock(x.at)}</span>
                  <a className="ck-sym mono" href={tokenUrl(x.token)} target="_blank" rel="noreferrer">
                    {x.symbol}
                  </a>
                  <span className="ck-gauge">
                    <i className={bOk ? 'ok' : ''} style={{ width: `${Math.min(100, (x.buyers / (rule.buyers * 2)) * 100)}%` }} />
                    <b className="ck-bar" style={{ left: '50%' }} />
                    <em className="mono">{x.buyers}</em>
                  </span>
                  <span className={`ck-px mono ${x.px === null ? 'dim' : pOk ? '' : 'warn-text'}`}>{x.px === null ? 'none' : mult(x.px)}</span>
                  <span className={`ck-res ${x.pass ? 'water' : ''}`}>{whyWords(x, rule.buyers, rule.maxPx, st?.mode)}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
