import { useMemo, useState } from "react";
import { api } from "../api";
import { useAuth } from "../auth";
import Icon from "../components/Icons";
import { Modal, useUi } from "../components/Feedback";
import { ErrorNote, Loading, Pill, ProjectSelect, useProjects } from "../components/Kit";
import { EmptyState, Field, PageHeader } from "../components/ui";
import { fmtDateTime, fmtNum, label } from "../format";
import { useLoad } from "../hooks";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Inventory() {
  const { user } = useAuth();
  const { toast } = useUi();
  const projects = useProjects();
  const [project, setProject] = useState("");
  const { data: rows, error, reload } = useLoad<any[]>(`/inventory${project ? `?project_id=${project}` : ""}`);
  const { data: materials } = useLoad<any[]>("/materials");
  const [adjust, setAdjust] = useState(false);
  const [plan, setPlan] = useState(false);
  const [history, setHistory] = useState<any>(null);
  const canAdjust = user?.role === "procurement";
  const canPlan = user?.role === "procurement" || user?.role === "project_manager";
  const low = (rows ?? []).filter((r) => r.low || r.negative);
  const planProject = project || (projects && projects.length === 1 ? String(projects[0].id) : "");
  const stateOf = (r: any) => (r.negative ? ["bad", "Below zero"] : r.low ? ["warn", "Low"] : ["ok", "OK"]);
  const openHistory = async (r: any) => {
    try { setHistory({ row: r, items: await api<any[]>(`/inventory/movements?project_id=${r.project_id}&material_id=${r.material_id}`) }); } catch (e) { toast("error", (e as Error).message); }
  };
  const total = useMemo(() => (rows ?? []).length, [rows]);
  return (
    <>
      <PageHeader title="Inventory" subtitle="Material in hand on each project: what came in, what the site used, and what is left." actions={<>
        {canPlan && <button className="btn secondary" onClick={() => setPlan(true)} disabled={!planProject}>Planned quantities</button>}
        {canAdjust && <button className="btn" onClick={() => setAdjust(true)}><Icon name="plus" size={16} />Adjust stock</button>}</>} />
      <ErrorNote text={error} />
      <div className="split">
        <section className="card">
          <div className="toolbar"><ProjectSelect projects={projects} value={project} onChange={setProject} all="All projects" />{canPlan && !planProject && <small className="hint">Choose a project to set its planned quantities.</small>}</div>
          {!rows ? <Loading /> : rows.length === 0 ? <EmptyState icon="inbox" title="No stock yet" text="Stock appears when a delivery is recorded. Set planned quantities to see what is still to order." /> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Material</th><th>Project</th><th className="num">In stock</th><th>Level</th><th className="num">Planned</th><th className="num">Ordered</th><th className="num">To order</th><th className="num">Used</th><th><span className="sr-only">History</span></th></tr></thead>
              <tbody>{rows.map((r) => { const [k, t] = stateOf(r); const toOrder = r.planned_qty == null ? null : Math.max(r.planned_qty - r.ordered_qty, 0);
                return (<tr key={`${r.project_id}-${r.material_id}`}><td><strong>{r.material}</strong></td><td>{r.project_name}</td><td className="num"><strong>{fmtNum(r.stock, 1)}</strong> {r.unit}</td><td><Pill kind={k} text={t} /><span className="sub">reorder at {fmtNum(r.reorder_level)}</span></td>
                  <td className="num">{r.planned_qty == null ? "–" : fmtNum(r.planned_qty)}</td><td className="num">{fmtNum(r.ordered_qty)}</td><td className="num">{toOrder == null ? "–" : fmtNum(toOrder)}</td><td className="num">{fmtNum(r.consumed, 1)}</td>
                  <td><button className="link" onClick={() => openHistory(r)}>History</button></td></tr>); })}</tbody>
            </table></div>
          )}
        </section>
        <aside className="stack">
          <section className="card widget"><h2>At a glance</h2><div className="stat-row"><div className="stat"><strong>{total}</strong><span>Stock lines</span></div><div className="stat"><strong>{low.length}</strong><span>Low or below zero</span></div></div></section>
          <section className="card widget tipbox"><h2>How to read it</h2><ul><li><strong>In stock</strong> = received minus used by verified daily logs.</li><li><strong>To order</strong> = planned minus already ordered.</li><li>A line below zero means the site used more than was received. Check the logs.</li></ul></section>
        </aside>
      </div>
      {adjust && <Adjust projects={projects ?? []} materials={materials ?? []} onClose={() => setAdjust(false)} onSaved={() => { setAdjust(false); reload(); }} />}
      {plan && planProject && <Plan projectId={Number(planProject)} materials={materials ?? []} onClose={() => setPlan(false)} onSaved={() => { setPlan(false); reload(); }} />}
      {history && (
        <Modal title={`${history.row.material} · ${history.row.project_name}`} onClose={() => setHistory(null)} footer={<button className="btn secondary" onClick={() => setHistory(null)}>Close</button>}>
          {history.items.length === 0 ? <p className="muted">No movement yet.</p> : <div className="table-wrap"><table className="compact"><thead><tr><th>When</th><th>Type</th><th className="num">Quantity</th></tr></thead>
            <tbody>{history.items.map((m: any) => <tr key={m.id}><td>{fmtDateTime(m.created_at)}</td><td>{label(m.kind)}</td><td className="num" style={{ color: m.quantity < 0 ? "#b91c1c" : "#15803d" }}>{m.quantity > 0 ? "+" : ""}{fmtNum(m.quantity, 1)} {m.unit}</td></tr>)}</tbody></table></div>}
        </Modal>
      )}
    </>
  );
}

function Adjust({ projects, materials, onClose, onSaved }: { projects: any[]; materials: any[]; onClose: () => void; onSaved: () => void }) {
  const { toast } = useUi();
  const [f, setF] = useState({ project_id: "", material_id: "", quantity: "", note: "" });
  const [err, setErr] = useState("");
  const submit = async () => {
    if (!f.project_id || !f.material_id || !Number(f.quantity) || f.note.trim().length < 3) { setErr("Choose the project and the material, enter a quantity that is not zero, and write the reason."); return; }
    try { const r = await api<any>("/inventory/adjust", { method: "POST", body: { project_id: Number(f.project_id), material_id: Number(f.material_id), quantity: Number(f.quantity), note: f.note.trim() } }); toast("success", `Stock updated. It is now ${fmtNum(r.stock, 1)}.`); onSaved(); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <Modal title="Adjust stock" onClose={onClose} footer={<><button className="btn secondary" onClick={onClose}>Cancel</button><button className="btn" onClick={submit}>Save adjustment</button></>}>
      <ErrorNote text={err} />
      <div className="form-grid" style={{ gridTemplateColumns: "1fr" }}>
        <Field label="Project" required><select value={f.project_id} onChange={(e) => setF({ ...f, project_id: e.target.value })}><option value="">Choose</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}</select></Field>
        <Field label="Material" required><select value={f.material_id} onChange={(e) => setF({ ...f, material_id: e.target.value })}><option value="">Choose</option>{materials.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>)}</select></Field>
        <Field label="Quantity to add (use a minus sign to remove)" required hint="For example 50 to add 50, or -20 for 20 lost or damaged."><input type="number" step="any" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} /></Field>
        <Field label="Reason" required><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="For example: physical count, damaged in rain" /></Field>
      </div>
    </Modal>
  );
}

function Plan({ projectId, materials, onClose, onSaved }: { projectId: number; materials: any[]; onClose: () => void; onSaved: () => void }) {
  const { toast } = useUi();
  const { data: current } = useLoad<any[]>(`/projects/${projectId}/requirements`);
  const [qty, setQty] = useState<Record<number, string> | null>(null);
  const [err, setErr] = useState("");
  const values = qty ?? Object.fromEntries((current ?? []).map((r) => [r.material_id, String(r.planned_qty)]));
  const submit = async () => {
    try { await api(`/projects/${projectId}/requirements`, { method: "PUT", body: materials.filter((m) => Number(values[m.id]) > 0).map((m) => ({ material_id: m.id, planned_qty: Number(values[m.id]) })) }); toast("success", "Planned quantities saved."); onSaved(); }
    catch (e) { setErr((e as Error).message); }
  };
  return (
    <Modal title="Planned quantities" onClose={onClose} footer={<><button className="btn secondary" onClick={onClose}>Cancel</button><button className="btn" onClick={submit} disabled={!current}>Save</button></>}>
      <ErrorNote text={err} />
      <p className="muted" style={{ marginTop: 0 }}>How much of each material the project needs in total. It is used to see what is still to order and to estimate the effect of a price change.</p>
      {!current ? <Loading /> : <div className="lines">{materials.map((m) => <div key={m.id} className="line-row two"><strong>{m.name}</strong><Field label={`Planned (${m.unit})`}><input type="number" min={0} step="any" value={values[m.id] ?? ""} onChange={(e) => setQty({ ...values, [m.id]: e.target.value })} /></Field><span /></div>)}</div>}
    </Modal>
  );
}
