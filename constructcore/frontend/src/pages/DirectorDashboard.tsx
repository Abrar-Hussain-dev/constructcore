import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth";
import { BarList, Donut } from "../components/Charts";
import Icon from "../components/Icons";
import { ErrorNote, HEALTH, Kpi, Loading, Pill, ScopeBar, useProjects } from "../components/Kit";
import { PageHeader, Progress } from "../components/ui";
import { fmtMoney, fmtMoneyShort, greeting } from "../format";
import { useLoad } from "../hooks";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function DirectorDashboard() {
  const { user } = useAuth();
  const projects = useProjects();
  const [params, setParams] = useSearchParams();
  const project = params.get("project") ?? "";
  const { data: d, error } = useLoad<any>(`/dashboard/director${project ? `?project_id=${project}` : ""}`);
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return (
    <>
      <PageHeader title={`${greeting()}, ${user?.full_name}`} subtitle={`${today} · Portfolio overview`} actions={<><Link to="/reports" className="btn secondary"><Icon name="file" size={16} />Reports</Link><Link to="/variation-orders" className="btn"><Icon name="edit" size={16} />Approvals</Link></>} />
      <ErrorNote text={error} />
      <ScopeBar projects={projects} value={project} onChange={(v) => setParams(v ? { project: v } : {})} scope={d?.scope} />
      {!d ? <Loading /> : (
        <>
          <div className="grid kpis">
            <Kpi icon="building" tone="teal" label={project ? "Project" : "Projects"} value={d.projects.length} sub={`${d.health.green} on track`} to="/projects" />
            <Kpi icon="alert" tone="red" label="At risk or needing attention" value={d.health.red + d.health.amber} />
            <Kpi icon="budget" tone="purple" label="Approved budget" value={fmtMoneyShort(d.bac)} sub={d.eac == null ? undefined : `forecast ${fmtMoneyShort(d.eac)}`} to="/cost" />
            <Kpi icon="edit" tone="orange" label="Waiting for your approval" value={d.pending_vo.length} to="/variation-orders" />
            <Kpi icon="clock" tone="red" label="Overdue tasks" value={d.overdue_tasks} />
            <Kpi icon="coins" tone={d.payments_due.overdue_count ? "red" : "teal"} label="Client payments overdue" value={d.payments_due.overdue_count} sub={d.payments_due.overdue_count ? fmtMoneyShort(d.payments_due.overdue_amount) : `${fmtMoneyShort(d.payments_due.outstanding)} still to come`} to={project ? `/client-payments?project=${project}` : "/client-payments"} />
          </div>
          <div className="split">
            <div className="stack">
              <section className="card"><div className="card-head"><h2>Projects</h2><Link to="/projects">All projects</Link></div>
                <div className="table-wrap"><table>
                  <thead><tr><th>Project</th><th>Health</th><th style={{ width: 130 }}>Progress</th><th className="num">SPI</th><th className="num">CPI</th><th className="num">Budget</th><th className="num">Forecast</th></tr></thead>
                  <tbody>{d.projects.map((p: any) => <tr key={p.project_id}><td><Link to={`/projects/${p.project_id}`}><strong>{p.name}</strong></Link><span className="sub">{p.client_name ?? p.code}</span></td><td><span className={`health-dot ${p.health}`} aria-hidden="true" />{HEALTH[p.health]}</td><td><Progress value={p.progress} name={`${p.name} progress`} /></td><td className="num">{p.spi ?? "–"}</td><td className="num">{p.cpi ?? "–"}</td><td className="num">{fmtMoneyShort(p.bac)}</td><td className="num">{p.eac == null ? "–" : fmtMoneyShort(p.eac)}</td></tr>)}</tbody>
                </table></div></section>
              <section className="card"><div className="card-head"><h2><Icon name="edit" size={18} />Variation orders waiting</h2><Link to="/variation-orders">Open</Link></div>
                {d.pending_vo.length === 0 ? <p className="muted" style={{ margin: 0 }}>Nothing is waiting for approval.</p> : <ul className="list">{d.pending_vo.map((v: any) => <li key={v.id}><div><strong>{v.number} · {v.title}</strong><span className="sub">{v.project_name}</span></div><strong>{fmtMoney(v.cost_impact)}</strong></li>)}</ul>}</section>
              <section className="card"><h2><Icon name="alert" size={18} />Biggest risks</h2>
                {d.risks.length === 0 ? <p className="muted" style={{ margin: 0 }}>No project is at risk right now.</p> : <ul className="list">{d.risks.map((r: any) => <li key={r.project_id}><div><Link to={`/cost?project=${r.project_id}`}><strong>{r.name}</strong></Link><span className="sub">{r.reasons.join("; ")}</span></div><Pill kind={r.health} text={HEALTH[r.health]} /></li>)}</ul>}</section>
            </div>
            <aside className="stack">
              <section className="card widget"><h2>Project health</h2><Donut caption="projects" slices={[{ label: "On track", value: d.health.green, color: "#16a34a" }, { label: "Needs attention", value: d.health.amber, color: "#f59e0b" }, { label: "At risk", value: d.health.red, color: "#dc2626" }, { label: "No data yet", value: d.health.none, color: "#94a3b8" }]} /></section>
              <section className="card widget"><h2>Budget and money</h2><BarList format={fmtMoneyShort} rows={[{ label: "Approved budget", value: d.bac, color: "#0e7490" }, { label: "Spent", value: d.spent, color: "#f97316", max: d.bac }, { label: "Approved variations", value: d.approved_vo, color: "#7c3aed" }]} /></section>
              <section className="card widget tipbox"><h2>Health colours</h2><ul><li><span className="health-dot green" />On track.</li><li><span className="health-dot amber" />Overdue tasks, or schedule or cost slightly off.</li><li><span className="health-dot red" />Schedule or cost clearly off plan.</li></ul></section>
            </aside>
          </div>
        </>
      )}
    </>
  );
}
