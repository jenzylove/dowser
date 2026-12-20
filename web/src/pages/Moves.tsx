import { Kicker, Note } from '../components/Shell';
import Reveal from '../components/Reveal';
import { isLive, useRounds } from '../lib/data';
import { addrUrl, ago, num, pct, short, tokenUrl, txUrl, when } from '../lib/format';

export default function Moves() {
  const r = useRounds();
  if (r.status === 'loading') return <section className="page page-head" />;
  const rounds = r.status === 'ok' ? r.data.slice().sort((a, b) => b.round - a.round) : [];
  return (
    <>
      <section className="page page-head">
        <Kicker n="Moves">Round history</Kicker>
        <h1 className="display h1">Every round, every move, every transaction.</h1>
        <p className="lede">Each round is a new Montra composite. Coins that stay are never traded. Only what leaves is sold and only what comes in is bought.</p>
      </section>
      <section className="section traverse-wrap">
        {!rounds.length ? (
          <Note>{r.status === 'error' ? 'The round history could not be read just now. Try again in a minute.' : 'No round has moved yet. The first one shows here when it lands.'}</Note>
        ) : (
          <ol className="traverse">
            {rounds.map((x) => (
              <Reveal as="div" key={x.round} className="station" threshold={0.1}>
                <div className="station-mark" aria-hidden>
                  <i />
                </div>
                <div className="station-head">
                  <h2 className="serif">Round {x.round}</h2>
                  <p className="mono dim">
                    {[`${when(x.at)}, ${ago(x.at)}`, x.turnover !== undefined ? `turnover ${pct(x.turnover)}` : '', x.costHype ? `cost ${num(x.costHype, 4)} HYPE` : '']
                      .filter(Boolean)
                      .join('  ·  ')}
                  </p>
                  <p className="mono tx-line">
                    {isLive(x.composite) && (
                      <a href={addrUrl(x.composite)} target="_blank" rel="noreferrer">
                        Composite {short(x.composite)}
                      </a>
                    )}
                    {x.createTx && (
                      <a href={txUrl(x.createTx)} target="_blank" rel="noreferrer">
                        Created
                      </a>
                    )}
                    {x.rollTx ? (
                      <a href={txUrl(x.rollTx)} target="_blank" rel="noreferrer">
                        Rolled
                      </a>
                    ) : (
                      <span className="dim">Roll not landed yet</span>
                    )}
                  </p>
                </div>
                <ul className="mv-list">
                  {x.added.map((a) => (
                    <li key={'a' + a.address} className="mv-item mv-add">
                      <i className="mv-icon" />
                      <a className="mono" href={tokenUrl(a.address)} target="_blank" rel="noreferrer">
                        Added {a.symbol}
                      </a>
                      <span>{a.reason}</span>
                    </li>
                  ))}
                  {x.dropped.map((a) => (
                    <li key={'d' + a.address} className="mv-item mv-drop">
                      <i className="mv-icon" />
                      <a className="mono" href={tokenUrl(a.address)} target="_blank" rel="noreferrer">
                        Dropped {a.symbol}
                      </a>
                      <span>{a.reason}</span>
                    </li>
                  ))}
                  {x.trimmed.map((a) => (
                    <li key={'t' + a.address} className="mv-item mv-trim">
                      <i className="mv-icon" />
                      <span className="mono">
                        Trimmed {a.symbol} {pct(a.from)} to {pct(a.to)}
                      </span>
                      <span>{a.reason}</span>
                    </li>
                  ))}
                  {!x.added.length && !x.dropped.length && !x.trimmed.length && <li className="mv-item dim">No coin changed this round.</li>}
                </ul>
                {x.waiting && <Note tone="warn">{x.waitReason || x.reason || 'This roll is waiting for prices to settle. It retries on its own.'}</Note>}
              </Reveal>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
