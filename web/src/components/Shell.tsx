import { useEffect, useState } from 'react';
import { short } from '../lib/format';
import { Link, useRoute } from '../lib/router';
import { useWallet } from '../lib/wallet';
import BrandMark from './BrandMark';

const links = [
  ['/#how', 'How it works'],
  ['/vault', 'Vault'],
  ['/moves', 'Trades'],
  ['/demo', 'Check a coin'],
  ['/proof', 'Proof'],
] as const;

function WalletButton() {
  const w = useWallet();
  const [note, setNote] = useState(false);
  useEffect(() => {
    if (!w.error) return;
    setNote(true);
    const t = setTimeout(() => setNote(false), 7000);
    return () => clearTimeout(t);
  }, [w.error]);
  if (w.me)
    return (
      <Link to="/vault" className="btn btn-sm nav-wallet is-in" title="Open the vault">
        <i className="dot" />
        {short(w.me)}
      </Link>
    );
  return (
    <span className="nav-wallet-wrap">
      <button className="btn btn-sm nav-wallet" onClick={() => { setNote(true); w.connect(); }} disabled={w.busy}>
        {w.busy ? 'Check your wallet' : 'Connect wallet'}
      </button>
      {note && w.error && (
        <span className="nav-note" role="status">
          {w.error}
        </span>
      )}
    </span>
  );
}

export function Nav() {
  const { path } = useRoute();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 24);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, [path]);
  const home = path === '/';
  return (
    <header className={`bar${home ? ' bar-home' : ''}${scrolled ? ' is-scrolled' : ''}${open ? ' is-open' : ''}`}>
      <div className="bar-in">
        <Link to="/" className="brand" aria-label="Dowser home">
          <BrandMark size={26} />
          <span>Dowser</span>
        </Link>
        <nav className="bar-links" aria-label="Pages">
          {links.map(([to, label]) => (
            <Link key={to} to={to} className={path === to ? 'is-on' : ''}>
              {label}
            </Link>
          ))}
        </nav>
        <WalletButton />
        <button className="burger" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span />
          <span />
        </button>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="foot">
      <div className="wrap foot-in">
        <div className="foot-brand">
          <Link to="/" className="brand" aria-label="Dowser home">
            <BrandMark size={28} />
            <span>Dowser</span>
          </Link>
          <p>One token that trades Montra launches for you. Built on Montra composites, on Elysium.</p>
        </div>
        <nav aria-label="Product">
          <h4>Product</h4>
          <Link to="/vault">Vault</Link>
          <Link to="/moves">Trades</Link>
          <Link to="/demo">Check a coin</Link>
          <Link to="/proof">Proof</Link>
        </nav>
        <nav aria-label="Learn">
          <h4>Learn</h4>
          <Link to="/#how">How it works</Link>
          <Link to="/proof">The research</Link>
          <a href="https://github.com/jenzylove/dowser" target="_blank" rel="noreferrer">
            Code
          </a>
        </nav>
        <nav aria-label="Montra">
          <h4>Montra</h4>
          <a href="https://montramarkets.xyz" target="_blank" rel="noreferrer">
            Launchpad
          </a>
          <a href="https://composites.montramarkets.xyz" target="_blank" rel="noreferrer">
            Composites
          </a>
          <a href="https://montramarkets.xyz/bridge" target="_blank" rel="noreferrer">
            Bridge
          </a>
          <a href="https://elysium.kinetiq.xyz" target="_blank" rel="noreferrer">
            Explorer
          </a>
        </nav>
      </div>
      <div className="wrap">
        <p className="foot-fine">
          <span>Meme coins can go to zero. This is not advice.</span>
          <span>Runs on Elysium, chain 99901.</span>
        </p>
      </div>
      <p className="foot-word" aria-hidden="true">
        Dowser
      </p>
    </footer>
  );
}

export function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="eyebrow">{children}</p>;
}
