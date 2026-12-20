import { useState } from 'react';

export function CoinFace({ symbol, imageUrl, size = 28 }: { symbol: string; imageUrl?: string; size?: number }) {
  const [bad, setBad] = useState(false);
  return (
    <span className="coin-face" style={{ width: size, height: size }} aria-hidden>
      {imageUrl && !bad ? <img src={imageUrl} alt="" loading="lazy" onError={() => setBad(true)} /> : <span>{symbol.slice(0, 2)}</span>}
    </span>
  );
}
