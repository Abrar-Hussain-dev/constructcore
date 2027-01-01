import { useState } from "react";
import { Link } from "react-router-dom";
import { fmtDate } from "../format";
import { useLoad } from "../hooks";
import Icon from "../components/Icons";
import { EmptyState, PageHeader, Progress } from "../components/ui";
import { ErrorNote, Loading, Pill } from "../components/Kit";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function MyTasks() {
  const { data: tasks, error } = useLoad<any[]>("/my-tasks");
  const { data: settings } = useLoad<any>("/settings");
  const [onlyOpen, setOnlyOpen] = useState(false);
  const shown = (tasks ?? []).filter((t) => !onlyOpen || !t.logged_today);
  return (
    <>
      <PageHeader title="My tasks" subtitle="The tasks your manager assigned to you. Open a task to write today's log." actions={<Link to="/logs/new" className="btn"><Icon name="plus" size={16} />Write a log</Link>} />
      <ErrorNote text={error} />
      <div className="split">
        <section className="card">
          <div className="chips" role="group" aria-label="Filter" style={{ marginBottom: 14 }}>
            <button className="chip" aria-pressed={!onlyOpen} onClick={() => setOnlyOpen(false)}>All tasks</button>
            <button className="chip" aria-pressed={onlyOpen} onClick={() => setOnlyOpen(true)}>Not logged today</button>
          </div>
          {!tasks ? <Loading /> : shown.length === 0 ? <EmptyState icon="progress" title={tasks.length === 0 ? "No task is assigned to you yet" : "Every task has a log today"} text={tasks.length === 0 ? "Your Project Manager assigns tasks to you. They will appear here." : "Nothing is left to report for today."} /> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Task</th><th>Project</th><th>Planned</th><th style={{ width: 150 }}>Progress</th><th>Last log</th><th><span className="sr-only">Action</span></th></tr></thead>
              <tbody>{shown.map((t) => (
                <tr key={t.id}>
                  <td><Link to={`/tasks/${t.id}`}><strong>{t.wbs_code ? `${t.wbs_code} ` : ""}{t.name}</strong></Link></td><td>{t.project_name}</td>
                  <td>{fmtDate(t.planned_start)}<span className="sub">to {fmtDate(t.planned_finish)}</span></td>
                  <td><Progress value={t.percent_complete} name={`${t.name} progress`} /></td>
                  <td>{t.last_log_date ? <>{fmtDate(t.last_log_date)} <Pill kind={t.last_log_status} /></> : <span className="muted">No log yet</span>}</td>
                  <td><Link to={`/logs/new?task=${t.id}`} className={"btn" + (t.logged_today ? " secondary" : "")} style={{ minHeight: 38 }}>{t.logged_today ? "Add another" : "Write log"}</Link></td>
                </tr>))}</tbody>
            </table></div>
          )}
        </section>
        <aside className="stack">
          <section className="card widget"><h2>Daily cut-off</h2><p className="sub-note" style={{ margin: 0 }}>Send today's log before <strong>{settings?.log_cutoff ?? "…"}</strong>. After that it is marked late and needs a short reason.</p></section>
          <section className="card widget tipbox"><h2>Good logs</h2><ul><li>Say what was done, not only the percentage.</li><li>Attach at least one photo.</li><li>Write the material you used.</li></ul></section>
        </aside>
      </div>
    </>
  );
}
