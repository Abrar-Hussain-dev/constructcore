import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { Modal, useUi } from "../components/Feedback";
import Icon from "../components/Icons";
import { ErrorNote, Kpi, Loading, Pill, ProjectSelect, useProjects } from "../components/Kit";
import { EmptyState, Field, PageHeader, Progress } from "../components/ui";
import { fmtDate, fmtMoney, fmtMoneyShort, fmtNum, todayISO } from "../format";
import { useLoad } from "../hooks";

/* eslint-disable @typescript-eslint/no-explicit-any */
const STATUS: Record<string, string> = { paid: "Paid", overdue: "Overdue", partial: "Part paid", upcoming: "Not yet due" };
const METHOD: Record<string, string> = { cash: "Cash", bank: "Bank transfer", cheque: "Cheque", online: "Online" };

export default function ClientPayments() {
  const { user } = useAuth();
  const { toast, confirm } = useUi();
  const projects = useProjects();
  const [params, setParams] = useSearchParams();
  const project = params.get("project") ?? (projects && projects.length ? String(projects[0].id) : "");
  const { data: d, error, reload, setData } = useLoad<any>(project ? `/projects/${project}/client-payments` : null);
  const canEdit = user?.role === "finance";
  const [dlg, setDlg] = useState<null | { kind: "contract" } | { kind: "milestone"; item?: any } | { kind: "payment"; milestoneId?: number }>(null);
  const done = (msg: string) => (r: any) => { setData(r); setDlg(null); toast("success", msg); };
  const fail = (e: unknown) => toast("error", (e as Error).message);

  const removeMilestone = async (m: any) => {
    if (!(await confirm({ title: `Remove “${m.title}”?`, message: "This instalment is taken off the schedule.", confirmLabel: "Remove", danger: true }))) return;
    try { setData(await api(`/milestones/${m.id}`, { method: "DELETE" })); toast("success", "Instalment removed."); } catch (e) { fail(e); }
  };
  const removePayment = async (p: any) => {
    if (!(await confirm({ title: "Remove this payment?", message: `The ${fmtMoney(p.amount)} received on ${fmtDate(p.received_date)} is taken off. It stays in the audit log.`, confirmLabel: "Remove", danger: true }))) return;
    try { setData(await api(`/client-payments/${p.id}`, { method: "DELETE" })); toast("success", "Payment removed."); } catch (e) { fail(e); }
  };

  const profitTone = d?.profit_forecast == null ? "teal" : d.profit_forecast < 0 ? "red" : "green";
  return (
    <>
      <PageHeader title="Client payments" subtitle="What the client agreed to pay, what has arrived, and what is still to come."
        actions={canEdit && d ? <><button className="btn secondary" onClick={() => setDlg({ kind: "milestone" })}><Icon name="plus" size={16} />Add instalment</button><button className="btn" onClick={() => setDlg({ kind: "payment" })}><Icon name="coins" size={16} />Record payment received</button></> : undefined} />
      <ErrorNote text={error} />
      <div className="toolbar"><ProjectSelect projects={projects} value={project} onChange={(v) => setParams({ project: v })} /></div>
      {!project ? <EmptyState icon="building" title="No project yet" text="Client payments are kept for each project. Create a project first." /> : !d ? <Loading rows={4} /> : (
        <>
          <div className="grid kpis">
            <Kpi icon="file" tone="teal" label="Contract value" value={d.contract_value == null ? "Not set" : fmtMoneyShort(d.contract_value)} sub="what the client pays" />
            <Kpi icon="coins" tone="green" label="Received so far" value={fmtMoneyShort(d.received_total)} sub={d.received_pct == null ? undefined : `${d.received_pct}% of contract`} />
            <Kpi icon="clock" tone="orange" label="Still to receive" value={d.receivable == null ? "–" : fmtMoneyShort(d.receivable)} />
            <Kpi icon="alert" tone={d.overdue_count ? "red" : "green"} label="Overdue instalments" value={d.overdue_count} sub={d.overdue_count ? fmtMoneyShort(d.overdue_amount) : "none late"} />
          </div>
          <div className="split">
            <div className="stack">
              <section className="card">
                <div className="card-head"><h2>Instalments the client agreed to pay</h2>{canEdit && <button className="linkbtn" onClick={() => setDlg({ kind: "contract" })}>{d.contract_value == null ? "Set contract value" : "Change contract value"}</button>}</div>
                {d.milestones.length === 0 ? <EmptyState icon="coins" title="No instalments yet" text={canEdit ? "Add the payment plan, for example Advance 20%, After foundation 30%, On handover 20%." : "Finance adds the payment plan agreed with the client."} action={canEdit ? <button className="btn" onClick={() => setDlg({ kind: "milestone" })}>Add instalment</button> : undefined} /> : (
                  <div className="table-wrap"><table>
                    <thead><tr><th>Instalment</th><th>Due</th><th className="num">Amount</th><th className="num">Received</th><th className="num">Left</th><th>Status</th>{canEdit && <th>Actions</th>}</tr></thead>
                    <tbody>{d.milestones.map((m: any) => (
                      <tr key={m.id}><td><strong>{m.title}</strong></td><td>{m.due_date ? fmtDate(m.due_date) : "–"}{m.days_late > 0 && <span className="sub late">{m.days_late} day(s) late</span>}</td>
                        <td className="num">{fmtNum(m.amount)}</td><td className="num">{fmtNum(m.received)}</td><td className="num">{fmtNum(m.outstanding)}</td><td><Pill kind={m.status} text={STATUS[m.status]} /></td>
                        {canEdit && <td><div className="row-actions">{m.status !== "paid" && <button className="btn small" onClick={() => setDlg({ kind: "payment", milestoneId: m.id })}>Record payment</button>}<button className="btn small secondary" onClick={() => setDlg({ kind: "milestone", item: m })}>Edit</button><button className="btn small secondary" onClick={() => removeMilestone(m)}>Remove</button></div></td>}</tr>))}
                      <tr className="rowtotal"><td colSpan={2}>Total of the plan</td><td className="num">{fmtNum(d.scheduled_total)}</td><td className="num">{fmtNum(d.received_total)}</td><td colSpan={canEdit ? 3 : 2} /></tr></tbody>
                  </table></div>)}
                {d.schedule_gap != null && Math.abs(d.schedule_gap) > 0.5 && <div className="alert warn" role="status" style={{ marginTop: 12 }}><Icon name="alert" />The instalments add up to {fmtMoney(d.scheduled_total)}, which is {fmtMoney(Math.abs(d.schedule_gap))} {d.schedule_gap > 0 ? "less" : "more"} than the contract value.</div>}
              </section>
              <section className="card">
                <div className="card-head"><h2>Payments received</h2></div>
                {d.payments.length === 0 ? <p className="muted" style={{ margin: 0 }}>No payment has arrived yet.</p> : (
                  <div className="table-wrap"><table>
                    <thead><tr><th>Date</th><th>For</th><th className="num">Amount (PKR)</th><th>How</th><th>Reference</th>{canEdit && <th>Actions</th>}</tr></thead>
                    <tbody>{d.payments.map((p: any) => <tr key={p.id}><td>{fmtDate(p.received_date)}</td><td>{p.milestone ?? <span className="muted">General</span>}</td><td className="num">{fmtNum(p.amount)}</td><td>{p.method ? METHOD[p.method] : "–"}</td><td>{p.reference ?? "–"}<span className="sub">{p.created_by}</span></td>{canEdit && <td><button className="btn small secondary" onClick={() => removePayment(p)}>Remove</button></td>}</tr>)}</tbody>
                  </table></div>)}
              </section>
            </div>
            <aside className="stack">
              <section className="card widget"><h2>Money in and money out</h2>
                <dl className="kv"><dt>Received from client</dt><dd>{fmtMoney(d.received_total)}</dd><dt>Spent so far</dt><dd>{fmtMoney(d.spent)}</dd>
                  <dt>Cash in hand (in − out)</dt><dd><strong className={d.cash_position < 0 ? "late" : ""}>{fmtMoney(d.cash_position)}</strong></dd><dt>Ordered, not yet paid</dt><dd>{fmtMoney(d.ordered)}</dd></dl>
                {d.cash_position < 0 && <p className="late" style={{ margin: "10px 0 0", fontSize: 13.5 }}>You have spent more than the client has paid so far. Check that the next instalment arrives in time.</p>}
              </section>
              <section className="card widget"><h2>Expected profit</h2>
                <dl className="kv"><dt>Contract value</dt><dd>{d.contract_value == null ? "–" : fmtMoney(d.contract_value)}</dd><dt>Approved cost budget</dt><dd>{d.bac ? fmtMoney(d.bac) : "–"}</dd><dt>Planned profit</dt><dd>{d.budget_vs_contract == null ? "–" : fmtMoney(d.budget_vs_contract)}</dd>
                  <dt>Forecast cost (EAC)</dt><dd>{d.forecast_cost == null ? "–" : fmtMoney(d.forecast_cost)}</dd><dt>Forecast profit</dt><dd><strong className={profitTone === "red" ? "late" : ""}>{d.profit_forecast == null ? "–" : `${fmtMoney(d.profit_forecast)}${d.profit_forecast_pct == null ? "" : ` (${d.profit_forecast_pct}%)`}`}</strong></dd></dl>
                {d.contract_value != null && d.received_pct != null && <div style={{ marginTop: 12 }}><Progress value={Math.min(d.received_pct, 100)} name="Received of contract" /></div>}
                <p className="muted" style={{ margin: "10px 0 0", fontSize: 13 }}>Forecast profit = contract value − forecast cost. It becomes reliable once some work is verified and some money is spent. See <Link to={`/cost?project=${project}`}>cost performance</Link>.</p>
              </section>
              <section className="card widget tipbox"><h2>How it works</h2><ul><li>The <strong>contract value</strong> is what the client pays. The <strong>budget</strong> is what you plan to spend. The difference is your profit.</li><li>Finance writes the payment plan, then records each payment when it arrives.</li><li>The Project Manager and the Director are told when money arrives.</li></ul></section>
            </aside>
          </div>
        </>
      )}
      {dlg?.kind === "contract" && d && <ContractForm current={d.contract_value} estimated={d.project.estimated_budget} project={project} onClose={() => setDlg(null)} onSaved={done("Contract value saved.")} />}
      {dlg?.kind === "milestone" && d && <MilestoneForm item={dlg.item} project={project} onClose={() => setDlg(null)} onSaved={done(dlg.item ? "Instalment updated." : "Instalment added.")} />}
      {dlg?.kind === "payment" && d && <PaymentForm d={d} milestoneId={dlg.milestoneId} project={project} onClose={() => setDlg(null)} onSaved={(r) => { done("Payment recorded.")(r); reload(); }} />}
    </>
  );
}

function ContractForm({ current, estimated, project, onClose, onSaved }: { current: number | null; estimated: number | null; project: string; onClose: () => void; onSaved: (r: any) => void }) {
  const [v, setV] = useState(current != null ? String(current) : ""); const [err, setErr] = useState("");
  const submit = async (e: FormEvent) => { e.preventDefault(); setErr(""); if (v !== "" && !(Number(v) >= 0)) { setErr("Enter the contract value in PKR."); return; }
    try { onSaved(await api(`/projects/${project}/contract-value`, { method: "PUT", body: { contract_value: v === "" ? null : Number(v) } })); } catch (x) { setErr((x as Error).message); } };
  return (
    <Modal title="Contract value" onClose={onClose} footer={<><button className="btn secondary" onClick={onClose}>Cancel</button><button type="submit" form="cv-form" className="btn">Save</button></>}>
      <form id="cv-form" onSubmit={submit} noValidate><ErrorNote text={err} />
        <Field label="Total the client will pay (PKR)" required hint={estimated ? `The project estimate was PKR ${fmtNum(estimated)}. The contract value is what was agreed with the client.` : "The full amount agreed with the client."}><input type="number" min={0} step="any" value={v} onChange={(e) => setV(e.target.value)} inputMode="decimal" autoFocus /></Field>
      </form>
    </Modal>
  );
}

function MilestoneForm({ item, project, onClose, onSaved }: { item?: any; project: string; onClose: () => void; onSaved: (r: any) => void }) {
  const [f, setF] = useState({ title: item?.title ?? "", due_date: item?.due_date ?? "", amount: item ? String(item.amount) : "" });
  const [submitted, setSubmitted] = useState(false); const [err, setErr] = useState("");
  const errs: Record<string, string> = {};
  if (f.title.trim().length < 2) errs.title = "Give the instalment a short name, for example “Advance”."; if (!(Number(f.amount) > 0)) errs.amount = "Enter an amount above zero.";
  const submit = async (e: FormEvent) => { e.preventDefault(); setSubmitted(true); setErr(""); if (Object.keys(errs).length) return;
    const body = { title: f.title.trim(), due_date: f.due_date || null, amount: Number(f.amount) };
    try { onSaved(item ? await api(`/milestones/${item.id}`, { method: "PATCH", body }) : await api(`/projects/${project}/milestones`, { method: "POST", body })); } catch (x) { setErr((x as Error).message); } };
  return (
    <Modal title={item ? "Edit instalment" : "Add an instalment"} onClose={onClose} footer={<><button className="btn secondary" onClick={onClose}>Cancel</button><button type="submit" form="ms-form" className="btn">{item ? "Save changes" : "Add instalment"}</button></>}>
      <form id="ms-form" onSubmit={submit} noValidate><ErrorNote text={err} />
        <div className="form-grid">
          <Field label="Name" required error={submitted ? errs.title : undefined} wide><input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="For example: After foundation" autoFocus /></Field>
          <Field label="Due date" hint="When the client should pay."><input type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></Field>
          <Field label="Amount (PKR)" required error={submitted ? errs.amount : undefined}><input type="number" min={0} step="any" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} inputMode="decimal" /></Field>
        </div>
      </form>
    </Modal>
  );
}

function PaymentForm({ d, milestoneId, project, onClose, onSaved }: { d: any; milestoneId?: number; project: string; onClose: () => void; onSaved: (r: any) => void }) {
  const open = d.milestones.filter((m: any) => m.status !== "paid");
  const first = milestoneId ? open.find((m: any) => m.id === milestoneId) : undefined;
  const [f, setF] = useState({ milestone_id: first ? String(first.id) : "", received_date: todayISO(), amount: first ? String(Math.round(first.outstanding)) : "", method: "bank", reference: "", notes: "" });
  const [submitted, setSubmitted] = useState(false); const [err, setErr] = useState("");
  const errs: Record<string, string> = {};
  if (!(Number(f.amount) > 0)) errs.amount = "Enter the amount that arrived."; if (f.received_date > todayISO()) errs.received_date = "The date cannot be in the future.";
  const pick = (id: string) => { const m = open.find((x: any) => String(x.id) === id); setF({ ...f, milestone_id: id, amount: m ? String(Math.round(m.outstanding)) : f.amount }); };
  const submit = async (e: FormEvent) => { e.preventDefault(); setSubmitted(true); setErr(""); if (Object.keys(errs).length) return;
    try { onSaved(await api(`/projects/${project}/client-payments`, { method: "POST", body: { milestone_id: f.milestone_id ? Number(f.milestone_id) : null, received_date: f.received_date, amount: Number(f.amount), method: f.method || null, reference: f.reference.trim() || null, notes: f.notes.trim() || null } })); } catch (x) { setErr((x as Error).message); } };
  return (
    <Modal title="Record a payment from the client" wide onClose={onClose} footer={<><button className="btn secondary" onClick={onClose}>Cancel</button><button type="submit" form="pay-form" className="btn">Save payment</button></>}>
      <form id="pay-form" onSubmit={submit} noValidate><ErrorNote text={err} />
        <div className="form-grid">
          <Field label="Which instalment is this for?" wide><select value={f.milestone_id} onChange={(e) => pick(e.target.value)}><option value="">Not for a particular instalment</option>{open.map((m: any) => <option key={m.id} value={m.id}>{m.title} · PKR {fmtNum(m.outstanding)} left</option>)}</select></Field>
          <Field label="Amount received (PKR)" required error={submitted ? errs.amount : undefined}><input type="number" min={0} step="any" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} inputMode="decimal" /></Field>
          <Field label="Date received" required error={submitted ? errs.received_date : undefined}><input type="date" max={todayISO()} value={f.received_date} onChange={(e) => setF({ ...f, received_date: e.target.value })} /></Field>
          <Field label="How was it paid?"><select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{Object.entries(METHOD).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Field>
          <Field label="Reference" hint="Cheque number, bank transfer number or receipt number."><input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
          <Field label="Notes" wide><textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        </div>
      </form>
    </Modal>
  );
}
