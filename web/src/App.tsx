import { useEffect } from 'react';
import { Footer, Nav } from './components/Shell';
import { Link, Router, useRoute } from './lib/router';
import { WalletProvider } from './lib/wallet';
import Landing from './pages/Landing';
import Vault from './pages/Vault';
import Moves from './pages/Moves';
import Proof from './pages/Proof';
import Demo from './pages/Demo';

const titles: Record<string, string> = {
  '/': 'Dowser, one token that trades Montra launches for you',
  '/vault': 'The vault, Dowser',
  '/moves': 'Trades, Dowser',
  '/proof': 'Proof, Dowser',
  '/demo': 'Check a coin, Dowser',
};

function Page() {
  const { path: raw } = useRoute();
  const path = raw === '/basket' ? '/vault' : raw.replace(/\/$/, '') || '/';
  useEffect(() => {
    if (raw === '/basket') window.history.replaceState({}, '', '/vault');
  }, [raw]);
  useEffect(() => {
    document.title = titles[path] || 'Dowser';
  }, [path]);
  const page =
    path === '/vault' ? <Vault /> : path === '/moves' ? <Moves /> : path === '/proof' ? <Proof /> : path === '/demo' ? <Demo /> : path === '/' ? <Landing /> : <Lost />;
  return (
    <>
      <Nav />
      <main id="main" key={path}>
        {page}
      </main>
      <Footer />
    </>
  );
}

function Lost() {
  return (
    <section className="wrap page-head lost">
      <h1 className="h1">Nothing here.</h1>
      <p className="lede">This page does not exist. The vault is one click away.</p>
      <p>
        <Link className="btn" to="/vault">
          Open the vault
        </Link>
      </p>
    </section>
  );
}

export default function App() {
  return (
    <Router>
      <WalletProvider>
        <Page />
      </WalletProvider>
    </Router>
  );
}
