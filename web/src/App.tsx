import { useEffect } from 'react';
import { Footer, Nav } from './components/Shell';
import { Router, useRoute } from './lib/router';
import Landing from './pages/Landing';
import Basket from './pages/Basket';
import Moves from './pages/Moves';
import Proof from './pages/Proof';
import Demo from './pages/Demo';

const titles: Record<string, string> = {
  '/': 'Dowser, one token that always holds what is running on Montra',
  '/basket': 'The basket, Dowser',
  '/moves': 'Moves, Dowser',
  '/proof': 'Proof, Dowser',
  '/demo': 'Demo, Dowser',
};

function Page() {
  const { path } = useRoute();
  useEffect(() => {
    document.title = titles[path] || 'Dowser';
  }, [path]);
  const page =
    path === '/basket' ? <Basket /> : path === '/moves' ? <Moves /> : path === '/proof' ? <Proof /> : path === '/demo' ? <Demo /> : path === '/' ? <Landing /> : <Lost />;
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
    <section className="page page-head">
      <h1 className="display">No water here.</h1>
      <p className="lede">This page does not exist. The basket is one click away.</p>
      <p>
        <a className="btn" href="/basket">
          See the basket
        </a>
      </p>
    </section>
  );
}

export default function App() {
  return (
    <Router>
      <Page />
    </Router>
  );
}
