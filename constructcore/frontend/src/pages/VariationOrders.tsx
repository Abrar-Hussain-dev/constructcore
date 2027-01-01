import { useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import Icon from "../components/Icons";
import { Modal, useUi } from "../components/Feedback";
import { ErrorNote, Loading, Pill, ProjectSelect, useProjects } from "../components/Kit";
import { EmptyState, Field, PageHeader } from "../components/ui";
import { fmtDate, fmtMoney, fmtMoneyShort } from "../format";
import { useLoad } from "../hooks";

/* eslint-disable @typescript-eslint/no-explicit-any */
const FILTERS: [string, string][] = [["", "All"], ["draft", "Draft"], ["submitted", "Waiting"], ["approved", "Approved"], ["rejected", "Rejected"]];

export default function VariationOrders() {
  const { user } = useAuth();
  const projects = useProjects();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState(user?.role === "director" ? "submitted" : "");
  const [project, setProject] = useState("");
  const qs = new URLSearchParams(); if (status) qs.set("status_filter", status); if (project) qs.set("project_id", project);
  const { data: rows, error, reload } = useLoad<any[]>(`/variation-orders?${qs.toString()}`);
  const [open, setOpen] = useState<any>(null);
  const isPm = user?.role === "project_manager";
  const adding = params.get("new") === "1";
  const sum = (s: string) => (rows ?? []).filter((r) => r.status === s).reduce((a, r) => a + r.cost_impact, 0);
  const filters = user?.role === "director" ? FILTERS.filter(([v]) => v !== "draft") : FILTERS;
  return (
    <>
      <PageHeader title="Variation orders" subtitle="Changes to the agreed scope. The manager raises them, finance checks the cost, and the Director approves." actions={isPm ? <button className="btn" onClick={() => setParams({ new: "1" })}><Icon name="plus" size={16} />New variation order</button> : undefined} />
      <ErrorNote text={error} />
      <div className="split">
        <section className="card">
          <div className="toolbar"><div className="chips" role="group" aria-label="Filter by status">{filters.map(([v, t]) => <button key={v} className="chip" aria-pressed={status === v} onClick={() => setStatus(v)}>{t}</button>)}</div><div style={{ marginLeft: "auto" }}><ProjectSelect projects={projects} value={project} onChange={setProject} all="All projects" /></div></div>
          {!rows ? <Loading /> : rows.length === 0 ? <EmptyState icon="edit" title="No variation order here" text={isPm ? "Raise one when the client asks for extra or changed work." : "Nothing matches this filter."} /> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Order</th><th>Project</th><th className="num">Cost (PKR)</th><th className="num">Time</th><th>Status</th></tr></thead>
              <tbody>{rows.map((v) => <tr key={v.id} className="clickable" onClick={() => setOpen(v)}><td><strong>{v.number}</strong><span className="sub">{v.title}</span></td><td>{v.project_name}</td><td className="num">{fmtMoney(v.cost_impact)}</td><td className="num">{v.time_impact_days ? `${v.time_impact_days > 0 ? "+" : ""}${v.time_impact_days} days` : "–"}</td><td><Pill kind={v.status} /></td></tr>)}</tbody>
            </table></div>
          )}
        </section>
        <aside className="stack">
          <section className="card widget"><h2>In this list</h2><dl className="kv"><dt>Waiting</dt><dd>{fmtMoneyShort(sum("submitted"))}</dd><dt>Approved</dt><dd>{fmtMoneyShort(sum("approved"))}</dd></dl></section>
          <section className="card widget tipbox"><h2>The steps</h2><ul><li><strong>Draft</strong>: the manager prepares it.</li><li><strong>Waiting</strong>: sent. Finance checks the cost. The Director decides.</li><li><strong>Approved</strong> orders are added to the approved budget.</li></ul></section>
        </aside>
      </div>
      {adding && <VoForm projects={projects ?? []} onClose={() => setParams({})} onSaved={() => { setParams({}); reload(); }} />}
      {open && <VoDetail vo={open} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); reload(); }} />}
    </>
  );
}

function VoForm({ projects, onClose, onSaved }: { projects: any[]; onClose: () => void; onSaved: () => void }) {
  const { toast } = useUi();
  const [f, setF] = useState({ project_id: "", title: "", description: "", reason: "", cost_impact: "", time_impact_days: "0" });
  const [submitted, setSubmitted] = useState(false); const [err, setErr] = useState("");
  const errs: Record<string, string> = {};
  if (!f.project_id) errs.project_id = "Choose the project."; if (f.title.trim().length < 3) errs.title = "Give the order a short title."; if (f.cost_impact === "" || Number.isNaN(Number(f.cost_impact))) errs.cost_impact = "Enter the cost in PKR (0 if there is none).";
  const save = async (submit: boolean) => {
    setSubmitted(true); setErr("");
    if (Object.keys(errs).length) return;
    try { const r = await api<any>("/variation-orders", { method: "POST", body: { project_id: Number(f.project_id), title: f.title.trim(), description: f.description.trim() || null, reason: f.reason.trim() || null, cost_impact: Number(f.cost_impact), time_impact_days: Number(f.time_impact_days) || 0, submit } }); toast("success", submit ? `${r.number} was sent for approval.` : `${r.number} was saved as a draft.`); onSaved(); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <Modal title="New variation order" wide onClose={onClose} footer={<><button className="btn secondary" onClick={onClose}>Cancel</button><button className="btn secondary" onClick={() => save(false)}>Save as draft</button><button className="btn" onClick={() => save(true)}>Send for approval</button></>}>
      <form onSubmit={(e: FormEvent) => e.preventDefault()} noValidate><ErrorNote text={err} />
        <div className="form-grid">
          <Field label="Project" required error={submitted ? errs.project_id : undefined}><select value={f.project_id} onChange={(e) => setF({ ...f, project_id: e.target.value })}><option value="">Choose</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}</select></Field>
          <Field label="Title" required error={submitted ? errs.title : undefined}><input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="Cost impact (PKR)" required error={submitted ? errs.cost_impact : undefined} hint="Use a minus sign for a saving."><input type="number" step="any" value={f.cost_impact} onChange={(e) => setF({ ...f, cost_impact: e.target.value })} inputMode="decimal" /></Field>
          <Field label="Time impact (days)" hint="Extra days needed. 0 if none."><input type="number" step="1" value={f.time_impact_days} onChange={(e) => setF({ ...f, time_impact_days: e.target.value })} /></Field>
          <Field label="What changes" wide><textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
          <Field label="Why" wide><textarea value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
        </div>
      </form>
    </Modal>
  );
}

function VoDetail({ vo, onClose, onChanged }: { vo: any; onClose: () => void; onChanged: () => void }) {
  const { user } = useAuth();
  const { toast } = useUi();
  const [cost, setCost] = useState(String(vo.cost_impact)); const [note, setNote] = useState(vo.finance_note ?? ""); const [decision, setDecision] = useState(""); const [rejecting, setRejecting] = useState(false);
  const [err, setErr] = useState("");
  const run = async (fn: () => Promise<unknown>, ok: string) => { setErr(""); try { await fn(); toast("success", ok); onChanged(); } catch (e) { setErr((e as Error).message); } };
  const role = user?.role;
  return (
    <Modal title={`${vo.number} · ${vo.title}`} wide onClose={onClose} footer={<>
      <button className="btn secondary" onClick={onClose}>Close</button>
      {role === "project_manager" && vo.status === "draft" && <button className="btn" onClick={() => run(() => api(`/variation-orders/${vo.id}/submit`, { method: "POST" }), "Sent for approval.")}>Send for approval</button>}
      {role === "finance" && vo.status === "submitted" && <button className="btn" onClick={() => run(() => api(`/variation-orders/${vo.id}`, { method: "PATCH", body: { cost_impact: Number(cost), finance_note: note || null } }), "Cost saved.")}>Save cost check</button>}
      {role === "director" && vo.status === "submitted" && !rejecting && <><button className="btn secondary" onClick={() => setRejecting(true)}>Reject</button><button className="btn" onClick={() => run(() => api(`/variation-orders/${vo.id}/decide`, { method: "POST", body: { approve: true, note: decision || null } }), "Approved. The approved budget is updated.")}><Icon name="check" size={16} />Approve</button></>}
      {role === "director" && rejecting && <button className="btn danger" disabled={decision.trim().length < 3} onClick={() => run(() => api(`/variation-orders/${vo.id}/decide`, { method: "POST", body: { approve: false, note: decision } }), "Rejected.")}>Reject order</button>}
    </>}>
      <ErrorNote text={err} />
      <div style={{ display: "flex", gap: 8, marginBottom: 14 }}><Pill kind={vo.status} /></div>
      <dl className="info-grid">
        <div><dt>Project</dt><dd>{vo.project_name}</dd></div><div><dt>Raised by</dt><dd>{vo.created_by} · {fmtDate(vo.created_at)}</dd></div>
        <div><dt>Cost impact</dt><dd>{fmtMoney(vo.cost_impact)}</dd></div><div><dt>Time impact</dt><dd>{vo.time_impact_days ? `${vo.time_impact_days} days` : "None"}</dd></div>
        {vo.description && <div style={{ gridColumn: "1 / -1" }}><dt>What changes</dt><dd>{vo.description}</dd></div>}
        {vo.reason && <div style={{ gridColumn: "1 / -1" }}><dt>Why</dt><dd>{vo.reason}</dd></div>}
        {vo.finance_note && <div style={{ gridColumn: "1 / -1" }}><dt>Finance note</dt><dd>{vo.finance_note}</dd></div>}
        {vo.decided_by && <div style={{ gridColumn: "1 / -1" }}><dt>Decision</dt><dd>{vo.decided_by} · {fmtDate(vo.decided_at)}{vo.decision_note ? `: ${vo.decision_note}` : ""}</dd></div>}
      </dl>
      {role === "finance" && vo.status === "submitted" && <div className="form-grid" style={{ marginTop: 16 }}><Field label="Checked cost (PKR)"><input type="number" step="any" value={cost} onChange={(e) => setCost(e.target.value)} /></Field><Field label="Note"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field></div>}
      {role === "director" && vo.status === "submitted" && <div style={{ marginTop: 16 }}><Field label={rejecting ? "Reason for rejecting" : "Note (optional)"} required={rejecting}><textarea value={decision} onChange={(e) => setDecision(e.target.value)} /></Field></div>}
    </Modal>
  );
}
