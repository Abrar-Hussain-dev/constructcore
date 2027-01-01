import { useState } from "react";
import { Link } from "react-router-dom";
import { fmtDate } from "../format";
import { useLoad } from "../hooks";
import LogDetail from "../components/LogDetail";
import { ErrorNote, Kpi, Loading, Pill, ProjectSelect, useProjects } from "../components/Kit";
import { EmptyState, PageHeader } from "../components/ui";

/* eslint-disable @typescript-eslint/no-explicit-any */
const FILTERS: [string, string][] = [["submitted", "Waiting"], ["flagged", "Flagged"], ["late", "Late"], ["returned", "Returned"], ["verified", "Verified"], ["all", "All"]];

export default function LogReview() {
  const projects = useProjects();
  const [filter, setFilter] = useState("submitted");
  const [project, setProject] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const q = new URLSearchParams();
  if (filter === "submitted" || filter === "returned" || filter === "verified") q.set("status_filter", filter);
  if (filter === "flagged") { q.set("flagged", "true"); q.set("status_filter", "submitted"); }
  if (filter === "late") q.set("late", "true");
  if (project) q.set("project_id", project);
  const { data: logs, error, reload } = useLoad<any[]>(`/daily-logs?${q.toString()}`);
  const { data: all, reload: reloadAll } = useLoad<any[]>("/daily-logs?limit=300");
  const waiting = (all ?? []).filter((l) => l.status === "submitted");
  const changed = () => { reload(); reloadAll(); };

  return (
    <>
      <PageHeader title="Daily log review" subtitle="Check what the supervisors reported. A verified log updates the task progress and the stock." />
      <ErrorNote text={error} />
      <div className="grid kpis">
        <Kpi icon="clock" tone="orange" label="Waiting for you" value={waiting.length} />
        <Kpi icon="alert" tone="red" label="Waiting and flagged" value={waiting.filter((l) => l.quality === "flagged").length} />
        <Kpi icon="checkcircle" tone="green" label="Verified" value={(all ?? []).filter((l) => l.status === "verified").length} />
        <Kpi icon="file" tone="teal" label="Returned" value={(all ?? []).filter((l) => l.status === "returned").length} />
      </div>
      <div className="split">
        <section className="card">
          <div className="toolbar">
            <div className="chips" role="group" aria-label="Filter">{FILTERS.map(([v, t]) => <button key={v} className="chip" aria-pressed={filter === v} onClick={() => setFilter(v)}>{t}</button>)}</div>
            <div style={{ marginLeft: "auto" }}><ProjectSelect projects={projects} value={project} onChange={setProject} all="All projects" /></div>
          </div>
          {!logs ? <Loading /> : logs.length === 0 ? <EmptyState icon="checkcircle" title="Nothing to review here" text={filter === "submitted" ? "All logs are checked. New logs from your supervisors will appear here." : "No log matches this filter."} /> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Date</th><th>Task and project</th><th>Supervisor</th><th className="num">Progress</th><th>Checks</th><th>Status</th></tr></thead>
              <tbody>{logs.map((l) => (
                <tr key={l.id} className="clickable" onClick={() => setOpen(l.id)}>
                  <td>{fmtDate(l.log_date)}{l.is_late && <span className="sub"><Pill kind="late" text="Late" /></span>}</td>
                  <td><strong>{l.task_name}</strong><span className="sub">{l.project_name}</span></td><td>{l.user_name}</td>
                  <td className="num">{l.previous_percent}% → <strong>{l.progress_percent}%</strong></td>
                  <td><Pill kind={l.quality} text={l.quality === "ok" ? "Passed" : `${l.flags.length} to check`} /><span className="sub">{l.photo_count} photo(s)</span></td>
                  <td><Pill kind={l.status} /></td>
                </tr>))}</tbody>
            </table></div>
          )}
        </section>
        <aside className="stack">
          <section className="card widget tipbox"><h2>How to review</h2><ul><li>Open a log to see the photos, the material and what the checks found.</li><li><strong>Verify</strong> accepts it, locks it and updates the task.</li><li><strong>Return</strong> sends it back with your comment.</li></ul></section>
          <section className="card widget"><h2>Related</h2><ul className="mini-list"><li><Link to="/attendance" className="row-link"><span className="grow"><span className="name">Attendance records</span><span className="meta">Workers on site, by day</span></span></Link></li><li><Link to="/inventory" className="row-link"><span className="grow"><span className="name">Stock</span><span className="meta">Material in hand</span></span></Link></li></ul></section>
        </aside>
      </div>
      {open && <LogDetail id={open} onClose={() => setOpen(null)} onChanged={changed} />}
    </>
  );
}
