import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Address } from 'viem';
import { connect as ask, hasWallet, plainError } from './chain';

// One wallet for the whole site. Asked for once, shown in the bar on every page.
interface W {
  me: Address | null;
  busy: boolean;
  error: string | null;
  has: boolean;
  connect: () => Promise<Address | null>;
}
const Ctx = createContext<W>({ me: null, busy: false, error: null, has: false, connect: async () => null });

export function WalletProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Address | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const has = hasWallet();

  useEffect(() => {
    const eth = window.ethereum;
    if (!eth) return;
    // Already allowed in an earlier visit: pick it up without a prompt.
    (eth.request({ method: 'eth_accounts' }) as Promise<Address[]>).then((a) => a[0] && setMe(a[0])).catch(() => {});
    const on = (a: Address[]) => setMe(a[0] || null);
    (eth as unknown as { on?: (e: string, f: (a: Address[]) => void) => void }).on?.('accountsChanged', on);
    return () => (eth as unknown as { removeListener?: (e: string, f: (a: Address[]) => void) => void }).removeListener?.('accountsChanged', on);
  }, []);

  const connect = useCallback(async () => {
    setError(null);
    if (!hasWallet()) {
      setError('This browser has no wallet yet. Add one, such as Rabby or MetaMask, then come back.');
      return null;
    }
    setBusy(true);
    try {
      const a = await ask();
      setMe(a);
      return a;
    } catch (e) {
      setError(plainError(e));
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  return <Ctx.Provider value={{ me, busy, error, has, connect }}>{children}</Ctx.Provider>;
}

export const useWallet = () => useContext(Ctx);
