import { useEffect, useMemo, useState } from 'react';
import { formatEther, parseEther, type Address } from 'viem';
import Springs from '../components/Springs';
import { CoinFace } from '../components/Coin';
import { Kicker, Note } from '../components/Shell';
import { isLive, isStale, useRounds, useState_ } from '../lib/data';
import { addrUrl, ago, change, num, pct, short, tokenUrl, txUrl, until, when } from '../lib/format';
import { connect, plainError, publicClient, walletClient } from '../lib/chain';
import { vaultAbi } from '../lib/vault';
import { buyWithHype } from '../lib/buy';
import type { BasketCoin, State } from '../lib/types';
import { springsFrom } from './Landing';

function Evidence({ c }: { c: BasketCoin }) {
  const e = c.evidence || {};
  const rows: [string, string][] = [];
  if (e.holders !== undefined) rows.push(['Holders', num(e.holders)]);
  if (e.buyers6h !== undefined) rows.push(['New buyers, 6 h', num(e.buyers6h)]);
  if (e.finders !== undefined) rows.push(['Finders holding', num(e.finders)]);
  if (e.snipersShare !== undefined) rows.push(['Snipers share', pct(e.snipersShare)]);
  if (e.bundleShare !== undefined) rows.push(['Bundle share', pct(e.bundleShare)]);
  if (e.top10Share !== undefined) rows.push(['Top 10 hold', pct(e.top10Share)]);
  if (e.mcapHype !== undefined) rows.push(['Market cap', `${num(e.mcapHype)} HYPE`]);
  if (e.changeSinceEntry !== undefined) rows.push(['Since entry', change(e.changeSinceEntry)]);
  return (
    <dl className="ev mono">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd className={k === 'Since entry' ? (e.changeSinceEntry! > 0 ? 'water' : 'dust') : ''}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function VaultPanel({ state }: { state: State }) {
  const vault = state.contracts.vault as Address;
  const open = isLive(vault);
  const [account, setAccount] = useState<Address | null>(null);
  const [mine, setMine] = useState<bigint | null>(null);
  const [mode, setMode] = useState<'buy' | 'withdraw'>('buy');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'calm' | 'warn'; text: string; tx?: string } | null>(null);

  const readMine = async (a: Address) => {
    try {
      setMine(await publicClient.readContract({ address: vault, abi: vaultAbi, functionName: 'balanceOf', args: [a] }));
    } catch {
      setMine(null);
    }
  };
  useEffect(() => {
    if (open && account) readMine(account);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, account]);

  const doConnect = async () => {
    setMsg(null);
    try {
      setAccount(await connect());
    } catch (e) {
      setMsg({ tone: 'warn', text: plainError(e) });
    }
  };

  const submit = async () => {
    if (!account) return;
    setMsg(null);
    let value: bigint;
    try {
      value = parseEther(amount || '0');
    } catch {
      return setMsg({ tone: 'warn', text: 'Type an amount like 0.5.' });
    }
    if (value <= 0n) return setMsg({ tone: 'warn', text: 'Type an amount above zero.' });
    if (mode === 'withdraw' && mine !== null && value > mine) return setMsg({ tone: 'warn', text: 'That is more Dowser than you hold.' });
    setBusy(true);
    try {
      const w = walletClient(account);
      const hash =
        mode === 'buy'
          ? await buyWithHype(w, vault, account, value)
          : await w.writeContract({ address: vault, abi: vaultAbi, functionName: 'withdraw', args: [value, account] });
      setMsg({ tone: 'calm', text: 'Sent. Waiting for the chain.', tx: hash });
      const rc = await publicClient.waitForTransactionReceipt({ hash });
      if (rc.status === 'success') {
        setMsg({ tone: 'calm', text: mode === 'buy' ? 'Done. Your Dowser is in your wallet.' : 'Done. Your share of the basket is in your wallet.', tx: hash });
        setAmount('');
        readMine(account);
      } else setMsg({ tone: 'warn', text: 'The chain refused it. Nothing was taken except gas.', tx: hash });
    } catch (e) {
      setMsg({ tone: 'warn', text: plainError(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="vault" aria-label="Vault">
      <p className="kicker mono">
        <span className="kicker-n">Vault</span>
        <span className="kicker-rule" />
      </p>
      <dl className="vault-stats mono">
        <div>
          <dt>Holders</dt>
          <dd>{open ? num(state.vault.holders) : '0'}</dd>
        </div>
        <div>
          <dt>Value</dt>
          <dd>{open ? `${num(state.vault.navHype, 2)} HYPE` : '0 HYPE'}</dd>
        </div>
        <div>
          <dt>Dowser supply</dt>
          <dd>{open ? num(Number(formatEther(BigInt(state.vault.totalSupply || '0'))), 4) : '0'}</dd>
        </div>
      </dl>
      {!open ? (
        <>
          <div className="vault-actions">
            <button className="btn btn-water" disabled>
              Buy
            </button>
            <button className="btn btn-ghost" disabled>
              Withdraw
            </button>
          </div>
          <p className="vault-note">The vault opens with round one.</p>
        </>
      ) : !account ? (
        <>
          <button className="btn btn-water wide" onClick={doConnect}>
            Connect wallet
          </button>
          <p className="vault-note">Buy pays HYPE and the vault buys the whole basket for you. Withdraw takes your share out any time.</p>
        </>
      ) : (
        <>
          <p className="vault-me mono">
            {short(account)}
            {mine !== null && <span> holds {num(Number(formatEther(mine)), 4)} Dowser</span>}
          </p>
          <div className="seg" role="tablist">
            <button role="tab" aria-selected={mode === 'buy'} className={mode === 'buy' ? 'is-on' : ''} onClick={() => setMode('buy')}>
              Buy
            </button>
            <button role="tab" aria-selected={mode === 'withdraw'} className={mode === 'withdraw' ? 'is-on' : ''} onClick={() => setMode('withdraw')}>
              Withdraw
            </button>
          </div>
          <label className="amount">
            <input inputMode="decimal" placeholder="0.0" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} />
            <span className="mono">{mode === 'buy' ? 'HYPE' : 'DOWSER'}</span>
          </label>
          <button className="btn btn-water wide" disabled={busy || !amount} onClick={submit}>
            {busy ? 'Waiting for your wallet' : mode === 'buy' ? 'Buy the basket' : 'Withdraw my share'}
          </button>
        </>
      )}
      {msg && (
        <p className={`note note-${msg.tone}`}>
          {msg.text}{' '}
          {msg.tx && (
            <a href={txUrl(msg.tx)} target="_blank" rel="noreferrer">
              View it
            </a>
          )}
        </p>
      )}
      {open && (
        <p className="vault-addr mono">
          <a href={addrUrl(vault)} target="_blank" rel="noreferrer">
            Vault {short(vault)}
          </a>
        </p>
      )}
    </aside>
  );
}

export default function Basket() {
  const s = useState_();
  const r = useRounds();
  const last = r.status === 'ok' ? r.data.slice().sort((a, b) => b.round - a.round)[0] : undefined;
  const state = s.status === 'ok' ? s.data : undefined;
  const springs = useMemo(() => springsFrom(state, last), [state, last]);
  const [focus, setFocus] = useState<string | null>(null);

  if (s.status === 'loading') return <section className="page page-head" />;
  if (!state)
    return (
      <section className="page page-head">
        <Kicker n="Basket">The live basket</Kicker>
        <h1 className="display h1">No basket yet.</h1>
        <Note>{s.status === 'error' ? 'The basket could not be read just now. Try again in a minute.' : 'The basket is published with round one. It shows here the moment it lands.'}</Note>
      </section>
    );

  const coins = state.basket.slice().sort((a, b) => b.weight - a.weight);
  const inCoins = coins.reduce((a, c) => a + c.weight, 0);
  const cash = 1 - inCoins;

  const pick = (id: string) => {
    const el = document.getElementById(`coin-${id.replace(/dust$/, '')}`);
    if (el) {
      setFocus(id);
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  return (
    <>
      <section className="page page-head basket-head">
        <div className="bh-text">
          <Kicker n={`Round ${state.round}`}>The live basket</Kicker>
          <h1 className="display h1">{coins.length} springs, found by their buyers.</h1>
          <p className="lede">
            Core coins have regular buyers every day. Rising coins are new launches that earned a slot. Each one is here for the reason written beside it.
          </p>
          <p className="mono dim meta-line">
            {isStale(state) ? <span className="warn-text">This view is late. Showing the last good data. </span> : null}
            Engine view {when(state.generatedAt)}, {ago(state.generatedAt)}. Next check {until(state.nextCheckAt)}.
            {isLive(state.composite) && (
              <>
                {' '}
                Composite{' '}
                <a href={addrUrl(state.composite)} target="_blank" rel="noreferrer">
                  {short(state.composite)}
                </a>
                .
              </>
            )}
          </p>
        </div>
        <VaultPanel state={state} />
      </section>

      <section className="basket-map">
        <Springs springs={springs} onPick={pick} seed={`round${state.round}`} region={{ x0: 0.06, x1: 0.94, y0: 0.12, y1: 0.86 }} />
      </section>

      <section className="section coins">
        <div className="coins-head mono">
          <span>Coin</span>
          <span>Weight</span>
          <span>Why it is in</span>
        </div>
        <ol className="coin-list">
          {coins.map((c) => (
            <li key={c.address} id={`coin-${c.address}`} className={`coin-row${focus === c.address ? ' is-focus' : ''}`}>
              <div className="coin-id">
                <CoinFace symbol={c.symbol} imageUrl={c.imageUrl} size={36} />
                <div>
                  <p className="coin-sym serif">{c.symbol}</p>
                  <p className="mono dim small">
                    <span className={`layer layer-${c.layer}`}>{c.layer === 'core' ? 'Core' : 'Rising'}</span>
                    {c.enteredRound !== undefined && <> since round {c.enteredRound}</>}
                  </p>
                </div>
              </div>
              <div className="coin-w">
                <span className="mono">{pct(c.weight, 1)}</span>
                <span className="level" aria-hidden>
                  <i style={{ width: `${Math.min(100, (c.weight / 0.16) * 100)}%` }} />
                </span>
              </div>
              <div className="coin-why">
                <p>{c.reason}</p>
                <Evidence c={c} />
                <p className="coin-links mono">
                  <a href={tokenUrl(c.address)} target="_blank" rel="noreferrer">
                    Montra page
                  </a>
                  <a href={addrUrl(c.address)} target="_blank" rel="noreferrer">
                    {short(c.address)}
                  </a>
                </p>
              </div>
            </li>
          ))}
          {cash > 0.005 && (
            <li className="coin-row coin-cash">
              <div className="coin-id">
                <span className="coin-face" style={{ width: 36, height: 36 }}>
                  <span>H</span>
                </span>
                <div>
                  <p className="coin-sym serif">HYPE</p>
                  <p className="mono dim small">held as HYPE</p>
                </div>
              </div>
              <div className="coin-w">
                <span className="mono">{pct(cash, 1)}</span>
                <span className="level" aria-hidden>
                  <i style={{ width: `${Math.min(100, (cash / 0.16) * 100)}%` }} />
                </span>
              </div>
              <div className="coin-why">
                <p>The part not yet placed in coins waits as HYPE for the next entries.</p>
              </div>
            </li>
          )}
        </ol>
      </section>

      <section className="section watching">
        <Kicker n="Watching">Close, but not in yet</Kicker>
        {state.watching?.length ? (
          <ul className="watch-list">
            {state.watching.map((w) => (
              <li key={w.address}>
                <CoinFace symbol={w.symbol} imageUrl={w.imageUrl} size={26} />
                <a className="mono watch-sym" href={tokenUrl(w.address)} target="_blank" rel="noreferrer">
                  {w.symbol}
                </a>
                <span>{w.reason}</span>
              </li>
            ))}
          </ul>
        ) : (
          <Note>No coin is close right now.</Note>
        )}
      </section>
    </>
  );
}
