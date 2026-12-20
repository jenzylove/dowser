import { useEffect, useRef, useState, type ReactNode } from 'react';

// Adds is-in once the block scrolls into view, so its parts can build in order.
export default function Reveal({ children, className = '', as: Tag = 'div', threshold = 0.25 }: { children: ReactNode; className?: string; as?: 'div' | 'section' | 'ol'; threshold?: number }) {
  const ref = useRef<HTMLElement>(null);
  const [inView, setIn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return setIn(true);
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setIn(true);
          io.disconnect();
        }
      },
      { threshold },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [threshold]);
  const T = Tag as 'div';
  return (
    <T ref={ref as React.Ref<HTMLDivElement>} className={`reveal ${className}${inView ? ' is-in' : ''}`}>
      {children}
    </T>
  );
}
