import Icon from "../components/Icons";
import { ErrorNote, HEALTH, Loading, Pill } from "../components/Kit";
import { PageHeader } from "../components/ui";
import { fmtDateTime, fmtMoney, fmtNum } from "../format";
import { useLoad } from "../hooks";

/* eslint-disable @typescript-eslint/no-explicit-any */
const COLS: [string, (r: any) => string | number][] = [
  ["Code", (r) => r.code], ["Project", (r) => r.name], ["Client", (r) => r.client_name ?? ""], ["Stage", (r) => r.status], ["Planned progress %", (r) => r.planned_progress], ["Actual progress %", (r) => r.progress],
  ["Overdue tasks", (r) => r.overdue_tasks], ["Approved budget PKR", (r) => Math.round(r.bac)], ["Spent PKR", (r) => Math.round(r.ac)], ["SPI", (r) => r.spi ?? ""], ["CPI", (r) => r.cpi ?? ""],
  ["Forecast EAC PKR", (r) => (r.eac == null ? "" : Math.round(r.eac))], ["Health", (r) => HEALTH[r.health]],
];

export default function Reports() {
  const { data, error } = useLoad<any>("/reports/portfolio");
  const download = () => {
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const csv = [COLS.map(([h]) => esc(h)).join(","), ...(data?.rows ?? []).map((r: any) => COLS.map(([, f]) => esc(f(r))).join(","))].join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `constructcore-portfolio-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(url);
  };
  return (
    <>
      <PageHeader title="Reports" subtitle="A one-page status of every project you can see: progress, cost and forecast." actions={<><button className="btn secondary" onClick={() => window.print()}><Icon name="file" size={16} />Print or save as PDF</button><button className="btn" onClick={download} disabled={!data}><Icon name="upload" size={16} />Download for Excel (CSV)</button></>} />
      <ErrorNote text={error} />
      {!data ? <Loading rows={4} /> : (
        <section className="card">
          <div className="card-head"><h2>Portfolio status report</h2><span className="muted">Created {fmtDateTime(data.generated_at)}</span></div>
          <div className="table-wrap"><table className="compact">
            <thead><tr><th>Project</th><th>Health</th><th className="num">Planned %</th><th className="num">Actual %</th><th className="num">Overdue</th><th className="num">Budget</th><th className="num">Spent</th><th className="num">SPI</th><th className="num">CPI</th><th className="num">Forecast</th></tr></thead>
            <tbody>{data.rows.map((r: any) => <tr key={r.project_id}><td><strong>{r.name}</strong><span className="sub">{r.code}</span></td><td><Pill kind={r.health} text={HEALTH[r.health]} /></td><td className="num">{r.planned_progress}</td><td className="num">{r.progress}</td><td className="num">{r.overdue_tasks}</td><td className="num">{fmtMoney(r.bac)}</td><td className="num">{fmtMoney(r.ac)}</td><td className="num">{r.spi ?? "–"}</td><td className="num">{r.cpi ?? "–"}</td><td className="num">{r.eac == null ? "–" : fmtMoney(r.eac)}</td></tr>)}
              <tr className="rowtotal"><td colSpan={5}>Total</td><td className="num">{fmtNum(data.rows.reduce((s: number, r: any) => s + r.bac, 0))}</td><td className="num">{fmtNum(data.rows.reduce((s: number, r: any) => s + r.ac, 0))}</td><td colSpan={3} /></tr></tbody>
          </table></div>
        </section>
      )}
    </>
  );
}
