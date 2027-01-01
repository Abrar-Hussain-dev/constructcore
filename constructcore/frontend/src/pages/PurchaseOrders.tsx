import { useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import Icon from "../components/Icons";
import { Modal, useUi } from "../components/Feedback";
import { ErrorNote, Loading, Pill, ProjectSelect, useProjects } from "../components/Kit";
import { EmptyState, Field, PageHeader, Progress } from "../components/ui";
import { fmtDate, fmtMoney, fmtNum, todayISO } from "../format";
import { useLoad } from "../hooks";

/* eslint-disable @typescript-eslint/no-explicit-any */
const STATUS: [string, string][] = [["", "All"], ["draft", "Draft"], ["ordered", "Ordered"], ["part_delivered", "Part delivered"], ["closed", "Closed"], ["cancelled", "Cancelled"]];
type Line = { material_id: string; quantity: string; unit_rate: string };

export default function PurchaseOrders() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const projects = useProjects();
  const [status, setStatus] = useState("");
  const [project, setProject] = useState("");
  const qs = new URLSearchParams(); if (status) qs.set("status_filter", status); if (project) qs.set("project_id", project);
  const { data: rows, error, reload } = useLoad<any[]>(`/purchase-orders?${qs.toString()}`);
  const canEdit = user?.role === "procurement";
  const adding = params.get("new") === "1";
  const open = (rows ?? []).filter((r) => r.status === "ordered" || r.status === "part_delivered");
  const total = open.reduce((s, r) => s + r.total_value, 0);
  const addBtn = canEdit ? <button className="btn" onClick={() => setParams({ new: "1" })}><Icon name="plus" size={16} />New purchase order</button> : undefined;

  return (
    <>
      <PageHeader title="Purchase orders" subtitle="Orders placed with suppliers, and how much of each has arrived." actions={addBtn} />
      <ErrorNote text={error} />
      <div className="split">
        <section className="card">
          <div className="toolbar">
            <div className="chips" role="group" aria-label="Filter by status">{STATUS.map(([v, t]) => <button key={v} className="chip" aria-pressed={status === v} onClick={() => setStatus(v)}>{t}</button>)}</div>
            <div style={{ marginLeft: "auto" }}><ProjectSelect projects={projects} value={project} onChange={setProject} all="All projects" /></div>
          </div>
          {!rows ? <Loading /> : rows.length === 0 ? <EmptyState icon="procurement" title="No order here" text={canEdit ? "Create a purchase order for the material a project needs." : "Procurement creates the orders."} action={addBtn} /> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Order</th><th>Supplier</th><th>Status</th><th>Expected</th><th className="num">Value</th><th style={{ width: 130 }}>Received</th></tr></thead>
              <tbody>{rows.map((o) => (
                <tr key={o.id} className="clickable" onClick={() => nav(`/purchase-orders/${o.id}`)}>
                  <td><Link to={`/purchase-orders/${o.id}`} onClick={(e) => e.stopPropagation()}><strong>{o.number}</strong></Link><span className="sub">{o.project_name}</span></td><td>{o.supplier_name}</td>
                  <td><Pill kind={o.status} />{o.late && <span className="sub"><Pill kind="late" text="Late" /></span>}</td>
                  <td>{o.expected_date ? fmtDate(o.expected_date) : "–"}</td><td className="num">{fmtMoney(o.total_value)}</td><td><Progress value={o.received_pct} name={`${o.number} received`} /></td>
                </tr>))}</tbody>
            </table></div>
          )}
        </section>
        <aside className="stack">
          <section className="card widget"><h2>Open orders</h2><div className="stat-row"><div className="stat"><strong>{open.length}</strong><span>Ordered, not closed</span></div><div className="stat"><strong style={{ fontSize: 18 }}>{fmtMoney(total)}</strong><span>Value</span></div></div></section>
          <section className="card widget tipbox"><h2>Status guide</h2><ul><li><strong>Draft</strong> can still be changed.</li><li><strong>Ordered</strong> was sent to the supplier.</li><li><strong>Part delivered</strong> has some deliveries.</li><li><strong>Closed</strong> arrived in full.</li></ul></section>
        </aside>
      </div>
      {adding && <OrderForm onClose={() => setParams({})} onSaved={(id) => { setParams({}); reload(); nav(`/purchase-orders/${id}`); }} />}
    </>
  );
}

function OrderForm({ onClose, onSaved }: { onClose: () => void; onSaved: (id: number) => void }) {
  const { toast } = useUi();
  const projects = useProjects();
  const { data: suppliers } = useLoad<any[]>("/suppliers");
  const { data: materials } = useLoad<any[]>("/materials");
  const { data: rates } = useLoad<any[]>("/material-rates/latest");
  const [project, setProject] = useState(""); const [supplier, setSupplier] = useState(""); const [expected, setExpected] = useState(""); const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>([{ material_id: "", quantity: "", unit_rate: "" }]);
  const [submitted, setSubmitted] = useState(false); const [serverError, setServerError] = useState("");
  const total = useMemo(() => lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unit_rate) || 0), 0), [lines]);
  const rateOf = (mid: string) => (rates ?? []).find((r) => String(r.material_id) === mid);
  const errs: Record<string, string> = {};
  if (!project) errs.project = "Choose the project."; if (!supplier) errs.supplier = "Choose the supplier.";
  if (expected && expected < todayISO()) errs.expected = "The expected date cannot be in the past.";
  lines.forEach((l, i) => { if (!l.material_id || !(Number(l.quantity) > 0) || !(Number(l.unit_rate) >= 0) || l.unit_rate === "") errs[`l${i}`] = "Choose the material and enter a quantity and a rate."; });
  const save = async (place: boolean) => {
    setSubmitted(true); setServerError("");
    if (Object.keys(errs).length) return;
    try {
      const r = await api<any>("/purchase-orders", { method: "POST", body: { project_id: Number(project), supplier_id: Number(supplier), expected_date: expected || null, notes: notes.trim() || null, place_order: place,
        lines: lines.map((l) => ({ material_id: Number(l.material_id), quantity: Number(l.quantity), unit_rate: Number(l.unit_rate) })) } });
      toast("success", place ? `${r.number} was placed. The money is now reserved in the budget.` : `${r.number} was saved as a draft.`); if (r.warning) toast("error", r.warning); onSaved(r.id);
    } catch (e) { setServerError((e as Error).message); }
  };
  return (
    <Modal title="New purchase order" wide onClose={onClose} footer={<><button className="btn secondary" onClick={onClose}>Cancel</button><button className="btn secondary" onClick={() => save(false)}>Save as draft</button><button className="btn" onClick={() => save(true)}>Place order</button></>}>
      <form onSubmit={(e: FormEvent) => e.preventDefault()} noValidate>
        <ErrorNote text={serverError} />
        <div className="form-grid">
          <Field label="Project" required error={submitted ? errs.project : undefined}><select value={project} onChange={(e) => setProject(e.target.value)}><option value="">Choose</option>{(projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}</select></Field>
          <Field label="Supplier" required error={submitted ? errs.supplier : undefined}><select value={supplier} onChange={(e) => setSupplier(e.target.value)}><option value="">Choose</option>{(suppliers ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
          <Field label="Expected delivery date" error={submitted ? errs.expected : undefined}><input type="date" min={todayISO()} value={expected} onChange={(e) => setExpected(e.target.value)} /></Field>
          <Field label="Notes"><input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        </div>
        <p className="section-title" style={{ margin: "20px 0 10px" }}>Material lines</p>
        <div className="lines">
          {lines.map((l, i) => {
            const mat = (materials ?? []).find((m) => String(m.id) === l.material_id); const mr = rateOf(l.material_id);
            return (
              <div key={i}>
                <div className="line-row">
                  <Field label="Material" error={submitted ? errs[`l${i}`] : undefined}><select value={l.material_id} onChange={(e) => { const v = e.target.value; const r = rateOf(v); setLines(lines.map((x, j) => j === i ? { ...x, material_id: v, unit_rate: x.unit_rate || (r?.rate ? String(r.rate) : "") } : x)); }}><option value="">Choose</option>{(materials ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
                  <Field label={`Quantity${mat ? ` (${mat.unit})` : ""}`}><input type="number" min={0} step="any" value={l.quantity} onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, quantity: e.target.value } : x))} inputMode="decimal" /></Field>
                  <Field label="Rate (PKR)"><input type="number" min={0} step="any" value={l.unit_rate} onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, unit_rate: e.target.value } : x))} inputMode="decimal" /></Field>
                  <button type="button" className="link bad" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label="Remove this line">Remove</button>
                </div>
                {mr?.rate != null && <small className="hint">Latest market rate: PKR {fmtNum(mr.rate)} per {mr.unit}</small>}
              </div>
            );
          })}
          <div><button type="button" className="btn secondary" onClick={() => setLines([...lines, { material_id: "", quantity: "", unit_rate: "" }])}><Icon name="plus" size={16} />Add a line</button></div>
        </div>
        <p style={{ textAlign: "right", fontSize: 18, margin: "16px 0 0" }}>Total: <strong>{fmtMoney(total)}</strong></p>
      </form>
    </Modal>
  );
}
