/** The mark: one coin entering the token. */
export default function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 26 26" fill="none" aria-hidden="true">
      <circle cx="15" cy="13" r="9.1" stroke="currentColor" strokeWidth="2" />
      <circle className="mark-dot" cx="5.4" cy="13" r="3.5" fill="currentColor" />
    </svg>
  );
}
