import { useEffect, useRef } from 'react';
import { mountScene } from './scene.js';
import type { ApiToken } from '../lib/montra';
import * as montra from '../lib/montra';
import type { FeedRound, FeedState } from '../lib/types';

const nth = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

type Tok = { symbol: string; img?: string; line?: string };

/** The hero picture. Every coin in it is a real Montra launch; the token shows what the vault really holds. */
export default function HeroScene({ launches, state, rounds, theme = 'deep' }: { launches: ApiToken[]; state?: FeedState; rounds?: FeedRound[]; theme?: string }) {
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
    d.ring = { top: 'DOWSER', mid: n ? (n === 1 ? '1 coin' : `${n} coins`) : 'All cash', low: `its ${nth(state.round)} Montra composite` };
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
    const buy = state.mode === 'live' ? (rounds || []).filter((r) => r.kind === 'buy').sort((a, b) => b.at - a.at)[0] : undefined;
    if (buy && !n) {
      const hours = Math.max(1, Math.round((Date.now() - buy.at) / 3.6e6));
      const tok: Tok = { symbol: buy.symbol, img: art.current.get(buy.token.toLowerCase()), line: `${buy.symbol} was bought ${hours === 1 ? 'an hour' : `${hours} hours`} ago` };
      d.lastPass = tok;
      if (!tok.img) montra.token(buy.token).then((t) => (tok.img = t.imageUrl)).catch(() => {});
    } else d.lastPass = null;
  }, [state, rounds]);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    let scene: { stop: () => void } | null = null;
    let dead = false;
    document.fonts.ready.then(() => {
      if (!dead) scene = mountScene(c, { theme, font: "'Mona Sans Variable', sans-serif", get: () => data.current });
    });
    return () => {
      dead = true;
      scene?.stop();
    };
  }, [theme]);

  return <canvas ref={ref} className="hero-scene" aria-hidden="true" />;
}
