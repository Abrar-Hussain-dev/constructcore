import { useSearchParams } from "react-router-dom";
import { BarList } from "../components/Charts";
import { ErrorNote, HEALTH, Loading, Pill, ProjectSelect, useProjects } from "../components/Kit";
import { Progress, PageHeader } from "../components/ui";
import { fmtMoney, fmtMoneyShort, fmtNum } from "../format";
import { useLoad } from "../hooks";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function CostPerformance() {
  const projects = useProjects();
  const [params, setParams] = useSearchParams();
  const project = params.get("project") ?? (projects && projects.length ? String(projects[0].id) : "");
  const { data: d, error } = useLoad<any>(project ? `/projects/${project}/cost-performance` : null);
  const good = (v: number | null) => (v == null ? "" : v >= 0.95 ? "good" : "bad");
  return (
    <>
      <PageHeader title="Cost performance" subtitle="Are we on schedule and on budget? Earned value compares the work done with the plan and the money spent." />
      <ErrorNote text={error} />
      <div className="toolbar"><ProjectSelect projects={projects} value={project} onChange={(v) => setParams({ project: v })} /></div>
      {!project ? <p className="muted">No project to show.</p> : !d ? <Loading rows={4} /> : (
        <div className="split">
          <div className="stack">
            <section className="card">
              <div className="card-head"><h2>{d.name}</h2><Pill kind={d.health} text={HEALTH[d.health]} /></div>
              <div className="ev-grid">
                <div className="ev"><span>Approved budget (BAC)</span><strong>{fmtMoneyShort(d.bac)}</strong><small>Baseline {fmtMoneyShort(d.budget)} + approved variations {fmtMoneyShort(d.approved_vo)}</small></div>
                <div className="ev"><span>Planned value (PV)</span><strong>{fmtMoneyShort(d.pv)}</strong><small>Work planned to date: {d.planned_progress}%</small></div>
                <div className="ev"><span>Earned value (EV)</span><strong>{fmtMoneyShort(d.ev)}</strong><small>Work done: {d.progress}%</small></div>
                <div className="ev"><span>Actual cost (AC)</span><strong>{fmtMoneyShort(d.ac)}</strong><small>{d.utilization == null ? "No budget" : `${d.utilization}% of the budget`}</small></div>
              </div>
              <div className="ev-grid" style={{ marginTop: 14 }}>
                <div className={`ev ${good(d.spi)}`}><span>Schedule performance (SPI)</span><strong>{d.spi ?? "–"}</strong><small>{d.spi == null ? "Not enough data" : d.spi >= 1 ? "Ahead of or on the plan" : "Behind the plan"}</small></div>
                <div className={`ev ${good(d.cpi)}`}><span>Cost performance (CPI)</span><strong>{d.cpi ?? "–"}</strong><small>{d.cpi == null ? "Not enough data" : d.cpi >= 1 ? "Under budget for the work done" : "Over budget for the work done"}</small></div>
                <div className="ev"><span>Forecast at completion (EAC)</span><strong>{d.eac == null ? "–" : fmtMoneyShort(d.eac)}</strong><small>What the project is likely to cost</small></div>
                <div className={`ev ${d.vac == null ? "" : d.vac >= 0 ? "good" : "bad"}`}><span>Variance at completion</span><strong>{d.vac == null ? "–" : fmtMoneyShort(d.vac)}</strong><small>{d.vac == null ? "" : d.vac >= 0 ? "Expected to finish under budget" : "Expected to exceed the budget"}</small></div>
              </div>
              <div style={{ marginTop: 16, display: "grid", gap: 10, maxWidth: 520 }}>
                <div><div className="bar-head"><span>Work planned by today</span><strong>{d.planned_progress}%</strong></div><Progress value={d.planned_progress} name="Planned progress" /></div>
                <div><div className="bar-head"><span>Work done (verified)</span><strong>{d.progress}%</strong></div><Progress value={d.progress} name="Actual progress" /></div>
              </div>
            </section>
            <section className="card"><h2>Budget and spending by category</h2>
              {d.categories.length === 0 ? <p className="muted" style={{ margin: 0 }}>No budget or expense is recorded yet.</p> : <>
                <BarList rows={d.categories.map((c: any) => ({ label: c.category, value: c.spent, max: c.budget || undefined, color: c.budget && c.spent > c.budget ? "#dc2626" : "#0e7490", note: c.budget ? `of ${fmtMoneyShort(c.budget)}` : undefined }))} format={fmtMoneyShort} />
                <div className="table-wrap" style={{ marginTop: 16 }}><table className="compact"><thead><tr><th>Category</th><th className="num">Budget</th><th className="num">Spent</th><th className="num">Left</th></tr></thead>
                  <tbody>{d.categories.map((c: any) => <tr key={c.category_id}><td>{c.category}</td><td className="num">{fmtNum(c.budget)}</td><td className="num">{fmtNum(c.spent)}</td><td className="num" style={{ color: c.variance < 0 ? "#b91c1c" : undefined }}>{fmtNum(c.variance)}</td></tr>)}</tbody></table></div></>}
            </section>
            {d.monthly_spend.length > 0 && <section className="card"><h2>Spending by month</h2><BarList rows={d.monthly_spend.map((m: any) => ({ label: m.month, value: m.amount }))} format={fmtMoneyShort} /></section>}
          </div>
          <aside className="stack">
            <section className="card widget tipbox"><h2>How to read these numbers</h2>
              <ul><li><strong>SPI</strong> = earned value ÷ planned value. Below 1 means behind schedule.</li><li><strong>CPI</strong> = earned value ÷ actual cost. Below 1 means the work costs more than planned.</li><li><strong>EAC</strong> = actual cost + (budget − earned value) ÷ CPI.</li><li>Earned value is the budget times the share of work done, using the tasks verified by the manager.</li></ul></section>
            <section className="card widget"><h2>Overdue tasks</h2><p style={{ margin: 0, fontSize: 22, fontWeight: 800, color: d.overdue_tasks ? "#b91c1c" : "#15803d" }}>{d.overdue_tasks}</p><p className="sub-note" style={{ margin: 0 }}>of {d.task_count} tasks</p></section>
            <section className="card widget"><h2>Budget baseline</h2><p style={{ margin: 0 }}>{d.budget_locked ? "Locked" : "Not locked yet"} · {fmtMoney(d.budget)}</p></section>
          </aside>
        </div>
      )}
    </>
  );
}
