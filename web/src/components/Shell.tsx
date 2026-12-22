import { useEffect, useState } from 'react';
import { Link, useRoute } from '../lib/router';
import BrandMark from './BrandMark';

const links = [
  ['/vault', 'Vault'],
  ['/moves', 'Moves'],
  ['/demo', 'Check a coin'],
  ['/proof', 'Proof'],
] as const;

function useTheme() {
  const [theme, setTheme] = useState<'night' | 'day'>(() => (document.documentElement.dataset.theme as 'night' | 'day') || 'night');
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('dowser-theme', theme);
    } catch {
      /* private mode */
    }
  }, [theme]);
  return [theme, setTheme] as const;
}

export function Mark({ size = 30 }: { size?: number }) {
  return <BrandMark size={size} className="mark-logo" />;
}

export function Nav() {
  const { path } = useRoute();
  const [theme, setTheme] = useTheme();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > window.innerHeight * 0.7);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, [path]);
  return (
    <header className={`nav${path === '/' ? ' nav-over' : ''}${scrolled || open ? ' is-scrolled' : ''}${open ? ' is-open' : ''}`}>
      <Link to="/" className="brand" aria-label="Dowser home">
        <Mark />
        <span>Dowser</span>
      </Link>
      <nav className="nav-links" aria-label="Pages">
        {links.map(([to, label]) => (
          <Link key={to} to={to} className={path === to ? 'is-on' : ''}>
            {label}
          </Link>
        ))}
      </nav>
      <div className="nav-tools">
        <button className="theme" onClick={() => setTheme(theme === 'night' ? 'day' : 'night')} aria-label="Switch theme">
          <span className={theme === 'night' ? 'is-on' : ''}>Night</span>
          <span className={theme === 'day' ? 'is-on' : ''}>Day</span>
        </button>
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
    <footer className="footer">
      <div className="footer-top">
        <div className="footer-brand">
          <Mark size={56} />
          <p className="serif">
            A dowser walks the land with a rod
            <br />
            and finds the water hidden under it.
          </p>
        </div>
        <nav className="footer-links" aria-label="Footer">
          <Link to="/vault">Vault</Link>
          <Link to="/moves">Moves</Link>
          <Link to="/demo">Check a coin</Link>
          <Link to="/proof">Proof</Link>
          <a href="https://montramarkets.xyz" target="_blank" rel="noreferrer">
            Montra
          </a>
          <a href="https://elysium.kinetiq.xyz" target="_blank" rel="noreferrer">
            Explorer
          </a>
        </nav>
      </div>
      <p className="footer-fine mono">
        Built on Montra composites, on Elysium, chain 99901. One fixed rule picks every coin, tested on a sealed week of real Montra history. Meme coins can go to zero. This is not advice.
      </p>
    </footer>
  );
}

// One plain sentence when something is missing or late.
export function Note({ children, tone = 'calm' }: { children: React.ReactNode; tone?: 'calm' | 'warn' }) {
  return <p className={`note note-${tone}`}>{children}</p>;
}

export function Kicker({ n, children }: { n: string; children: React.ReactNode }) {
  return (
    <p className="kicker mono">
      <span className="kicker-n">{n}</span>
      <span className="kicker-rule" />
      {children}
    </p>
  );
}
