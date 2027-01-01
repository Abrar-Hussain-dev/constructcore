const COLORS = ["#0e7490", "#c2410c", "#4d7c0f", "#7c3aed", "#be123c", "#0f766e", "#b45309", "#1d4ed8"];

export function initialsOf(name: string) {
  return name.split(" ").filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || "?";
}

export default function Avatar({ name, size = 38 }: { name: string; size?: number }) {
  const color = COLORS[[...name].reduce((s, c) => s + c.charCodeAt(0), 0) % COLORS.length];
  return (
    <span className="avatar-c" aria-hidden="true" style={{ width: size, height: size, fontSize: Math.round(size * 0.37), background: `linear-gradient(135deg, ${color}, #0f2a33)` }}>
      {initialsOf(name)}
    </span>
  );
}
