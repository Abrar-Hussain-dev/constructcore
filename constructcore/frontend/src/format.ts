export const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(iso + (iso.length === 10 ? "T00:00:00" : "")).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "–";

export const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

export const fmtMoney = (n: number | null | undefined) => (n == null ? "–" : "PKR " + n.toLocaleString("en-PK"));

export function fmtMoneyShort(n: number | null | undefined) {
  if (n == null) return "–";
  const short = (v: number, d: number) => String(Number(v.toFixed(d)));  // 185.0 -> "185"
  if (n >= 1e9) return `PKR ${short(n / 1e9, 2)}B`;
  if (n >= 1e6) return `PKR ${short(n / 1e6, 1)}M`;
  return "PKR " + n.toLocaleString("en-PK");
}

export const label = (s: string | null | undefined) => (s ? s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : "–");

export const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};

export const fmtNum = (n: number | null | undefined, d = 0) => (n == null ? "–" : n.toLocaleString("en-PK", { minimumFractionDigits: d, maximumFractionDigits: d }));
export const fmtPct = (n: number | null | undefined, d = 1) => (n == null ? "–" : `${n.toFixed(d)}%`);
export const todayISO = () => new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10); // Pakistan date
