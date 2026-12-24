import { useEffect, useState } from 'react';
import { num, pct } from '../lib/format';
import type { Trade } from '../lib/rule';
import { whoBought, type Who } from '../lib/who';

const memo = new Map<string, Promise<Who>>();

/** Reads who bought a coin in its first two minutes. Information only; the buy rule does not use it. */
export function useWho(token: string | undefined, launchedAt: number | undefined, creator: string | undefined, trades: Trade[] | undefined) {
  const [who, setWho] = useState<Who | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'fail'>('idle');
  const [prog, setProg] = useState<[number, number]>([0, 0]);
  useEffect(() => {
    if (!token || !launchedAt || !trades) return;
    let live = true;
    setWho(null);
    setState('busy');
    let p = memo.get(token);
    if (!p) {
      p = whoBought(launchedAt, creator, trades, (n, of) => live && setProg([n, of]));
      p.catch(() => memo.delete(token));
      memo.set(token, p);
    }
    p.then((w) => live && (setWho(w), setState('done'))).catch(() => live && setState('fail'));
    return () => {
      live = false;
    };
  }, [token, launchedAt, trades]);
  return { who, state, prog };
}

const plural = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;

/** One line, for the check card on the home page. */
export function whoLine(w: Who): string {
  const parts = [
    w.winners ? plural(w.winners, 'known winner', 'known winners') : 'no known winners',
    plural(w.fresh, 'brand new wallet', 'brand new wallets'),
    w.launchBlock ? `${num(w.launchBlock)} in the launch block` : '',
  ].filter(Boolean);
  return `Among its biggest ${num(w.read)} buyers: ${parts.join(', ')}.`;
}

export default function WhoBought({ who, state, prog }: ReturnType<typeof useWho>) {
  if (state === 'idle') return null;
  if (state === 'fail') return <p className="note">The buyers' histories could not be read from Montra just now.</p>;
  if (state === 'busy' || !who)
    return (
      <div className="reading-wait">
        <span className="dot" />
        <p>Reading the buyers' histories{prog[1] ? `, ${prog[0]} of ${prog[1]}` : ''}</p>
      </div>
    );
  const rows: [string, string, string][] = [
    ['Known winners', num(who.winners), 'Bought two or more earlier coins in their first hour that went on to graduate, and held at least half for a day. Only graduations before this launch count.'],
    ['Brand new wallets', num(who.fresh), 'No trade on Montra before this launch.'],
    ['Seasoned wallets', num(who.seasoned), 'Traded 10 or more different Montra coins before this launch.'],
    ['Launch bots', num(who.bots), 'Traded 50 or more different coins in the history read. Buying everything also catches winners, so these never count as winners.'],
    ['Bought in the launch block', num(who.launchBlock), 'Bought in the very first block of trading, beside the launch.'],
    ['Beside the creator', `${who.creatorBought ? 'creator bought' : 'creator did not buy'}, ${num(who.creatorBlock)} with them`, "Wallets that bought in the same block as the creator's own first trade."],
    ['Already sold', num(who.flipped), 'Sold at least half of their buys inside the two minutes.'],
    ['Three biggest buyers', pct(who.top3), 'Their share of all HYPE spent buying in the first two minutes.'],
  ];
  return (
    <div className="who">
      <p className="dim small">
        {num(who.buyers)} wallets bought it by two minutes. The histories of the biggest {num(who.read)} were read from Montra, up to 300 trades each.
      </p>
      <dl className="who-grid">
        {rows.map(([k, v, why]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>
              <b>{v}</b>
              <span>{why}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="dim small">
        For information only. Dowser's buy rule does not use it: buying on known winners at 30 minutes was tested in December and ended at 0.94x against 1.39x for buying blind on the training weeks, though with a smaller worst drop (56% against 92%). So the rule kept the plain two minute crowd check, and this shows who that crowd is.
      </p>
    </div>
  );
}
