import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, STATUSES, type Client, type Dependency, type Project, type Task, type User } from "../api";
import { useAuth } from "../auth";
import { Donut } from "../components/Charts";
import Icon from "../components/Icons";
import { Modal, useUi } from "../components/Feedback";
import { EmptyState, Field, PageHeader, PriorityBadge, Progress, Skeleton, StatusBadge } from "../components/ui";
import { fmtDate, fmtMoney, label } from "../format";

const DAY = 86400000;
const t = (iso: string) => new Date(iso + "T00:00:00").getTime();

function Timeline({ project, tasks }: { project: Project; tasks: Task[] }) {
  const start = t(project.planned_start), end = t(project.planned_finish);
  const span = Math.max(end - start, DAY);
  const pct = (ms: number) => Math.max(0, Math.min(100, ((ms - start) / span) * 100));
  const today = Date.now();
  if (tasks.length === 0) return <EmptyState icon="clock" title="No schedule yet" text="Add tasks and their dates to see the schedule timeline." />;
  return (
    <div className="timeline" role="img" aria-label={`Schedule timeline with ${tasks.length} tasks`}>
      {tasks.map((k) => {
        const l = pct(t(k.planned_start)), r = pct(t(k.planned_finish) + DAY);
        return (
          <div className="tl-row" key={k.id}>
            <div className="tl-name" title={k.name}>{k.wbs_code ? `${k.wbs_code} ` : ""}{k.name}</div>
            <div className="tl-track">
              <div className="tl-bar" style={{ left: `${l}%`, width: `${Math.max(r - l, 1.5)}%` }} title={`${fmtDate(k.planned_start)} to ${fmtDate(k.planned_finish)}`} />
              {today >= start && today <= end && <div className="tl-today" style={{ left: `${pct(today)}%` }} />}
            </div>
          </div>
        );
      })}
      <div className="tl-axis"><span /><div><span>{fmtDate(project.planned_start)}</span><span>{fmtDate(project.planned_finish)}</span></div></div>
      <p className="hint" style={{ marginTop: 10 }}>The orange line marks today.</p>
    </div>
  );
}

type Tab = "overview" | "schedule" | "tasks" | "deps";

export default function ProjectDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { toast, confirm } = useUi();
  const [project, setProject] = useState<Project | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [deps, setDeps] = useState<Dependency[]>([]);
  const [supervisors, setSupervisors] = useState<User[]>([]);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("overview");
  const [modal, setModal] = useState<"task" | "dep" | null>(null);
  const [formError, setFormError] = useState("");
  const [form, setForm] = useState({ wbs_code: "", name: "", planned_start: "", planned_finish: "", assigned_to_id: "" });
  const [dep, setDep] = useState({ predecessor_id: "", successor_id: "" });
  const isPm = user?.role === "project_manager";
  const [client, setClient] = useState<Client | null>(null);
  const canSeeClient = user?.role === "project_manager" || user?.role === "director" || user?.role === "finance";

  const load = useCallback(async () => {
    try {
      setProject(await api<Project>(`/projects/${id}`));
      setTasks(await api<Task[]>(`/projects/${id}/tasks`));
      setDeps(await api<Dependency[]>(`/projects/${id}/dependencies`));
      if (isPm) setSupervisors(await api<User[]>("/users?role=site_supervisor"));
    } catch (e) { setError((e as Error).message); }
  }, [id, isPm]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (project?.client_id && canSeeClient) api<Client>(`/clients/${project.client_id}`).then(setClient).catch(() => setClient(null));
    else setClient(null);
  }, [project?.client_id, canSeeClient]);

  const closeModal = useCallback(() => { setModal(null); setFormError(""); }, []);

  const addTask = async (e: FormEvent) => {
    e.preventDefault(); setFormError("");
    if (form.planned_finish < form.planned_start) { setFormError("The finish date cannot be before the start date."); return; }
    try {
      await api(`/projects/${id}/tasks`, { method: "POST", body: {
        ...form, wbs_code: form.wbs_code || null, assigned_to_id: form.assigned_to_id ? Number(form.assigned_to_id) : null } });
      setForm({ wbs_code: "", name: "", planned_start: "", planned_finish: "", assigned_to_id: "" });
      closeModal(); toast("success", "Task added."); load();
    } catch (err) { setFormError((err as Error).message); }
  };
  const addDep = async (e: FormEvent) => {
    e.preventDefault(); setFormError("");
    try {
      await api(`/projects/${id}/dependencies`, { method: "POST", body: { predecessor_id: Number(dep.predecessor_id), successor_id: Number(dep.successor_id) } });
      setDep({ predecessor_id: "", successor_id: "" }); closeModal(); toast("success", "Dependency added."); load();
    } catch (err) { setFormError((err as Error).message); }
  };
  const removeDep = async (depId: number) => {
    if (!(await confirm({ title: "Remove dependency?", message: "The two tasks will no longer depend on each other.", confirmLabel: "Remove", danger: true }))) return;
    try { await api(`/dependencies/${depId}`, { method: "DELETE" }); toast("success", "Dependency removed."); load(); } catch (err) { toast("error", (err as Error).message); }
  };
  const archive = async (task: Task) => {
    if (!(await confirm({ title: "Archive this task?", message: `"${task.name}" will be hidden from the lists. The history stays in the audit log.`, confirmLabel: "Archive task", danger: true }))) return;
    try { await api(`/tasks/${task.id}`, { method: "DELETE" }); toast("success", "Task archived."); load(); } catch (err) { toast("error", (err as Error).message); }
  };
  const setStatus = async (status: string) => {
    try { setProject(await api<Project>(`/projects/${id}`, { method: "PATCH", body: { status } })); toast("success", `Project stage changed to ${label(status)}.`); }
    catch (err) { toast("error", (err as Error).message); }
  };
  const name = (tid: number) => tasks.find((x) => x.id === tid)?.name ?? `#${tid}`;

  if (!project) return error ? <div className="alert error" role="alert"><Icon name="alert" />{error}</div> : <div aria-busy="true"><Skeleton h={28} w="40%" /><div style={{ height: 18 }} /><Skeleton h={180} /></div>;
  const avg = tasks.length ? tasks.reduce((s, x) => s + x.percent_complete, 0) / tasks.length : 0;
  const place = [project.address, project.city].filter(Boolean).join(", ") || project.location || "–";
  const tabs: [Tab, string][] = [["overview", "Overview"], ["schedule", "Schedule"], ["tasks", `Tasks (${tasks.length})`], ["deps", `Dependencies (${deps.length})`]];

  return (
    <>
      <PageHeader title={project.name} crumbs={[{ label: "Projects", to: "/projects" }, { label: project.code }]}
        subtitle={<>{place}</>}
        actions={isPm ? (
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <label htmlFor="stage" className="muted" style={{ fontSize: 13 }}>Stage</label>
            <select id="stage" className="inline-select" value={project.status} onChange={(e) => setStatus(e.target.value)}>
              {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
        ) : undefined} />
      <div className="badges" style={{ marginTop: -12, marginBottom: 18 }}>
        <StatusBadge status={project.status} /><PriorityBadge priority={project.priority} />
        {project.project_type && <span className="badge">{project.project_type}</span>}
      </div>
      {error && <div className="alert error" role="alert"><Icon name="alert" />{error}</div>}

      <div className="tabs" role="tablist" aria-label="Project sections">
        {tabs.map(([k, text]) => <button key={k} role="tab" className="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{text}</button>)}
      </div>

      {tab === "overview" && (
        <div className="split">
        <div className="card">
          <h2>Project overview</h2>
          <dl className="info-grid">
            <div><dt>Client / owner</dt><dd>{project.client_name ?? "–"}</dd></div>
            <div><dt>Client contact</dt><dd>{project.client_contact ?? "–"}</dd></div>
            {project.contract_type !== null && <div><dt>Contract type</dt><dd>{project.contract_type ?? "–"}</dd></div>}
            {project.estimated_budget !== null && <div><dt>Estimated budget</dt><dd>{fmtMoney(project.estimated_budget)}</dd></div>}
            <div><dt>Site</dt><dd>{place}</dd></div>
            <div><dt>Covered area</dt><dd>{project.area_sqft ? `${project.area_sqft.toLocaleString("en-PK")} sq ft` : "–"}{project.floors ? ` · ${project.floors} floors` : ""}</dd></div>
            <div><dt>Planned schedule</dt><dd>{fmtDate(project.planned_start)} to {fmtDate(project.planned_finish)}</dd></div>
            <div><dt>Actual start</dt><dd>{fmtDate(project.actual_start)}</dd></div>
            <div><dt>Overall progress</dt><dd><Progress value={avg} name="Overall project progress" /></dd></div>
            <div><dt>Tasks</dt><dd>{tasks.length}</dd></div>
            {project.description && <div style={{ gridColumn: "1 / -1" }}><dt>Scope of work</dt><dd>{project.description}</dd></div>}
          </dl>
        </div>
       
        <aside className="stack">
          <section className="card widget"><h2>Task progress</h2>
            <Donut center={`${Math.round(avg)}%`} caption="complete" slices={[
              { label: "Completed", value: tasks.filter((x) => x.percent_complete >= 100).length, color: "#15803d" },
              { label: "In progress", value: tasks.filter((x) => x.percent_complete > 0 && x.percent_complete < 100).length, color: "#f97316" },
              { label: "Not started", value: tasks.filter((x) => x.percent_complete <= 0).length, color: "#94a3b8" }]} /></section>
          {client ? (
            <section className="card widget"><h2>Client</h2>
              <div className="client-card" style={{ marginTop: 0 }}><Icon name="building" size={20} /><div><strong>{client.name}</strong>
                <div className="muted" style={{ fontSize: 13.5 }}>{client.mobile}{client.alt_mobile ? ` / ${client.alt_mobile}` : ""}</div>
                <div className="muted" style={{ fontSize: 13.5 }}>{client.address}, {client.city}</div></div></div>
              <p style={{ margin: "12px 0 0" }}><Link to={`/clients/${client.id}`}>Open the client profile{client.files.length ? ` and ${client.files.length} blueprint file(s)` : ""}</Link></p></section>
          ) : project.client_name ? <section className="card widget"><h2>Client</h2><p style={{ margin: 0 }}><strong>{project.client_name}</strong></p>{project.client_contact && <p className="muted" style={{ margin: "4px 0 0" }}>{project.client_contact}</p>}</section> : null}
          <section className="card widget"><h2>Key dates</h2>
            <ul className="list"><li><span>Planned start</span><strong>{fmtDate(project.planned_start)}</strong></li><li><span>Planned finish</span><strong>{fmtDate(project.planned_finish)}</strong></li><li><span>Actual start</span><strong>{fmtDate(project.actual_start)}</strong></li></ul></section>
        </aside>
        </div>
      )}

      {tab === "schedule" && <div className="card"><h2>Schedule timeline</h2><Timeline project={project} tasks={tasks} /></div>}

      {tab === "tasks" && (
        <div className="card">
          <div className="card-head"><h2>Tasks</h2>{isPm && <button className="btn" onClick={() => setModal("task")}><Icon name="plus" size={16} />Add task</button>}</div>
          {tasks.length === 0 ? (
            <EmptyState icon="clock" title="No tasks yet" text={isPm ? "Break the work into tasks with start and finish dates, then give each task to a site supervisor." : "No tasks are assigned to you in this project."}
              action={isPm ? <button className="btn" onClick={() => setModal("task")}><Icon name="plus" size={16} />Add the first task</button> : undefined} />
          ) : (
            <div className="table-wrap"><table>
              <thead><tr><th>WBS</th><th>Task</th><th>Planned start</th><th>Planned finish</th><th style={{ width: 160 }}>Progress</th><th>Status</th>{isPm && <th><span className="sr-only">Actions</span></th>}</tr></thead>
              <tbody>
                {tasks.map((k) => (
                  <tr key={k.id}>
                    <td>{k.wbs_code ?? "–"}</td><td>{user?.role === "project_manager" || user?.role === "site_supervisor" || user?.role === "director" ? <Link to={`/tasks/${k.id}`}><strong>{k.name}</strong></Link> : <strong>{k.name}</strong>}</td><td>{fmtDate(k.planned_start)}</td><td>{fmtDate(k.planned_finish)}</td>
                    <td><Progress value={k.percent_complete} name={`${k.name} progress`} /></td><td>{label(k.status)}</td>
                    {isPm && <td><button className="link bad" onClick={() => archive(k)} aria-label={`Archive task ${k.name}`}>Archive</button></td>}
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </div>
      )}

      {tab === "deps" && (
        <div className="card">
          <div className="card-head"><h2>Task dependencies</h2>{isPm && tasks.length >= 2 && <button className="btn" onClick={() => setModal("dep")}><Icon name="plus" size={16} />Add dependency</button>}</div>
          <p className="muted">A dependency says which task must finish before another can start.</p>
          <ul className="list">
            {deps.map((d) => (
              <li key={d.id}><span><strong>{name(d.predecessor_id)}</strong> <span className="muted">must finish before</span> <strong>{name(d.successor_id)}</strong></span>
                {isPm && <button className="link bad" onClick={() => removeDep(d.id)}>Remove</button>}</li>
            ))}
            {deps.length === 0 && <li className="muted">{tasks.length < 2 ? "Add at least two tasks to link them." : "No dependencies yet."}</li>}
          </ul>
        </div>
      )}

      {modal === "task" && (
        <Modal title="Add task" wide onClose={closeModal}
          footer={<><button type="button" className="btn secondary" onClick={closeModal}>Cancel</button><button type="submit" form="task-form" className="btn">Add task</button></>}>
          <form id="task-form" onSubmit={addTask}>
            {formError && <div className="alert error" role="alert"><Icon name="alert" />{formError}</div>}
            <div className="form-grid">
              <Field label="Task name" required wide><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required minLength={2} placeholder="e.g. Excavation and foundation" /></Field>
              <Field label="WBS code" hint="Optional number such as 1.2."><input value={form.wbs_code} onChange={(e) => setForm({ ...form, wbs_code: e.target.value })} /></Field>
              <Field label="Assign to site supervisor">
                <select value={form.assigned_to_id} onChange={(e) => setForm({ ...form, assigned_to_id: e.target.value })}>
                  <option value="">Unassigned</option>{supervisors.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
                </select>
              </Field>
              <Field label="Planned start" required hint={`Between ${fmtDate(project.planned_start)} and ${fmtDate(project.planned_finish)}.`}><input type="date" min={project.planned_start} max={project.planned_finish} value={form.planned_start} onChange={(e) => setForm({ ...form, planned_start: e.target.value })} required /></Field>
              <Field label="Planned finish" required><input type="date" min={form.planned_start || project.planned_start} max={project.planned_finish} value={form.planned_finish} onChange={(e) => setForm({ ...form, planned_finish: e.target.value })} required /></Field>
            </div>
          </form>
        </Modal>
      )}

      {modal === "dep" && (
        <Modal title="Add dependency" onClose={closeModal}
          footer={<><button type="button" className="btn secondary" onClick={closeModal}>Cancel</button><button type="submit" form="dep-form" className="btn">Add dependency</button></>}>
          <form id="dep-form" onSubmit={addDep}>
            {formError && <div className="alert error" role="alert"><Icon name="alert" />{formError}</div>}
            <div className="form-grid" style={{ gridTemplateColumns: "1fr" }}>
              <Field label="Predecessor (finishes first)" required>
                <select value={dep.predecessor_id} onChange={(e) => setDep({ ...dep, predecessor_id: e.target.value })} required>
                  <option value="">Select a task</option>{tasks.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></Field>
              <Field label="Successor (starts after)" required hint="Circular chains (A, then B, then A) are not allowed.">
                <select value={dep.successor_id} onChange={(e) => setDep({ ...dep, successor_id: e.target.value })} required>
                  <option value="">Select a task</option>{tasks.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></Field>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
