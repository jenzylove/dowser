import { useEffect, useState } from 'react';
import { formatUnits, parseEther, type Address } from 'viem';
import { Kicker } from '../components/Shell';
import { FeedNote, modeLine, modeWord } from '../components/Live';
import { CONTRACTS, FEED_DOWN, isLive, useFeedState, useNow } from '../lib/data';
import { addrUrl, ago, bar, dur, hype, mult, pct, short, tokenUrl, txUrl } from '../lib/format';
import { connect, hasWallet, plainError, publicClient, walletClient } from '../lib/chain';
import { compositeAbi, vaultAbi } from '../lib/vault';
import { buyWithHype } from '../lib/buy';
import type { FeedPosition, FeedState } from '../lib/types';

// Position of a multiple on the 0.5x to 5x scale, log spaced, as a percent.
const at = (m: number, lo: number, hi: number) => Math.min(100, Math.max(0, ((Math.log(m) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))) * 100));

function PositionRow({ p, s, now }: { p: FeedPosition; s: FeedState; now: number }) {
  const lo = s.rule.sl;
  const hi = s.rule.tp;
  const m = p.price / p.entryPrice;
  const peakM = p.peak / p.entryPrice;
  const stopM = p.exitLine / p.entryPrice;
  const left = Math.max(0, p.endsAt - now);
  const toStop = p.price > 0 ? 1 - p.exitLine / p.price : 0;
  return (
    <li className="pos">
      <div className="pos-id">
        <a className="pos-sym display" href={tokenUrl(p.token)} target="_blank" rel="noreferrer">
          {p.symbol}
        </a>
        <p className="mono dim small">
          bought {ago(p.entryAt, now)}, {hype(p.spendHype)} in, worth {hype(p.valueHype)}
        </p>
      </div>
      <div className={`pos-mult mono ${m >= 1 ? 'water' : 'dust'}`}>{mult(m)}</div>
      <div className="pos-scale" aria-label={`${p.symbol} at ${mult(m)} of the buy price`}>
        <i className="ps-track" />
        <i className="ps-zone" style={{ left: `${at(Math.max(lo, stopM), lo, hi)}%`, width: `${at(Math.max(peakM, 1), lo, hi) - at(Math.max(lo, stopM), lo, hi)}%` }} />
        <span className="ps-mk ps-floor" style={{ left: '0%' }}>
          <b>floor {bar(lo)}</b>
        </span>
        <span className="ps-mk ps-entry" style={{ left: `${at(1, lo, hi)}%` }}>
          <b>buy</b>
        </span>
        <span className="ps-mk ps-stop" style={{ left: `${at(Math.max(lo, stopM), lo, hi)}%` }}>
          <b>stop {mult(stopM)}</b>
        </span>
        <span className="ps-mk ps-peak" style={{ left: `${at(Math.max(lo, peakM), lo, hi)}%` }}>
          <b>peak {mult(peakM)}</b>
        </span>
        <span className="ps-mk ps-target" style={{ left: '100%' }}>
          <b>target {bar(hi)}</b>
        </span>
        <span className="ps-now" style={{ left: `${at(Math.max(lo, Math.min(hi, m)), lo, hi)}%` }} />
      </div>
      <dl className="pos-dist mono">
        <div>
          <dt>To the stop</dt>
          <dd>{toStop > 0 ? `${pct(toStop, 0)} fall` : 'at it'}</dd>
        </div>
        <div>
          <dt>To the target</dt>
          <dd>{m < hi ? `${mult(hi / m)} more` : 'reached'}</dd>
        </div>
        <div>
          <dt>To the floor</dt>
          <dd>{m > lo ? `${pct(1 - lo / m, 0)} fall` : 'reached'}</dd>
        </div>
        <div>
          <dt>Time left</dt>
          <dd>{dur(left)}</dd>
        </div>
      </dl>
      <i className="pos-time" style={{ width: `${(left / s.rule.holdMs) * 100}%` }} aria-hidden />
    </li>
  );
}

function Wallet({ s }: { s?: FeedState }) {
  const vault = (s?.contracts.vault && isLive(s.contracts.vault) ? s.contracts.vault : CONTRACTS.vault) as Address;
  const [me, setMe] = useState<Address | null>(null);
  const [bal, setBal] = useState<{ raw: bigint; dec: number } | null>(null);
  const [amt, setAmt] = useState('0.01');
  const [busy, setBusy] = useState<'' | 'in' | 'out'>('');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'warn'; text: string; tx?: string } | null>(null);

  const read = async (a: Address) => {
    try {
      const [raw, dec] = await Promise.all([
        publicClient.readContract({ address: vault, abi: vaultAbi, functionName: 'balanceOf', args: [a] }),
        publicClient.readContract({ address: vault, abi: vaultAbi, functionName: 'decimals' }).catch(() => 18),
      ]);
      setBal({ raw, dec: Number(dec) });
    } catch {
      setMsg({ tone: 'warn', text: 'Your DOWSER balance could not be read just now.' });
    }
  };
  useEffect(() => {
    if (me) read(me);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);

  const join = async () => {
    setMsg(null);
    try {
      setMe(await connect());
    } catch (e) {
      setMsg({ tone: 'warn', text: plainError(e) });
    }
  };

  const deposit = async () => {
    if (!me) return;
    setMsg(null);
    let value: bigint;
    try {
      value = parseEther(amt || '0');
    } catch {
      return setMsg({ tone: 'warn', text: 'Type an amount of HYPE, like 0.05.' });
    }
    if (value <= 0n) return setMsg({ tone: 'warn', text: 'Type an amount of HYPE, like 0.05.' });
    setBusy('in');
    try {
      const tx = await buyWithHype(walletClient(me), publicClient, me, value);
      await publicClient.waitForTransactionReceipt({ hash: tx });
      setMsg({ tone: 'ok', text: 'Done. Your DOWSER is in your wallet. Any HYPE not spent came back in the same transaction.', tx });
      read(me);
    } catch (e) {
      setMsg({ tone: 'warn', text: plainError(e) });
    } finally {
      setBusy('');
    }
  };

  const withdraw = async () => {
    if (!me || !bal || bal.raw === 0n) return;
    setMsg(null);
    setBusy('out');
    try {
      const composite = await publicClient.readContract({ address: vault, abi: vaultAbi, functionName: 'current' });
      const assets = await publicClient.readContract({ address: composite, abi: compositeAbi, functionName: 'assets' });
      const tx = await walletClient(me).writeContract({
        address: vault,
        abi: vaultAbi,
        functionName: 'withdrawInKind',
        args: [bal.raw, me, 0n, assets.map(() => 0n)],
        account: me,
        chain: publicClient.chain,
      });
      await publicClient.waitForTransactionReceipt({ hash: tx });
      setMsg({ tone: 'ok', text: 'Done. Your share of the cash and of every coin is in your wallet.', tx });
      read(me);
    } catch (e) {
      setMsg({ tone: 'warn', text: plainError(e) });
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="wallet">
      <h3 className="display">In and out</h3>
      <p className="dim">No owner, no fee, no pause. You can take your share out at any time, even if the keeper stops.</p>
      {!me ? (
        <button className="btn btn-water wide" onClick={join} disabled={!hasWallet()}>
          {hasWallet() ? 'Connect wallet' : 'No wallet in this browser'}
        </button>
      ) : (
        <>
          <p className="wallet-me mono">
            {short(me)}
            <span>
              {bal ? (
                <>
                  <b>{Number(formatUnits(bal.raw, bal.dec)).toLocaleString('en-US', { maximumFractionDigits: 4 })}</b> DOWSER
                </>
              ) : (
                'reading'
              )}
            </span>
          </p>
          <div className="wallet-act">
            <label className="amount">
              <input value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ''))} inputMode="decimal" aria-label="HYPE to put in" />
              <span className="mono">HYPE</span>
            </label>
            <button className="btn btn-water" onClick={deposit} disabled={!!busy}>
              {busy === 'in' ? 'Waiting for the chain' : 'Put in'}
            </button>
          </div>
          <button className="btn wide" onClick={withdraw} disabled={!!busy || !bal || bal.raw === 0n}>
            {busy === 'out' ? 'Waiting for the chain' : 'Take all out, in kind'}
          </button>
          <p className="mono dim small">Taking out in kind sends you your share of the cash and of each coin as it is, with no swap.</p>
        </>
      )}
      {msg && (
        <p className={`note ${msg.tone === 'warn' ? 'note-warn' : ''}`}>
          {msg.text}{' '}
          {msg.tx && (
            <a href={txUrl(msg.tx)} target="_blank" rel="noreferrer">
              See the transaction
            </a>
          )}
        </p>
      )}
    </div>
  );
}

export default function Vault() {
  const s = useFeedState();
  const now = useNow(1000);
  const st = s.status === 'ok' ? s.data : undefined;
  const slots = st ? Array.from({ length: 5 }, (_, i) => st.positions[i]) : [];
  return (
    <>
      <section className="page page-head vault-head">
        <Kicker n="Vault">{st ? `${modeWord(st)}. ${modeLine(st)}` : 'DOWSER'}</Kicker>
        <h1 className="display h1">{st ? <>Round {st.round}.</> : 'The vault.'}</h1>
        {st && (
          <p className="lede">
            {st.positions.length
              ? `Holding ${st.positions.length} of 5 coins and cash, as one Montra composite.`
              : 'All cash right now, as one Montra composite. It buys the next launch that passes the two minute check.'}{' '}
            <a href={addrUrl(st.composite)} target="_blank" rel="noreferrer" className="mono small">
              Composite {short(st.composite)}
            </a>
          </p>
        )}
        {s.status === 'ok' && <FeedNote load={s} />}
        {s.status === 'loading' && <p className="mono dim">Reading the keeper</p>}
      </section>

      <section className="section vault-body">
        <div className="vault-main">
          {st && (
            <dl className="nav-figs">
              <div>
                <dt className="mono">Value, all in</dt>
                <dd className="display">{hype(st.vault.navHype)}</dd>
              </div>
              <div>
                <dt className="mono">Cash</dt>
                <dd className="display">{hype(st.vault.cashHype)}</dd>
              </div>
              <div>
                <dt className="mono">In coins</dt>
                <dd className="display">{hype(Math.max(0, st.vault.navHype - st.vault.cashHype))}</dd>
              </div>
            </dl>
          )}
          {st && (
            <>
              <div className="slots" aria-label="Five slots">
                {slots.map((p, i) => (
                  <span key={i} className={p ? 'is-full' : ''}>
                    {p ? p.symbol : 'cash'}
                  </span>
                ))}
              </div>
              <h2 className="display h3">Open coins</h2>
              {st.positions.length ? (
                <ol className="positions">
                  {st.positions.map((p) => (
                    <PositionRow key={p.token} p={p} s={st} now={now} />
                  ))}
                </ol>
              ) : (
                <p className="empty serif">
                  No coin is held right now. {st.mode === 'watch' ? 'The keeper is watching, so it buys nothing yet.' : 'The next pass at two minutes fills a slot.'}
                </p>
              )}
              <h2 className="display h3">Being recorded now</h2>
              {st.recording.length ? (
                <ul className="recs mono">
                  {st.recording.map((r) => {
                    const age = now - r.launchedAt;
                    return (
                      <li key={r.token}>
                        <span className="rec-dot" />
                        <b>{r.symbol}</b>
                        <span>{r.buyers} buyers at forty seconds</span>
                        <span className="rec-age">
                          <i style={{ width: `${Math.min(100, (age / st.rule.checkMs) * 100)}%` }} />
                          {age < st.rule.checkMs ? `${dur(age)} old, check in ${dur(st.rule.checkMs - age)}` : `${dur(age)} old`}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="empty serif">Nothing is being recorded this second. A launch with twelve buyers at forty seconds starts a record.</p>
              )}
            </>
          )}
          {s.status === 'down' && <p className="empty serif">{FEED_DOWN} The vault itself is on chain and you can still take your share out.</p>}
        </div>
        <aside className="vault-side">
          <Wallet s={st} />
          <p className="mono dim small vault-addr">
            DOWSER is the vault's own token, at{' '}
            <a href={addrUrl(st?.contracts.vault || CONTRACTS.vault)} target="_blank" rel="noreferrer">
              {short(st?.contracts.vault || CONTRACTS.vault)}
            </a>
          </p>
        </aside>
      </section>
    </>
  );
}
