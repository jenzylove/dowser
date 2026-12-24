import { useEffect, useState } from 'react';
import { formatEther, formatUnits, parseEther, type Address } from 'viem';
import { CONTRACTS, FEED_DOWN, compositeUrl, isLive, useChecks, useFeedState, useNow } from '../lib/data';
import { addrUrl, ago, bar, hype, mult, num, restWords, short, txUrl } from '../lib/format';
import { whyWords } from '../components/Live';
import { plainError, publicClient, walletClient } from '../lib/chain';
import { Link } from '../lib/router';
import { useWallet } from '../lib/wallet';
import { compositeAbi, vaultAbi } from '../lib/vault';
import { buyWithHype, takeOutAsHype, waitingShares } from '../lib/buy';
import type { FeedCheck, FeedState } from '../lib/types';

type Bal = { raw: bigint; dec: number } | null;
const whole = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: x < 100 ? 2 : 0 });
/** HYPE left in the wallet after a put in, so the transaction fee is always covered. */
const KEEP_FOR_FEES = parseEther('0.005');
/** A wei amount as a plain number string, cut (never rounded up) to four places. */
const cut4 = (wei: bigint) => {
  const [a, b = ''] = formatEther(wei).split('.');
  const d = b.slice(0, 4).replace(/0+$/, '');
  return d ? `${a}.${d}` : a;
};

function Panel({ s, vault, bal, have, mine, worth, refresh }: { s?: FeedState; vault: Address; bal: Bal; have: bigint | null; mine: number; worth: number; refresh: () => void }) {
  const w = useWallet();
  const me = w.me;
  const [amt, setAmt] = useState('0.01');
  const [busy, setBusy] = useState<'' | 'in' | 'out' | 'hype'>('');
  const [stepN, setStepN] = useState(0);
  // shares of the vault's composite left in the wallet by a take out that stopped half way
  const [left, setLeft] = useState(0n);
  useEffect(() => {
    if (!me) return setLeft(0n);
    let on = true;
    waitingShares(publicClient, me)
      .then((x) => on && setLeft(x.shares))
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [me, busy]);
  const [tab, setTab] = useState<'in' | 'out'>('in');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'warn'; text: string; tx?: string } | null>(null);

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
    if (have === 0n) return setMsg({ tone: 'warn', text: 'This wallet has no HYPE on Elysium yet. Bring some over first, then put it in.' });
    if (have !== null && value > have) return setMsg({ tone: 'warn', text: `This wallet holds ${cut4(have)} HYPE. Type that much or less.` });
    setBusy('in');
    try {
      const tx = await buyWithHype(walletClient(me), publicClient, me, value);
      await publicClient.waitForTransactionReceipt({ hash: tx });
      setMsg({ tone: 'ok', text: 'Done. Your DOWSER is in your wallet. Any HYPE not spent came back in the same transaction.', tx });
      refresh();
    } catch (e) {
      setMsg({ tone: 'warn', text: plainError(e) });
    } finally {
      setBusy('');
    }
  };

  const toHype = async () => {
    if (!me) return;
    const mineRaw = bal?.raw ?? 0n;
    if (mineRaw === 0n && left === 0n) return;
    setMsg(null);
    setBusy('hype');
    try {
      const tx = await takeOutAsHype(walletClient(me), publicClient, me, mineRaw, setStepN);
      setMsg({ tone: 'ok', text: 'Done. Your HYPE is in your wallet.', tx });
      refresh();
    } catch (e) {
      setMsg({ tone: 'warn', text: plainError(e) });
      refresh();
    } finally {
      setBusy('');
      setStepN(0);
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
      setMsg({ tone: 'ok', text: 'Done. Your share of everything in the vault is in your wallet.', tx });
      refresh();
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
  const most = have !== null && have > KEEP_FOR_FEES ? have - KEEP_FOR_FEES : 0n;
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
            {me && have !== null && (
              <span className="amount-bal">
                <i>You have </i>
                {cut4(have)} HYPE
                {most > 0n && (
                  <button type="button" onClick={() => setAmt(cut4(most))}>
                    Use it all
                  </button>
                )}
              </span>
            )}
            <input value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ''))} inputMode="decimal" aria-label="HYPE to put in" />
            <b>HYPE</b>
          </label>
          <p className="quote">
            <span>You get about</span>
            <b>{gets ? `${whole(gets)} DOWSER` : 'DOWSER'}</b>
          </p>
          {nav > 0 && supply > 0 && (
            <p className="quote quote-rate">
              <span>Today's rate</span>
              <span>1 HYPE = {whole(supply / nav)} DOWSER</span>
            </p>
          )}
          {me ? (
            <button className="btn wide" onClick={deposit} disabled={!!busy}>
              {busy === 'in' ? 'Waiting for the chain' : 'Put in'}
            </button>
          ) : (
            connectBtn
          )}
          {me && have === 0n && (
            <p className="wallet-fine">
              This wallet has no HYPE on Elysium yet.{' '}
              <a href="https://montramarkets.xyz/bridge" target="_blank" rel="noreferrer">
                Bring some over
              </a>
            </p>
          )}
          <p className="wallet-fine">New DOWSER is made only when HYPE comes in, so nobody's share is watered down. No fee and no lock.</p>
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
            <>
              <button className="btn wide" onClick={toHype} disabled={!!busy || ((!bal || bal.raw === 0n) && left === 0n)}>
                {busy === 'hype' ? (stepN ? `Confirm ${stepN} of 3 in your wallet` : 'Waiting for the chain') : bal && bal.raw === 0n && left > 0n ? 'Finish taking out' : 'Take all out as HYPE'}
              </button>
              <button className="wallet-alt" onClick={withdraw} disabled={!!busy || !bal || bal.raw === 0n}>
                {busy === 'out' ? 'Waiting for the chain' : 'Take the tokens themselves instead'}
              </button>
            </>
          ) : (
            connectBtn
          )}
          <p className="wallet-fine">Your share is sold through Montra and the HYPE lands in your wallet, in three confirmations. Nobody has to approve it.</p>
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

/** One quiet block: what the vault holds this minute. */
function Holds({ s, vault }: { s: FeedState; vault: string }) {
  const coins = s.positions;
  const rests = s.reserves?.length ? s.reserves : s.reserve ? [s.reserve] : [];
  const rw = restWords(s);
  return (
    <div className="holds">
      <p className="holds-lbl">In the vault now</p>
      {coins.length || rests.length ? (
        <ul>
          {coins.map((p) => (
            <li key={p.token}>
              <b>{p.symbol}</b>
              <span className={p.price >= p.entryPrice ? 'up' : 'down'}>{mult(p.price / p.entryPrice)}</span>
            </li>
          ))}
          {rests.map((rest) => (
            <li key={rest.token}>
              <b>
                <a href={compositeUrl(rest.token)} target="_blank" rel="noreferrer">
                  {rest.name}
                </a>
              </b>
              <span>{hype(rest.valueHype)}</span>
            </li>
          ))}
          <li>
            <b>Cash</b>
            <span>{hype(s.vault.cashHype + s.vault.idleHype)}</span>
          </li>
        </ul>
      ) : (
        <p className="holds-line">{hype(s.vault.navHype)}, all in cash. It buys the next launch that passes the check.</p>
      )}
      {rw && <p className="holds-line">Between launches, part of the vault rests in {rw.names}, Montra's own {rw.many ? 'baskets, in equal parts' : 'basket'}. The cash buys the next launch that passes the check.</p>}
      <p className="holds-links">
        <a href={compositeUrl(s.composite)} target="_blank" rel="noreferrer">
          See it on Montra
        </a>
        <Link to="/moves">Every trade</Link>
        <a href={addrUrl(vault)} target="_blank" rel="noreferrer">
          Contract
        </a>
      </p>
    </div>
  );
}

const people = (n: number) => (n === 0 ? 'No buyers' : n === 1 ? 'Only 1 buyer' : `Only ${n} buyers`);

/** For a holder: the bot at work this minute, what their share sits in, and what happens next. */
function Working({ s, checks, frac, up }: { s: FeedState; checks: FeedCheck[]; frac: number; up: boolean }) {
  const now = useNow(1000);
  const looked = Math.max(0, Math.round((now - s.generatedAt) / 1000));
  const first = s.firstLook || { atMs: 40_000, buyers: 12 };
  const seen = (s.seen || []).slice(0, 5);
  const rests = s.reserves?.length ? s.reserves : s.reserve ? [s.reserve] : [];
  const since = new Date(s.counts.since).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

  const words = (x: NonNullable<FeedState['seen']>[number]) => {
    const age = now - x.launchedAt;
    if (x.stage === 'queued') return 'Passed the check. Dowser is buying it.';
    if (x.stage === 'recording') {
      const left = Math.max(0, Math.round((s.rule.checkMs - age) / 1000));
      return `${x.buyers ?? 0} buyers already. ${left > 0 ? `Decision in ${left} s.` : 'Deciding now.'}`;
    }
    if (x.stage === 'new') {
      const left = Math.max(0, Math.round((first.atMs - age) / 1000));
      return left > 0 ? `Just launched. First look in ${left} s.` : 'Counting its buyers now.';
    }
    const c = checks.find((k) => k.token.toLowerCase() === x.token);
    if (c) return whyWords(c, s.rule.buyers, s.rule.maxPx);
    if (x.buyers === undefined) return 'Not a standard HYPE launch. Skipped.';
    return `${people(x.buyers)} after ${Math.round(first.atMs / 1000)} seconds. Skipped.`;
  };

  return (
    <ol className="spine spine-solo get-steps work" style={{ '--p': up ? 1 : 0 } as React.CSSProperties}>
      <li className="lit">
        <div className="spine-text">
          <h3>
            Dowser is watching for you. <i className="dot-blue work-dot" aria-hidden="true" />
          </h3>
          <p>
            It looked at Montra {looked < 2 ? 'a second ago' : `${looked} seconds ago`}. {num(s.counts.launches)} launches watched since {since}.
          </p>
          {seen.length > 0 && (
            <ul className="work-list">
              {seen.map((x) => (
                <li key={x.token} className={x.stage === 'done' ? '' : 'on'}>
                  <b>{x.symbol}</b>
                  <span>{words(x)}</span>
                  <em>{ago(x.launchedAt, now)}</em>
                </li>
              ))}
            </ul>
          )}
          <p className="work-more">
            <Link to="/moves">Every check and every trade</Link>
          </p>
        </div>
      </li>
      <li className="lit">
        <div className="spine-text">
          <h3>Your share right now.</h3>
          <ul className="work-list work-share">
            {s.positions.map((p) => (
              <li key={p.token}>
                <b>{p.symbol}</b>
                <span>A launch Dowser bought, now {mult(p.mult)}</span>
                <em>{hype(p.valueHype * frac)}</em>
              </li>
            ))}
            {rests.map((r) => (
              <li key={r.token}>
                <b>{r.name}</b>
                <span>Montra basket</span>
                <em>{hype(r.valueHype * frac)}</em>
              </li>
            ))}
            <li>
              <b>Cash</b>
              <span>Ready for the next launch that passes</span>
              <em>{hype((s.vault.cashHype + s.vault.idleHype) * frac)}</em>
            </li>
          </ul>
        </div>
      </li>
      <li className="lit">
        <div className="spine-text">
          <h3>What happens next.</h3>
          <p>
            When a launch draws {s.rule.buyers} buyers in its first two minutes and is still under {bar(s.rule.maxPx)} its first trade, Dowser buys it and your DOWSER moves into the new composite with it. You do nothing. It sells at {bar(s.rule.tp)}, at half, on a 30% drop from the peak, or after six hours.
          </p>
        </div>
      </li>
    </ol>
  );
}

export default function Vault() {
  const s = useFeedState();
  const ck = useChecks();
  const st = s.status === 'ok' ? s.data : undefined;
  const vault = (st?.contracts.vault && isLive(st.contracts.vault) ? st.contracts.vault : CONTRACTS.vault) as Address;
  const w = useWallet();
  const me = w.me;
  const [bal, setBal] = useState<Bal>(null);
  // HYPE in the connected wallet, so the card can say how much there is to put in
  const [have, setHave] = useState<bigint | null>(null);
  const [up, setUp] = useState(false);

  const read = async () => {
    if (!me) {
      setHave(null);
      return setBal(null);
    }
    publicClient
      .getBalance({ address: me })
      .then(setHave)
      .catch(() => setHave(null));
    try {
      const [raw, dec] = await Promise.all([
        publicClient.readContract({ address: vault, abi: vaultAbi, functionName: 'balanceOf', args: [me] }),
        publicClient.readContract({ address: vault, abi: vaultAbi, functionName: 'decimals' }).catch(() => 18),
      ]);
      setBal({ raw, dec: Number(dec) });
    } catch {
      setBal(null);
    }
  };
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);
  useEffect(() => {
    const t = requestAnimationFrame(() => setUp(true));
    return () => cancelAnimationFrame(t);
  }, []);

  const nav = st?.vault.navHype || 0;
  const supply = Number(st?.vault.supply || 0);
  const mine = bal ? Number(formatUnits(bal.raw, bal.dec)) : 0;
  const worth = supply > 0 ? (mine / supply) * nav : 0;
  const holding = !!me && mine > 0;
  // How far down the three steps this visitor is.
  const step = !me ? 0 : holding ? 2 : 1;

  return (
    <section className={`wrap get${up ? ' is-up' : ''}`}>
      <header className="get-head">
        <p className="kicker">{holding ? 'Your DOWSER' : 'Get DOWSER'}</p>
        {holding ? (
          <>
            <h1>{st ? hype(worth) : `${whole(mine)} DOWSER`}</h1>
            <p className="lede">
              You hold {whole(mine)} DOWSER. Dowser trades it for you, and you can take it out whenever you like.
            </p>
          </>
        ) : (
          <>
            <h1>Put in HYPE. Dowser does the trading.</h1>
            <p className="lede">DOWSER is your share of one vault. The vault buys new Montra launches that pass a two minute check and sells them fast. Take your share out whenever you like.</p>
          </>
        )}
      </header>

      <aside className="get-side">
        <Panel s={st} vault={vault} bal={bal} have={have} mine={mine} worth={worth} refresh={read} />
        {st && <Holds s={st} vault={vault} />}
        {s.status === 'down' && <p className="holds-line holds-down">{FEED_DOWN} You can still put in and take out.</p>}
      </aside>

      {holding && st && supply > 0 ? (
        <Working s={st} checks={ck.status === 'ok' ? ck.data : []} frac={mine / supply} up={up} />
      ) : (
      <ol className="spine spine-solo get-steps" style={{ '--p': up ? step / 2 : 0 } as React.CSSProperties}>
        <li className={step >= 0 ? 'lit' : ''}>
          <div className="spine-text">
            <h3>Connect your wallet.</h3>
            {me ? <p className="okline">Connected as {short(me)}</p> : <p>Any wallet that works on Elysium, such as Rabby or MetaMask.</p>}
          </div>
        </li>
        <li className={step >= 1 ? 'lit' : ''}>
          <div className="spine-text">
            <h3>Put in HYPE.</h3>
            <p>
              Any amount. Your DOWSER arrives in the same transaction.{' '}
              <a href="https://montramarkets.xyz/bridge" target="_blank" rel="noreferrer">
                Need HYPE on Elysium?
              </a>
            </p>
          </div>
        </li>
        <li className={step >= 2 ? 'lit' : ''}>
          <div className="spine-text">
            <h3>Leave it to Dowser.</h3>
            <p>It buys the launches with a real crowd and sells them fast. Take out whenever you like, with no fee and no wait.</p>
          </div>
        </li>
      </ol>
      )}
    </section>
  );
}
