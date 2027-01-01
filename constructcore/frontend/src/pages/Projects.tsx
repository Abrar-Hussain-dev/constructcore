import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, STATUSES, type Project } from "../api";
import { useAuth } from "../auth";
import { Donut } from "../components/Charts";
import Icon from "../components/Icons";
import { EmptyState, PageHeader, PriorityBadge, Skeleton, StatusBadge } from "../components/ui";
import { fmtDate, fmtMoneyShort, label } from "../format";

export default function Projects() {
  const { user } = useAuth();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => { api<Project[]>("/projects").then(setProjects).catch((e) => { setError(e.message); setProjects([]); }); }, []);
  const isPm = user?.role === "project_manager";

  const shown = useMemo(() => (projects ?? []).filter((p) =>
    (!status || p.status === status) &&
    (!q || [p.name, p.code, p.client_name, p.city].some((v) => v?.toLowerCase().includes(q.toLowerCase())))), [projects, q, status]);
  const showBudget = (projects ?? []).some((p) => p.estimated_budget != null);
  const newBtn = isPm ? <Link to="/projects/new" className="btn"><Icon name="plus" size={16} />New project</Link> : undefined;

  return (
    <>
      <PageHeader title="Projects" subtitle={projects ? `${projects.length} project${projects.length === 1 ? "" : "s"}` : "Loading…"} actions={newBtn} />
      {error && <div className="alert error" role="alert"><Icon name="alert" />{error}</div>}
      <div className="split">
      <div className="card">
        <div style={{ display: "flex", gap: 14, marginBottom: 16, flexWrap: "wrap", alignItems: "center" }}>
          <div style={{ flex: "1 1 280px", maxWidth: 380 }}>
            <input type="search" aria-label="Search projects" placeholder="Search by name, code, client or city" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="chips" role="group" aria-label="Filter by status">
            <button className="chip" aria-pressed={status === ""} onClick={() => setStatus("")}>All</button>
            {STATUSES.map((s) => <button key={s.value} className="chip" aria-pressed={status === s.value} onClick={() => setStatus(s.value)}>{s.label}</button>)}
          </div>
        </div>
        {!projects ? (
          <div aria-busy="true">{[0, 1, 2].map((i) => <div key={i} style={{ padding: "12px 0" }}><Skeleton h={18} /></div>)}</div>
        ) : shown.length === 0 ? (
          projects.length === 0
            ? <EmptyState title="No projects yet" text={isPm ? "Create your first project to start planning." : "Projects you belong to will appear here."} action={newBtn} />
            : <EmptyState icon="search" title="No project matches" text="Try a different word or clear the status filter." action={<button className="btn secondary" onClick={() => { setQ(""); setStatus(""); }}>Clear filters</button>} />
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Project</th><th>Client</th><th>Type</th><th>City</th>{showBudget && <th>Budget</th>}<th>Schedule</th><th>Status</th></tr></thead>
              <tbody>
                {shown.map((p) => (
                  <tr key={p.id}>
                    <td><Link to={`/projects/${p.id}`}><strong>{p.name}</strong></Link><span className="sub">{p.code}</span></td>
                    <td>{p.client_name ?? "–"}</td><td>{p.project_type ?? "–"}</td><td>{p.city ?? p.location ?? "–"}</td>
                    {showBudget && <td>{fmtMoneyShort(p.estimated_budget)}</td>}
                    <td>{fmtDate(p.planned_start)}<span className="sub">to {fmtDate(p.planned_finish)}</span></td>
                    <td><StatusBadge status={p.status} /> <PriorityBadge priority={p.priority === "High" ? p.priority : null} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {projects && projects.length > 0 && <p className="muted" style={{ margin: "12px 0 0", fontSize: 13 }}>Showing {shown.length} of {projects.length}</p>}
      </div>
      <aside className="stack" aria-label="Summary">
        <section className="card widget"><h2>Projects by stage</h2>
          <Donut caption="projects" slices={[["planning", "#0e7490"], ["active", "#15803d"], ["on_hold", "#f59e0b"], ["completed", "#64748b"]].map(([s, c]) => ({ label: label(s), value: (projects ?? []).filter((p) => p.status === s).length, color: c }))} /></section>
        <section className="card widget tipbox"><h2>Tips</h2>
          <ul><li>Open a project to see its schedule, tasks and client.</li><li>Use the search box or a stage chip to narrow the list.</li>{isPm && <li>Choose the client when you create a project, or add a new one on the spot.</li>}</ul></section>
      </aside>
      </div>
    </>
  );
}
