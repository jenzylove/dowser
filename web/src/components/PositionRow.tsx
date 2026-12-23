import { ago, bar, dur, hype, mult, pct, tokenUrl } from '../lib/format';
import type { FeedPosition, FeedState } from '../lib/types';

// Position of a multiple on the 0.5x to 5x scale, log spaced, as a percent.
const at = (m: number, lo: number, hi: number) => Math.min(100, Math.max(0, ((Math.log(m) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))) * 100));

export default function PositionRow({ p, s, now }: { p: FeedPosition; s: FeedState; now: number }) {
  const lo = s.rule.sl;
  const hi = s.rule.tp;
  const m = p.price / p.entryPrice;
  const peakM = p.peak / p.entryPrice;
  const stopM = p.exitLine / p.entryPrice;
  const left = Math.max(0, p.endsAt - now);
  const toStop = p.price > 0 ? 1 - p.exitLine / p.price : 0;
  return (
    <li className="pos">
      <div className="pos-top">
        <a className="pos-sym" href={tokenUrl(p.token)} target="_blank" rel="noreferrer">
          {p.symbol}
        </a>
        <span className={`pos-mult ${m >= 1 ? 'up' : 'down'}`}>{mult(m)}</span>
      </div>
      <p className="dim small">
        Bought {ago(p.entryAt, now)}. {hype(p.spendHype)} in, worth {hype(p.valueHype)} now.
      </p>
      <div className="pos-scale" aria-label={`${p.symbol} at ${mult(m)} of the buy price`}>
        <i className="ps-track" />
        <i className="ps-tick" style={{ left: `${at(1, lo, hi)}%` }} />
        <i className="ps-stop" style={{ left: `${at(Math.max(lo, stopM), lo, hi)}%` }} />
        <i className="ps-now" style={{ left: `${at(Math.max(lo, Math.min(hi, m)), lo, hi)}%` }} />
        <span className="ps-lbl" style={{ left: '0%' }}>
          sell at {bar(lo)}
        </span>
        <span className="ps-lbl ps-mid" style={{ left: `${at(1, lo, hi)}%` }}>
          buy price
        </span>
        <span className="ps-lbl ps-end" style={{ left: '100%' }}>
          sell at {bar(hi)}
        </span>
      </div>
      <dl className="pos-dist">
        <div>
          <dt>Peak so far</dt>
          <dd>{mult(peakM)}</dd>
        </div>
        <div>
          <dt>Sells if it falls to</dt>
          <dd>
            {mult(Math.max(lo, stopM))}
            <em>{toStop > 0 ? `${pct(toStop, 0)} below now` : 'it is there'}</em>
          </dd>
        </div>
        <div>
          <dt>To the target</dt>
          <dd>{m < hi ? `${mult(hi / m)} more` : 'reached'}</dd>
        </div>
        <div>
          <dt>Time left</dt>
          <dd>{dur(left)}</dd>
        </div>
      </dl>
    </li>
  );
}
