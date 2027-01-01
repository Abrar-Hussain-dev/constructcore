import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type DashboardSummary } from "../api";
import { useAuth } from "../auth";
import { Donut } from "../components/Charts";
import Icon from "../components/Icons";
import { EmptyState, PageHeader, Progress, Skeleton, StatusBadge } from "../components/ui";
import { fmtDate, fmtDateTime, fmtMoneyShort, greeting, label } from "../format";
import { Kpi } from "../components/Kit";

const STATUS_COLORS: Record<string, string> = { planning: "#0e7490", active: "#15803d", on_hold: "#f59e0b", completed: "#64748b" };

export default function Dashboard() {
  const { user } = useAuth();
  const [d, setD] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api<DashboardSummary>("/dashboard/summary").then(setD).catch((e) => setError(e.message)); }, [user?.role]);

  const isPm = user?.role === "project_manager";
  const showBudget = d != null && d.projects.some((p) => p.estimated_budget != null);
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const quick = isPm ? <><Link to="/logs/review" className="btn secondary"><Icon name="checkcircle" size={16} />Review logs</Link><Link to="/clients" className="btn secondary"><Icon name="building" size={16} />Clients</Link><Link to="/projects/new" className="btn"><Icon name="plus" size={16} />New project</Link></> : undefined;

  const statusCounts: Record<string, number> = {};
  d?.projects.forEach((p) => { statusCounts[p.status] = (statusCounts[p.status] ?? 0) + 1; });
  const inProgress = d ? Math.max(d.totals.tasks - d.totals.completed_tasks - d.totals.overdue_tasks, 0) : 0;

  return (
    <>
      <PageHeader title={`${greeting()}, ${user?.full_name}`} subtitle={today} actions={quick} />
      {error && <div className="alert error" role="alert"><Icon name="alert" />{error}</div>}
      {!d ? (
        <div className="grid kpis" aria-busy="true" aria-label="Loading dashboard">
          {[0, 1, 2, 3].map((i) => <div className="card kpi" key={i}><Skeleton h={42} w={42} /><div style={{ flex: 1 }}><Skeleton h={12} w="60%" /><div style={{ height: 8 }} /><Skeleton h={22} w="40%" /></div></div>)}
        </div>
      ) : (
        <>
          <div className="grid kpis">
            <div className="card kpi teal"><div className="ico"><Icon name="building" size={22} /></div><div><span className="l">Active projects</span><strong>{d.totals.active_projects}</strong> <small>of {d.totals.projects}</small></div></div>
            <div className="card kpi orange"><div className="ico"><Icon name="progress" size={22} /></div><div><span className="l">{user?.role === "site_supervisor" ? "My tasks" : "Tasks"}</span><strong>{d.totals.tasks}</strong></div></div>
            <div className="card kpi green"><div className="ico"><Icon name="checkcircle" size={22} /></div><div><span className="l">Completed</span><strong>{d.totals.completed_tasks}</strong></div></div>
            <div className="card kpi red"><div className="ico"><Icon name="alert" size={22} /></div><div><span className="l">Overdue tasks</span><strong>{d.totals.overdue_tasks}</strong></div></div>
            {isPm && <Kpi icon="file" tone="orange" label="Daily logs waiting" value={d.extras?.logs_waiting ?? 0} sub={d.extras?.logs_flagged ? `${d.extras.logs_flagged} flagged` : undefined} to="/logs/review" />}
            {showBudget && <div className="card kpi purple"><div className="ico"><Icon name="coins" size={22} /></div><div><span className="l">Estimated budget</span><strong>{fmtMoneyShort(d.totals.estimated_budget_total)}</strong></div></div>}
          </div>

          <div className="split">
            <div className="stack">
              <section className="card" aria-labelledby="mp">
                <div className="card-head"><h2 id="mp"><Icon name="projects" size={18} />{isPm ? "My projects" : "Projects"}</h2><Link to="/projects">View all</Link></div>
                {d.projects.length === 0 ? (
                  <EmptyState icon="building" title="No projects yet" text={isPm ? "Create your first project to start planning tasks and the schedule." : "Projects you are part of will appear here."}
                    action={isPm ? <Link to="/projects/new" className="btn"><Icon name="plus" size={16} />Create project</Link> : undefined} />
                ) : (
                  <div className="table-wrap"><table>
                    <thead><tr><th>Project</th><th>Client</th><th>Status</th><th>Schedule</th><th style={{ width: 170 }}>Progress</th><th>Overdue</th></tr></thead>
                    <tbody>
                      {d.projects.map((p) => (
                        <tr key={p.id}>
                          <td><Link to={`/projects/${p.id}`}><strong>{p.name}</strong></Link><span className="sub">{p.code} · {p.project_type ?? "–"}{p.city ? ` · ${p.city}` : ""}</span></td>
                          <td>{p.client_name ?? "–"}</td><td><StatusBadge status={p.status} /></td>
                          <td>{fmtDate(p.planned_start)}<span className="sub">to {fmtDate(p.planned_finish)}</span></td>
                          <td><Progress value={p.progress} name={`${p.name} progress`} /></td>
                          <td>{p.overdue_count > 0 ? <span className="late">{p.overdue_count}</span> : "0"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                )}
              </section>
              <div className="grid two" style={{ marginTop: 0 }}>
                <section className="card"><div className="card-head"><h2><Icon name="alert" size={18} />Overdue tasks</h2></div>
                  <ul className="list">
                    {d.overdue_tasks.map((t) => <li key={t.id}><div><Link to={`/projects/${t.project_id}`}>{t.name}</Link><span className="sub">{t.project_name}{t.assigned_to ? ` · ${t.assigned_to}` : ""}</span></div><span className="late">{t.days_overdue} days late</span></li>)}
                    {d.overdue_tasks.length === 0 && <li className="muted">Nothing is overdue. Good work.</li>}
                  </ul></section>
                <section className="card"><div className="card-head"><h2><Icon name="clock" size={18} />Starting in the next 14 days</h2></div>
                  <ul className="list">
                    {d.upcoming_tasks.map((t) => <li key={t.id}><div><Link to={`/projects/${t.project_id}`}>{t.name}</Link><span className="sub">{t.project_name}{t.assigned_to ? ` · ${t.assigned_to}` : ""}</span></div><span className="soonchip">{fmtDate(t.planned_start)}</span></li>)}
                    {d.upcoming_tasks.length === 0 && <li className="muted">No tasks starting soon.</li>}
                  </ul></section>
              </div>
            </div>

            <aside className="stack" aria-label="Summary">
              <section className="card widget"><h2>Task status</h2>
                <Donut caption="tasks" slices={[{ label: "Completed", value: d.totals.completed_tasks, color: "#15803d" }, { label: "In progress or planned", value: inProgress, color: "#f97316" }, { label: "Overdue", value: d.totals.overdue_tasks, color: "#dc2626" }]} /></section>
              <section className="card widget"><h2>Projects by stage</h2>
                <Donut caption="projects" slices={["planning", "active", "on_hold", "completed"].map((s) => ({ label: label(s), value: statusCounts[s] ?? 0, color: STATUS_COLORS[s] }))} /></section>
              {(isPm || user?.role === "director") && (
                <section className="card widget"><div className="card-head"><h2>Recent activity</h2><Link to="/audit">Audit log</Link></div>
                  <ul className="list activity">
                    {d.recent_activity.slice(0, 5).map((a) => <li key={a.id}><span><span className="who">{a.user_name ?? "System"}</span> {a.action} {label(a.entity).toLowerCase()}<span className="sub">{fmtDateTime(a.created_at)}</span></span></li>)}
                    {d.recent_activity.length === 0 && <li className="muted">No activity yet.</li>}
                  </ul></section>
              )}
              {(isPm || user?.role === "director") && (
                <section className="card widget placeholder"><Icon name="ai" size={26} /><h2 style={{ margin: "8px 0 4px", justifyContent: "center" }}>AI Risk Center</h2>
                  <p style={{ margin: 0 }}>Delay and cost-overrun predictions will appear here once the AI service is connected.</p></section>
              )}
            </aside>
          </div>
        </>
      )}
    </>
  );
}
