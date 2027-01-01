import { useState } from "react";
import { useParams } from "react-router-dom";
import { Pill, ErrorNote, Loading, ProtectedImage } from "../components/Kit";
import LogDetail from "../components/LogDetail";
import { PageHeader, Progress, EmptyState } from "../components/ui";
import { fmtDate, label } from "../format";
import { useLoad } from "../hooks";
import { useAuth } from "../auth";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function TaskDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data: d, error, reload } = useLoad<any>(`/tasks/${id}`);
  const [open, setOpen] = useState<number | null>(null);
  const canOpen = user?.role === "project_manager" || user?.role === "site_supervisor";
  if (error) return <ErrorNote text={error} />;
  if (!d) return <Loading rows={4} />;
  const t = d.task;
  return (
    <>
      <PageHeader title={`${t.wbs_code ? `${t.wbs_code} ` : ""}${t.name}`} crumbs={[{ label: "Projects", to: "/projects" }, { label: d.project.name, to: `/projects/${d.project.id}` }, { label: "Task" }]} subtitle={`${d.project.code} · ${t.assigned_to ? `Supervisor: ${t.assigned_to}` : "No supervisor assigned"}`} />
      <div className="split">
        <div className="stack">
          <section className="card"><h2>Task details</h2>
            <dl className="info-grid">
              <div><dt>Status</dt><dd>{label(t.status)}</dd></div><div><dt>Progress</dt><dd><Progress value={t.percent_complete} name="Task progress" /></dd></div>
              <div><dt>Planned</dt><dd>{fmtDate(t.planned_start)} to {fmtDate(t.planned_finish)}</dd></div><div><dt>Actual</dt><dd>{t.actual_start ? `${fmtDate(t.actual_start)} to ${t.actual_finish ? fmtDate(t.actual_finish) : "in progress"}` : "Not started"}</dd></div>
            </dl></section>
          <section className="card"><h2>Progress history</h2>
            {d.logs.length === 0 ? <EmptyState icon="file" title="No log yet" text="Daily logs for this task appear here." /> : (
              <div className="table-wrap"><table className="compact"><thead><tr><th>Date</th><th className="num">Progress</th><th>Status</th><th>Checks</th><th>By</th></tr></thead>
                <tbody>{d.logs.map((l: any) => <tr key={l.id} className={canOpen ? "clickable" : ""} onClick={() => canOpen && setOpen(l.id)}><td>{fmtDate(l.log_date)}</td><td className="num">{l.previous_percent}% → {l.progress_percent}%</td><td><Pill kind={l.status} /></td><td><Pill kind={l.quality} text={l.quality === "ok" ? "Passed" : `${l.flags.length} to check`} /></td><td>{l.user_name}</td></tr>)}</tbody></table></div>
            )}
          </section>
          {d.photos.length > 0 && <section className="card"><h2>Site photos</h2><div className="files-grid">{d.photos.map((p: any) => <div className="file-tile" key={p.photo_id}><ProtectedImage path={`/daily-logs/${p.log_id}/photos/${p.photo_id}`} alt={p.name} /><div className="cap"><strong>{p.name}</strong><span>{fmtDate(p.log_date)}</span></div></div>)}</div></section>}
        </div>
        <aside className="stack">
          <section className="card widget"><h2>Material used</h2>
            {d.materials_used.length === 0 ? <p className="muted" style={{ margin: 0 }}>No verified material use yet.</p> : <ul className="list">{d.materials_used.map((m: any) => <li key={m.name}><span>{m.name}</span><strong>{m.quantity} {m.unit}</strong></li>)}</ul>}
          </section>
        </aside>
      </div>
      {open && <LogDetail id={open} onClose={() => setOpen(null)} onChanged={reload} />}
    </>
  );
}
