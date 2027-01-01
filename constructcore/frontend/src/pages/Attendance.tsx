import { useMemo, useState, type FormEvent } from "react";
import { api } from "../api";
import { useAuth } from "../auth";
import Icon from "../components/Icons";
import { useUi } from "../components/Feedback";
import { ErrorNote, Loading, ProjectSelect, useProjects } from "../components/Kit";
import { EmptyState, Field, PageHeader } from "../components/ui";
import { fmtDate, todayISO } from "../format";
import { useLoad } from "../hooks";

/* eslint-disable @typescript-eslint/no-explicit-any */
const TRADES = ["Masons", "Labour", "Carpenters", "Steel fixers", "Electricians", "Plumbers", "Painters", "Operators", "Helpers"];

export default function Attendance() {
  const { user } = useAuth();
  const { toast, confirm } = useUi();
  const isSup = user?.role === "site_supervisor";
  const projects = useProjects();
  const [filterProject, setFilterProject] = useState("");
  const { data: rows, error, reload } = useLoad<any[]>(`/attendance${filterProject ? `?project_id=${filterProject}` : ""}`);
  const { data: tasks } = useLoad<any[]>(isSup ? "/my-tasks" : null);
  const [f, setF] = useState({ project_id: "", task_id: "", att_date: todayISO(), trade: "Masons", workers_present: "", hours: "8" });
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState("");
  const myProjects = useMemo(() => { const m = new Map<number, string>(); (tasks ?? []).forEach((t) => m.set(t.project_id, t.project_name)); return Array.from(m.entries()); }, [tasks]);
  const projTasks = (tasks ?? []).filter((t) => String(t.project_id) === f.project_id);
  const errs: Record<string, string> = {};
  if (!f.project_id) errs.project_id = "Choose the project.";
  if (f.trade.trim().length < 2) errs.trade = "Enter the trade, for example Masons.";
  if (f.workers_present === "" || Number(f.workers_present) < 0 || !Number.isInteger(Number(f.workers_present))) errs.workers_present = "Enter the number of workers (a whole number, 0 or more).";
  if (Number(f.hours) < 0 || Number(f.hours) > 24) errs.hours = "Hours must be between 0 and 24.";
  const today = (rows ?? []).filter((r) => r.att_date === todayISO()).reduce((s, r) => s + r.workers_present, 0);

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setSubmitted(true); setServerError("");
    if (Object.keys(errs).length) return;
    try {
      await api("/attendance", { method: "POST", body: { project_id: Number(f.project_id), task_id: f.task_id ? Number(f.task_id) : null, att_date: f.att_date, trade: f.trade.trim(), workers_present: Number(f.workers_present), hours: Number(f.hours) } });
      toast("success", "Attendance saved."); setF({ ...f, workers_present: "" }); setSubmitted(false); reload();
    } catch (err) { setServerError((err as Error).message); }
  };
  const remove = async (id: number) => {
    if (!(await confirm({ title: "Delete this record?", message: "The attendance record is removed.", confirmLabel: "Delete", danger: true }))) return;
    try { await api(`/attendance/${id}`, { method: "DELETE" }); toast("success", "Record deleted."); reload(); } catch (e) { toast("error", (e as Error).message); }
  };

  return (
    <>
      <PageHeader title="Attendance" subtitle={isSup ? "Record how many workers were on site, by trade. The daily-log checks use these numbers." : "Workers recorded on your projects."} />
      <ErrorNote text={error} />
      <div className="split">
        <div className="stack">
          {isSup && (
            <form className="card" onSubmit={submit} noValidate>
              <h2>Record attendance</h2>
              <ErrorNote text={serverError} />
              <div className="form-grid">
                <Field label="Project" required error={submitted ? errs.project_id : undefined}><select value={f.project_id} onChange={(e) => setF({ ...f, project_id: e.target.value, task_id: "" })}><option value="">Choose</option>{myProjects.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></Field>
                <Field label="Task" hint="Optional."><select value={f.task_id} onChange={(e) => setF({ ...f, task_id: e.target.value })} disabled={!f.project_id}><option value="">Whole project</option>{projTasks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
                <Field label="Date" required><input type="date" max={todayISO()} min={new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10)} value={f.att_date} onChange={(e) => setF({ ...f, att_date: e.target.value })} /></Field>
                <Field label="Trade or crew" required error={submitted ? errs.trade : undefined}><input list="trades" value={f.trade} onChange={(e) => setF({ ...f, trade: e.target.value })} /></Field>
                <Field label="Workers present" required error={submitted ? errs.workers_present : undefined}><input type="number" min={0} inputMode="numeric" value={f.workers_present} onChange={(e) => setF({ ...f, workers_present: e.target.value })} /></Field>
                <Field label="Hours worked" error={submitted ? errs.hours : undefined}><input type="number" min={0} max={24} step="0.5" value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} /></Field>
              </div>
              <datalist id="trades">{TRADES.map((t) => <option key={t} value={t} />)}</datalist>
              <div style={{ marginTop: 16 }}><button className="btn"><Icon name="plus" size={16} />Save attendance</button></div>
            </form>
          )}
          <section className="card">
            <div className="card-head"><h2>Records</h2>{!isSup && <ProjectSelect projects={projects} value={filterProject} onChange={setFilterProject} all="All projects" />}</div>
            {!rows ? <Loading /> : rows.length === 0 ? <EmptyState icon="workforce" title="No attendance yet" text={isSup ? "Use the form above to record the workers on site." : "Supervisors record attendance every day."} /> : (
              <div className="table-wrap"><table className="compact">
                <thead><tr><th>Date</th><th>Trade</th><th>Task</th><th className="num">Workers</th><th className="num">Hours</th><th>By</th>{isSup && <th><span className="sr-only">Delete</span></th>}</tr></thead>
                <tbody>{rows.map((r) => <tr key={r.id}><td>{fmtDate(r.att_date)}</td><td>{r.trade}</td><td>{r.task_name ?? "Whole project"}</td><td className="num">{r.workers_present}</td><td className="num">{r.hours}</td><td>{r.user_name}</td>
                  {isSup && <td><button className="link bad" onClick={() => remove(r.id)}>Delete</button></td>}</tr>)}</tbody>
              </table></div>
            )}
          </section>
        </div>
        <aside className="stack">
          <section className="card widget"><h2>Today</h2><div className="stat-row"><div className="stat"><strong>{today}</strong><span>Workers recorded</span></div></div></section>
          <section className="card widget tipbox"><h2>Why it matters</h2><ul><li>A log that reports progress on a day with no workers recorded is flagged.</li><li>Finance can compare labour cost with the workers recorded.</li></ul></section>
        </aside>
      </div>
    </>
  );
}
