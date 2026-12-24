import { useEffect, useRef } from 'react';
import { mountScene } from './scene.js';
import type { ApiToken } from '../lib/montra';
import * as montra from '../lib/montra';
import { hype, restWords } from '../lib/format';
import type { FeedCheck, FeedRound, FeedState } from '../lib/types';

type Tok = { symbol: string; img?: string; line?: string };

/** The hero picture. Every coin in it is a real Montra launch; the token shows what the vault really holds. */
export default function HeroScene({ launches, state, rounds, checks, theme = 'deep' }: { launches: ApiToken[]; state?: FeedState; rounds?: FeedRound[]; checks?: FeedCheck[]; theme?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const data = useRef<{ launches: Tok[]; held: Tok[]; lastPass: Tok | null; ring: { top: string; mid: string; low: string } }>({
    launches: [],
    held: [],
    lastPass: null,
    ring: { top: 'DOWSER', mid: '', low: '' },
  });
  const art = useRef(new Map<string, string>());

  useEffect(() => {
    data.current.launches = launches.map((t) => ({ symbol: t.symbol, img: t.imageUrl }));
    launches.forEach((t) => {
      if (!t.imageUrl) return;
      art.current.set(t.address.toLowerCase(), t.imageUrl);
      new Image().src = t.imageUrl; // warm the cache so the first frame has faces
    });
  }, [launches]);

  useEffect(() => {
    if (!state) return;
    const d = data.current;
    const n = state.positions.length;
    const coinWord = n === 1 ? '1 coin' : `${n} coins`;
    const rw = restWords(state);
    const rest = rw ? (rw.many ? `${rw.count} Montra baskets` : rw.names) : undefined;
    d.ring = { top: 'DOWSER', mid: hype(state.vault.navHype), low: n ? (rest ? `${rest}, cash and ${coinWord}` : `cash and ${coinWord}`) : rest ? `in ${rest} and cash` : 'in the basket now' };
    d.held = state.positions.map((p) => ({ symbol: p.symbol, img: art.current.get(p.token.toLowerCase()) }));
    // Coin art for what is held, and for the last real buy, comes from Montra.
    state.positions.forEach((p, i) => {
      if (d.held[i].img) return;
      montra.token(p.token).then((t) => {
        if (t.imageUrl) {
          art.current.set(p.token.toLowerCase(), t.imageUrl);
          if (d.held[i]) d.held[i].img = t.imageUrl;
        }
      }).catch(() => {});
    });
    // The coin that plays through the line and into the token: the last real buy, or the last launch that passed the check.
    const buy = (rounds || []).filter((r) => r.kind === 'buy').sort((a, b) => b.at - a.at)[0];
    const ok = (checks || []).filter((c) => c.pass).sort((a, b) => b.at - a.at)[0];
    const pick = buy ? { token: buy.token, symbol: buy.symbol, line: `${buy.symbol} was bought` } : ok ? { token: ok.token, symbol: ok.symbol, line: `${ok.symbol} passed the check` } : null;
    if (pick && !n) {
      if (d.lastPass?.symbol !== pick.symbol) {
        const tok: Tok = { symbol: pick.symbol, img: art.current.get(pick.token.toLowerCase()), line: pick.line };
        d.lastPass = tok;
        if (!tok.img) montra.token(pick.token).then((t) => (tok.img = t.imageUrl)).catch(() => {});
      }
    } else d.lastPass = null;
  }, [state, rounds, checks]);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    let scene: { stop: () => void } | null = null;
    let dead = false;
    document.fonts.ready.then(() => {
      if (!dead) scene = mountScene(c, {
        theme,
        font: "'Mona Sans Variable', sans-serif",
        get: () => data.current,
        // the picture stays under the words and the buttons
        floor: () => c.parentElement?.querySelector('.hero-cta')?.getBoundingClientRect().bottom ?? 0,
      });
    });
    return () => {
      dead = true;
      scene?.stop();
    };
  }, [theme]);

  return <canvas ref={ref} className="hero-scene" aria-hidden="true" />;
}
