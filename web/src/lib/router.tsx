import { createContext, useContext, useEffect, useState, type AnchorHTMLAttributes, type MouseEvent } from 'react';

const Ctx = createContext<{ path: string; go: (p: string) => void }>({ path: '/', go: () => {} });

export function Router({ children }: { children: React.ReactNode }) {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const on = () => setPath(window.location.pathname);
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  const go = (p: string) => {
    const [beforeHash, hash] = p.split('#');
    const pathname = beforeHash.split('?')[0] || window.location.pathname;
    const here = window.location.pathname + window.location.search;
    if (beforeHash && beforeHash !== here) {
      window.history.pushState({}, '', p);
      setPath(pathname);
      window.dispatchEvent(new Event('dowser:route'));
      if (!hash) window.scrollTo({ top: 0 });
    }
    if (hash) setTimeout(() => document.getElementById(hash)?.scrollIntoView({ behavior: 'smooth' }), 50);
  };
  return <Ctx.Provider value={{ path, go }}>{children}</Ctx.Provider>;
}

export const useRoute = () => useContext(Ctx);

export function Link({ to, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  const { go } = useRoute();
  return (
    <a
      href={to}
      {...rest}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(e);
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        go(to);
      }}
    />
  );
}
