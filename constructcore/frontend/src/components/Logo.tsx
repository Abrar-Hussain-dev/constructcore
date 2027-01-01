// Brand mark: an isometric block (a "core" of the building) in safety orange.
export function LogoMark({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <polygon points="24,3 43,14 24,25 5,14" fill="#FFD9A8" />
      <polygon points="5,14 24,25 24,45 5,34" fill="#F97316" />
      <polygon points="24,25 43,14 43,34 24,45" fill="#C2410C" />
      <polygon points="24,11 33,16.2 24,21.4 15,16.2" fill="#FFFFFF" opacity="0.95" />
      <line x1="24" y1="25" x2="24" y2="45" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="1" />
    </svg>
  );
}

export function Logo({ dark = false, size = 40 }: { dark?: boolean; size?: number }) {
  return (
    <div className="logo" aria-label="ConstructCore">
      <LogoMark size={size} />
      <div className={"wordmark" + (dark ? " on-light" : "")}>
        <span className="wm"><b>Construct</b><i>Core</i></span>
        <small>Build smarter</small>
      </div>
    </div>
  );
}
