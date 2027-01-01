import { useEffect, useRef, useState, type ReactNode } from "react";

// A button that opens a small panel. Closes on outside click or Escape; the panel is announced as a menu region.
export default function Popover({ button, label, children, align = "right", badge }: {
  button: ReactNode; label: string; children: (close: () => void) => ReactNode; align?: "left" | "right"; badge?: number;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div className="popover" ref={ref}>
      <button type="button" className="pop-btn" aria-haspopup="true" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}>
        {button}{badge ? <span className="count" aria-hidden="true">{badge > 9 ? "9+" : badge}</span> : null}
      </button>
      {open && <div className={"pop-panel " + align} role="region" aria-label={label}>{children(() => setOpen(false))}</div>}
    </div>
  );
}
