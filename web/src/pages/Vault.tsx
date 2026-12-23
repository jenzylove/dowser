import { useEffect, useState } from 'react';
import { formatUnits, parseEther, type Address } from 'viem';
import { Eyebrow } from '../components/Shell';
import { FeedNote, modeLine, modeWord } from '../components/Live';
import { CONTRACTS, FEED_DOWN, compositeUrl, isLive, useFeedState, useNow } from '../lib/data';
import { addrUrl, ago, bar, dur, hype, mult, pct, short, tokenUrl, txUrl } from '../lib/format';
import { plainError, publicClient, walletClient } from '../lib/chain';
import { useWallet } from '../lib/wallet';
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

function Wallet({ s }: { s?: FeedState }) {
  const vault = (s?.contracts.vault && isLive(s.contracts.vault) ? s.contracts.vault : CONTRACTS.vault) as Address;
  const w = useWallet();
  const me = w.me;
  const [bal, setBal] = useState<{ raw: bigint; dec: number } | null>(null);
  const [amt, setAmt] = useState('0.01');
  const [busy, setBusy] = useState<'' | 'in' | 'out'>('');
  const [tab, setTab] = useState<'in' | 'out'>('in');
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
    await w.connect();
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

  const nav = s?.vault.navHype || 0;
  const supply = Number(s?.vault.supply || 0);
  const n = Number(amt || 0);
  const gets = nav > 0 && supply > 0 && n > 0 ? (n / nav) * supply : 0;
  const mine = bal ? Number(formatUnits(bal.raw, bal.dec)) : 0;
  const worth = supply > 0 ? (mine / supply) * nav : 0;
  const whole = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: x < 100 ? 2 : 0 });
  const connectBtn = (
    <button className="btn wide" onClick={join} disabled={w.busy}>
      {w.busy ? 'Check your wallet' : 'Connect wallet'}
    </button>
  );

  return (
    <div className="wallet">
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'in'} className={tab === 'in' ? 'on' : ''} onClick={() => setTab('in')}>
          Put in
        </button>
        <button role="tab" aria-selected={tab === 'out'} className={tab === 'out' ? 'on' : ''} onClick={() => setTab('out')}>
          Take out
        </button>
      </div>
      {tab === 'in' ? (
        <>
          <label className="amount">
            <span className="amount-lbl">You put in</span>
            <input value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ''))} inputMode="decimal" aria-label="HYPE to put in" />
            <b>HYPE</b>
          </label>
          <p className="quote">
            <span>You get about</span>
            <b>{gets ? `${whole(gets)} DOWSER` : 'DOWSER'}</b>
          </p>
          {me ? (
            <button className="btn wide" onClick={deposit} disabled={!!busy}>
              {busy === 'in' ? 'Waiting for the chain' : 'Put in'}
            </button>
          ) : (
            connectBtn
          )}
          <p className="wallet-fine">No fee and no lock. Any HYPE not spent comes back in the same transaction.</p>
        </>
      ) : (
        <>
          <p className="quote quote-top">
            <span>Your DOWSER</span>
            <b>{me ? (bal ? whole(mine) : 'Reading') : 'Connect to see'}</b>
          </p>
          <p className="quote">
            <span>Worth about</span>
            <b>{me && bal ? hype(worth) : 'HYPE'}</b>
          </p>
          {me ? (
            <button className="btn wide" onClick={withdraw} disabled={!!busy || !bal || bal.raw === 0n}>
              {busy === 'out' ? 'Waiting for the chain' : 'Take all out'}
            </button>
          ) : (
            connectBtn
          )}
          <p className="wallet-fine">You receive your share of the cash and of each coin as it is, with no swap. It works even if the keeper stops.</p>
        </>
      )}
      {me && <p className="wallet-who">Connected as {short(me)}</p>}
      {!msg && w.error && <p className="note note-warn">{w.error}</p>}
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
  const vault = st?.contracts.vault && isLive(st.contracts.vault) ? st.contracts.vault : CONTRACTS.vault;
  return (
    <>
      <section className="wrap vault-grid vault-top">
        <aside className="vault-side">
          <Wallet s={st} />
          <p className="dim small vault-addr">
            DOWSER is the vault's own token, at{' '}
            <a href={addrUrl(vault)} target="_blank" rel="noreferrer">
              {short(vault)}
            </a>
            {st && (
              <>
                . This round's composite is{' '}
                <a href={addrUrl(st.composite)} target="_blank" rel="noreferrer">
                  {short(st.composite)}
                </a>
              </>
            )}
            .
          </p>
        </aside>
        <div className="vault-main">
          <div className="vault-head">
            <Eyebrow>{st ? `The vault, round ${st.round}` : 'The vault'}</Eyebrow>
            <h1 className="vault-nav">{st ? hype(st.vault.navHype) : 'The vault'}</h1>
            {st && (
              <p className="lede">
                {st.positions.length
                  ? `Held as one Montra composite: ${st.positions.length} of 5 coins plus cash.`
                  : 'All cash right now, held as one Montra composite. It buys the next launch that passes the two minute check.'}
              </p>
            )}
            {st && (
              <p className="status">
                <span className={`dot${st.mode === 'live' ? '' : ' dot-idle'}`} />
                <b>{modeWord(st)}.</b> {modeLine(st)}
              </p>
            )}
            {s.status === 'ok' && <FeedNote load={s} />}
            {s.status === 'loading' && <p className="dim">Reading the keeper</p>}
          </div>
          {st && (
            <>
              <dl className="vstats">
                <div>
                  <dt>Cash</dt>
                  <dd>{hype(st.vault.cashHype)}</dd>
                </div>
                <div>
                  <dt>In coins</dt>
                  <dd>{hype(Math.max(0, st.vault.navHype - st.vault.cashHype))}</dd>
                </div>
                <div>
                  <dt>Coins held</dt>
                  <dd>{st.positions.length} of 5</dd>
                </div>
                <div>
                  <dt>This round on Montra</dt>
                  <dd>
                    <a href={compositeUrl(st.composite)} target="_blank" rel="noreferrer">
                      DWSR{st.round}
                    </a>
                  </dd>
                </div>
              </dl>
              <div className="mix" aria-label="What the vault holds, by value">
                {st.vault.navHype > 0 ? (
                  <>
                    <i className="mix-cash" style={{ flexGrow: Math.max(0.0001, st.vault.cashHype) }} />
                    {st.positions.map((p, i) => (
                      <i key={p.token} className={`mix-coin mix-${i % 5}`} style={{ flexGrow: Math.max(0.0001, p.valueHype) }} title={p.symbol} />
                    ))}
                  </>
                ) : (
                  <i className="mix-none" style={{ flexGrow: 1 }} />
                )}
              </div>
              <div className="slots" aria-label="Five slots">
                {slots.map((p, i) => (
                  <span key={i} className={p ? 'is-full' : ''}>
                    <em>Slot {i + 1}</em>
                    {p ? p.symbol : 'Cash'}
                  </span>
                ))}
              </div>
              <h2 className="h3">Coins held</h2>
              {st.positions.length ? (
                <ol className="positions">
                  {st.positions.map((p) => (
                    <PositionRow key={p.token} p={p} s={st} now={now} />
                  ))}
                </ol>
              ) : (
                <p className="empty">No coin is held right now. {st.mode === 'watch' ? 'The keeper is only watching, so it buys nothing yet.' : 'The next pass at two minutes fills a slot.'}</p>
              )}
              <h2 className="h3">Being recorded now</h2>
              {st.recording.length ? (
                <ul className="recs">
                  {st.recording.map((r) => {
                    const age = now - r.launchedAt;
                    return (
                      <li key={r.token}>
                        <b>{r.symbol}</b>
                        <span>{r.buyers} buyers at forty seconds</span>
                        <span className="rec-age">
                          <i style={{ width: `${Math.min(100, (age / st.rule.checkMs) * 100)}%` }} />
                        </span>
                        <span className="dim">{age < st.rule.checkMs ? `check in ${dur(st.rule.checkMs - age)}` : `${dur(age)} old`}</span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="empty">Nothing is being recorded this second. A launch with twelve buyers at forty seconds starts a record.</p>
              )}
            </>
          )}
          {s.status === 'down' && <p className="empty">{FEED_DOWN} The vault itself is on chain and you can still take your share out.</p>}
        </div>
      </section>
    </>
  );
}
