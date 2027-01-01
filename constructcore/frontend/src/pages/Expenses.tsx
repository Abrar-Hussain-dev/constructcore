import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import Icon from "../components/Icons";
import { Modal, useUi } from "../components/Feedback";
import { ErrorNote, Loading, ProjectSelect, useProjects } from "../components/Kit";
import { EmptyState, Field, PageHeader } from "../components/ui";
import { fmtDate, fmtMoney, fmtNum, todayISO } from "../format";
import { useLoad } from "../hooks";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Expenses() {
  const { user } = useAuth();
  const { toast, confirm } = useUi();
  const projects = useProjects();
  const { data: cats } = useLoad<any[]>("/cost-categories");
  const [params, setParams] = useSearchParams();
  const [project, setProject] = useState(params.get("project") ?? ""); const [cat, setCat] = useState(""); const [from, setFrom] = useState(""); const [to, setTo] = useState("");
  const qs = new URLSearchParams(); if (project) qs.set("project_id", project); if (cat) qs.set("category_id", cat); if (from) qs.set("date_from", from); if (to) qs.set("date_to", to);
  const { data, error, reload } = useLoad<any>(`/expenses?${qs.toString()}`);
  const [edit, setEdit] = useState<any>(null);
  const canEdit = user?.role === "finance";
  const adding = params.get("new") === "1" || edit !== null;
  const byCat = useMemo(() => { const m: Record<string, number> = {}; (data?.items ?? []).forEach((e: any) => { m[e.category] = (m[e.category] ?? 0) + e.amount; }); return Object.entries(m).sort((a, b) => b[1] - a[1]); }, [data]);
  const close = () => { setEdit(null); if (params.get("new")) setParams({}); };
  const remove = async (e: any) => {
    if (!(await confirm({ title: "Delete this expense?", message: `${fmtMoney(e.amount)} (${e.category}) is removed from the totals. The change stays in the audit log.`, confirmLabel: "Delete expense", danger: true }))) return;
    try { await api(`/expenses/${e.id}`, { method: "DELETE" }); toast("success", "Expense deleted."); reload(); } catch (x) { toast("error", (x as Error).message); }
  };
  return (
    <>
      <PageHeader title="Expenses" subtitle="Money actually spent on the projects, by category." actions={canEdit ? <button className="btn" onClick={() => setEdit({})}><Icon name="plus" size={16} />Add expense</button> : undefined} />
      <ErrorNote text={error} />
      <div className="split">
        <section className="card">
          <div className="toolbar">
            <ProjectSelect projects={projects} value={project} onChange={setProject} all="All projects" />
            <label className="inline-field"><span>Category</span><select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All</option>{(cats ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label className="inline-field"><span>From</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label className="inline-field"><span>To</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
          {!data ? <Loading /> : data.items.length === 0 ? <EmptyState icon="coins" title="No expense here" text={canEdit ? "Record the first expense of a project." : "No expense matches the filters."} action={canEdit ? <button className="btn" onClick={() => setEdit({})}><Icon name="plus" size={16} />Add expense</button> : undefined} /> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Date</th><th>Category</th><th>Project</th><th>Vendor and reference</th><th className="num">Amount (PKR)</th>{canEdit && <th><span className="sr-only">Actions</span></th>}</tr></thead>
              <tbody>{data.items.map((e: any) => (
                <tr key={e.id}><td>{fmtDate(e.expense_date)}</td><td><strong>{e.category}</strong>{e.task_name && <span className="sub">{e.task_name}</span>}</td><td>{e.project_name}</td><td>{e.vendor ?? "–"}<span className="sub">{e.reference ?? ""}{e.po_number ? ` · paid against ${e.po_number}` : ""}</span></td><td className="num">{fmtNum(e.amount)}</td>
                  {canEdit && <td><div className="row-actions"><button className="link" onClick={() => setEdit(e)}><Icon name="edit" size={14} /> Edit</button><button className="link bad" onClick={() => remove(e)}>Delete</button></div></td>}</tr>))}
                <tr className="rowtotal"><td colSpan={4}>Total of the list</td><td className="num">{fmtNum(data.total)}</td>{canEdit && <td />}</tr></tbody>
            </table></div>
          )}
        </section>
        <aside className="stack">
          <section className="card widget"><h2>By category (this list)</h2>{byCat.length === 0 ? <p className="muted" style={{ margin: 0 }}>Nothing to show.</p> : <ul className="list">{byCat.map(([c, v]) => <li key={c}><span>{c}</span><strong>{fmtNum(v)}</strong></li>)}</ul>}</section>
          <section className="card widget tipbox"><h2>Good to know</h2><ul><li>Spending above a category's budget sends a warning to the manager.</li><li>Deleted expenses stay in the audit log.</li></ul></section>
        </aside>
      </div>
      {adding && <ExpenseForm expense={edit?.id ? edit : undefined} projects={projects ?? []} cats={cats ?? []} defaultProject={project} onClose={close} onSaved={(warning) => { close(); toast(warning ? "error" : "success", warning ?? "Expense saved."); reload(); }} />}
    </>
  );
}

function ExpenseForm({ expense, projects, cats, defaultProject, onClose, onSaved }: { expense?: any; projects: any[]; cats: any[]; defaultProject: string; onClose: () => void; onSaved: (warning?: string) => void }) {
  const [f, setF] = useState({ po_id: "", project_id: expense ? String(expense.project_id) : defaultProject, category_id: expense ? String(expense.category_id) : "", expense_date: expense?.expense_date ?? todayISO(), amount: expense ? String(expense.amount) : "", vendor: expense?.vendor ?? "", reference: expense?.reference ?? "", notes: expense?.notes ?? "" });
  const [submitted, setSubmitted] = useState(false); const [err, setErr] = useState("");
  const [orders, setOrders] = useState<any[]>([]);
  useEffect(() => { if (expense || !f.project_id) { setOrders([]); return; } api<any[]>(`/projects/${f.project_id}/payable-orders`).then(setOrders).catch(() => setOrders([])); }, [f.project_id, expense]);
  const chosen = orders.find((o) => String(o.id) === f.po_id);
  const pickOrder = (id: string) => {
    const o = orders.find((x) => String(x.id) === id);
    setF(o ? { ...f, po_id: id, category_id: o.category_id ? String(o.category_id) : f.category_id, amount: String(Math.round(o.left)), vendor: o.supplier ?? f.vendor, reference: f.reference || o.number } : { ...f, po_id: "" });
  };
  const errs: Record<string, string> = {};
  if (chosen && Number(f.amount) > chosen.left + 0.5) errs.amount = `${chosen.number} has only PKR ${Math.round(chosen.left).toLocaleString("en-PK")} left to pay.`;
  if (!f.project_id) errs.project_id = "Choose the project."; if (!f.category_id) errs.category_id = "Choose the cost category."; if (!(Number(f.amount) > 0)) errs.amount = "Enter an amount above zero."; if (f.expense_date > todayISO()) errs.expense_date = "The date cannot be in the future.";
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setSubmitted(true); setErr("");
    if (Object.keys(errs).length) return;
    const body: any = { category_id: Number(f.category_id), expense_date: f.expense_date, amount: Number(f.amount), vendor: f.vendor.trim() || null, reference: f.reference.trim() || null, notes: f.notes.trim() || null };
    try { const r = expense ? await api<any>(`/expenses/${expense.id}`, { method: "PATCH", body }) : await api<any>("/expenses", { method: "POST", body: { ...body, project_id: Number(f.project_id), po_id: f.po_id ? Number(f.po_id) : null } }); onSaved(r.warning); } catch (x) { setErr((x as Error).message); }
  };
  return (
    <Modal title={expense ? "Edit expense" : "Add an expense"} wide onClose={onClose} footer={<><button className="btn secondary" onClick={onClose}>Cancel</button><button type="submit" form="exp-form" className="btn">{expense ? "Save changes" : "Add expense"}</button></>}>
      <form id="exp-form" onSubmit={submit} noValidate><ErrorNote text={err} />
        <div className="form-grid">
          <Field label="Project" required error={submitted ? errs.project_id : undefined}><select value={f.project_id} disabled={!!expense} onChange={(e) => setF({ ...f, project_id: e.target.value })}><option value="">Choose</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}</select></Field>
          {!expense && orders.length > 0 && <Field label="Pay against a purchase order" wide hint="Choose an order if this money pays a supplier. It then moves from “ordered” to “spent” in the budget, and is not counted twice."><select value={f.po_id} onChange={(e) => pickOrder(e.target.value)}><option value="">No, this is a different expense</option>{orders.map((o) => <option key={o.id} value={o.id}>{o.number} · {o.supplier} · PKR {Math.round(o.left).toLocaleString("en-PK")} left</option>)}</select></Field>}
          <Field label="Cost category" required error={submitted ? errs.category_id : undefined}><select value={f.category_id} disabled={!!f.po_id} onChange={(e) => setF({ ...f, category_id: e.target.value })}><option value="">Choose</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Date" required error={submitted ? errs.expense_date : undefined}><input type="date" max={todayISO()} value={f.expense_date} onChange={(e) => setF({ ...f, expense_date: e.target.value })} /></Field>
          <Field label="Amount (PKR)" required error={submitted ? errs.amount : undefined}><input type="number" min={0} step="any" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} inputMode="decimal" /></Field>
          <Field label="Vendor or payee"><input value={f.vendor} onChange={(e) => setF({ ...f, vendor: e.target.value })} /></Field>
          <Field label="Reference" hint="Invoice, voucher or receipt number."><input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
          <Field label="Notes" wide><textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        </div>
      </form>
    </Modal>
  );
}
