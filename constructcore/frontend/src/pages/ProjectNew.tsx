import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, CONTRACT_TYPES, PRIORITIES, PROJECT_TYPES, STATUSES, type Client, type Project } from "../api";
import ClientForm from "../components/ClientForm";
import Icon from "../components/Icons";
import { useUi } from "../components/Feedback";
import { Field, PageHeader } from "../components/ui";

const empty = {
  name: "", code: "", project_type: "Residential", priority: "Medium", status: "planning", description: "",
  client_id: "", contract_type: "Lump sum", estimated_budget: "",
  address: "", city: "", location: "", area_sqft: "", floors: "", planned_start: "", planned_finish: "", actual_start: "",
};
type Form = typeof empty;
type Errors = Partial<Record<keyof Form, string>>;

function validate(f: Form): Errors {
  const e: Errors = {};
  if (f.name.trim().length < 2) e.name = "Enter the project name (at least 2 characters).";
  if (!f.client_id) e.client_id = "Choose the client, or add a new one.";
  if (!f.city.trim()) e.city = "Enter the city where the site is.";
  if (!f.planned_start) e.planned_start = "Choose the planned start date.";
  if (!f.planned_finish) e.planned_finish = "Choose the planned finish date.";
  else if (f.planned_start && f.planned_finish < f.planned_start) e.planned_finish = "The finish date cannot be before the start date.";
  if (f.estimated_budget !== "" && Number(f.estimated_budget) < 0) e.estimated_budget = "The budget cannot be negative.";
  if (f.area_sqft !== "" && Number(f.area_sqft) < 0) e.area_sqft = "The area cannot be negative.";
  if (f.floors !== "" && (Number(f.floors) < 0 || Number(f.floors) > 200 || !Number.isInteger(Number(f.floors)))) e.floors = "Enter a whole number of floors (0 to 200).";
  return e;
}

export default function ProjectNew() {
  const nav = useNavigate();
  const { toast } = useUi();
  const [f, setF] = useState<Form>(empty);
  const [touched, setTouched] = useState<Partial<Record<keyof Form, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState("");
  const [busy, setBusy] = useState(false);
  const [clients, setClients] = useState<Client[]>([]);
  const [adding, setAdding] = useState(false);
  const loadClients = useCallback(() => api<Client[]>("/clients").then(setClients).catch(() => setClients([])), []);
  useEffect(() => { loadClients(); }, [loadClients]);
  const chosen = clients.find((c) => String(c.id) === f.client_id);
  const errors = validate(f);
  const show = (k: keyof Form) => (submitted || touched[k] ? errors[k] : undefined);
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const blur = (k: keyof Form) => () => setTouched({ ...touched, [k]: true });
  const num = (v: string) => (v === "" ? null : Number(v));
  const txt = (v: string) => (v.trim() === "" ? null : v.trim());
  const errorCount = Object.keys(errors).length;

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setSubmitted(true); setServerError("");
    if (errorCount > 0) {
      window.setTimeout(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), 0);
      return;
    }
    setBusy(true);
    try {
      const p = await api<Project>("/projects", { method: "POST", body: {
        name: f.name.trim(), code: txt(f.code), project_type: f.project_type, priority: f.priority, status: f.status,
        description: txt(f.description), client_id: f.client_id ? Number(f.client_id) : null,
        contract_type: f.contract_type, estimated_budget: num(f.estimated_budget), address: txt(f.address), city: txt(f.city),
        location: txt(f.location), area_sqft: num(f.area_sqft), floors: num(f.floors),
        planned_start: f.planned_start, planned_finish: f.planned_finish, actual_start: txt(f.actual_start),
      } });
      toast("success", `Project ${p.code} was created. Next, add its team and tasks.`);
      nav(`/projects/${p.id}`);
    } catch (err) { setServerError((err as Error).message); setBusy(false); }
  };

  return (
    <>
      <PageHeader title="New project" crumbs={[{ label: "Projects", to: "/projects" }, { label: "New project" }]}
        subtitle="Fill in the details below. Fields marked * are required. You add tasks on the next page." />
      {serverError && <div className="alert error" role="alert"><Icon name="alert" /><div><strong>The project could not be saved.</strong> {serverError}</div></div>}
      {submitted && errorCount > 0 && <div className="alert error" role="alert"><Icon name="alert" />Please fix {errorCount} field{errorCount > 1 ? "s" : ""} marked in red, then try again.</div>}
      <form onSubmit={submit} noValidate>
        <div className="card">
          <p className="section-title"><span className="n">1</span>Project information</p>
          <div className="form-grid">
            <Field label="Project name" required wide error={show("name")}><input value={f.name} onChange={set("name")} onBlur={blur("name")} placeholder="e.g. Margalla Heights Residential Block" /></Field>
            <Field label="Project number" hint="Leave empty and the system creates one, such as PRJ-2026-003."><input value={f.code} onChange={set("code")} /></Field>
            <Field label="Project type"><select value={f.project_type} onChange={set("project_type")}>{PROJECT_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
            <Field label="Stage"><select value={f.status} onChange={set("status")}>{STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></Field>
            <Field label="Priority"><select value={f.priority} onChange={set("priority")}>{PRIORITIES.map((t) => <option key={t}>{t}</option>)}</select></Field>
            <Field label="Scope of work" wide hint="A short summary, for example: three-storey block with basement parking."><textarea value={f.description} onChange={set("description")} /></Field>
          </div>
        </div>

        <div className="card">
          <p className="section-title"><span className="n">2</span>Client and contract</p>
          <div className="form-grid">
            <div className="field wide">
              <div className="client-pick">
                <Field label="Client" required error={show("client_id")} hint={clients.length === 0 ? "No client yet. Add the first one." : undefined}>
                  <select value={f.client_id} onChange={set("client_id")} onBlur={blur("client_id")}>
                    <option value="">Choose a client</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}{c.company ? ` (${c.company})` : ""}</option>)}
                  </select>
                </Field>
                <button type="button" className="btn secondary" onClick={() => setAdding(true)}><Icon name="plus" size={16} />Add new client</button>
              </div>
              {chosen && <div className="client-card"><Icon name="building" size={20} /><div><strong>{chosen.name}</strong><div className="muted" style={{ fontSize: 13.5 }}>{chosen.mobile}{chosen.email ? ` · ${chosen.email}` : ""} · {chosen.city}</div><div className="muted" style={{ fontSize: 13.5 }}>{chosen.address}</div></div></div>}
            </div>
            <Field label="Contract type"><select value={f.contract_type} onChange={set("contract_type")}>{CONTRACT_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
            <Field label="Estimated budget (PKR)" error={show("estimated_budget")}><input type="number" inputMode="decimal" min={0} step="any" value={f.estimated_budget} onChange={set("estimated_budget")} onBlur={blur("estimated_budget")} placeholder="e.g. 185000000" /></Field>
          </div>
        </div>

        <div className="card">
          <p className="section-title"><span className="n">3</span>Site and size</p>
          <div className="form-grid">
            <Field label="Site address" wide><input value={f.address} onChange={set("address")} placeholder="Plot, street, sector" /></Field>
            <Field label="City" required error={show("city")}><input value={f.city} onChange={set("city")} onBlur={blur("city")} /></Field>
            <Field label="Area or sector"><input value={f.location} onChange={set("location")} /></Field>
            <Field label="Covered area (sq ft)" error={show("area_sqft")}><input type="number" inputMode="decimal" min={0} step="any" value={f.area_sqft} onChange={set("area_sqft")} onBlur={blur("area_sqft")} /></Field>
            <Field label="Number of floors" error={show("floors")}><input type="number" inputMode="numeric" min={0} max={200} value={f.floors} onChange={set("floors")} onBlur={blur("floors")} /></Field>
          </div>
        </div>

        <div className="card">
          <p className="section-title"><span className="n">4</span>Schedule</p>
          <div className="form-grid">
            <Field label="Planned start" required error={show("planned_start")}><input type="date" value={f.planned_start} onChange={set("planned_start")} onBlur={blur("planned_start")} /></Field>
            <Field label="Planned finish" required error={show("planned_finish")}><input type="date" min={f.planned_start || undefined} value={f.planned_finish} onChange={set("planned_finish")} onBlur={blur("planned_finish")} /></Field>
            <Field label="Actual start" hint="Only if work has already begun."><input type="date" value={f.actual_start} onChange={set("actual_start")} /></Field>
          </div>
          <p className="hint" style={{ marginTop: 14 }}>You will be the Project Manager of this project.</p>
        </div>

        <div className="sticky-actions">
          <Link to="/projects" className="btn secondary">Cancel</Link>
          <button className="btn" disabled={busy}>{busy ? "Creating…" : "Create project"}</button>
        </div>
      </form>
      {adding && <ClientForm onClose={() => setAdding(false)} onSaved={(c) => { setAdding(false); loadClients().then(() => setF((cur) => ({ ...cur, client_id: String(c.id) }))); }} />}
    </>
  );
}
