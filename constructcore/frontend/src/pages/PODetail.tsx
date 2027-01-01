import { useState } from "react";
import { useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import Icon from "../components/Icons";
import { Modal, useUi } from "../components/Feedback";
import { ErrorNote, Loading, Pill } from "../components/Kit";
import { Field, PageHeader, Progress } from "../components/ui";
import { fmtDate, fmtMoney, fmtNum, todayISO } from "../format";
import { useLoad } from "../hooks";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function PODetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { toast, confirm } = useUi();
  const { data: po, error, reload } = useLoad<any>(`/purchase-orders/${id}`);
  const [delivering, setDelivering] = useState(false);
  const canEdit = user?.role === "procurement";
  if (error) return <ErrorNote text={error} />;
  if (!po) return <Loading rows={4} />;

  const act = async (path: string, ok: string, ask?: { title: string; message: string; label: string }) => {
    if (ask && !(await confirm({ title: ask.title, message: ask.message, confirmLabel: ask.label, danger: path.endsWith("cancel") }))) return;
    try { const r = await api<any>(`/purchase-orders/${po.id}/${path}`, { method: "POST" }); toast("success", ok); if (r?.warning) toast("error", r.warning); reload(); } catch (e) { toast("error", (e as Error).message); }
  };
  const mobile = (po.supplier_phone ?? "").replace(/[^\d+]/g, "").replace(/^\+?92/, "0").replace(/^0?(3\d{9})$/, "92$1");
  const waNumber = /^923\d{9}$/.test(mobile) ? mobile : null;
  const waText = encodeURIComponent([`Purchase order ${po.number}`, `Project: ${po.project_name}`, "", ...po.lines.map((l: any) => `- ${l.material}: ${fmtNum(l.quantity, 2)} ${l.unit} at PKR ${fmtNum(l.unit_rate)} = PKR ${fmtNum(l.amount)}`), "", `Total: PKR ${fmtNum(po.total_value)}`, po.expected_date ? `Please deliver by ${fmtDate(po.expected_date)}.` : "", "Please confirm this order. Thank you."].join("\n"));
  const steps = [["draft", "Draft"], ["ordered", "Ordered"], ["part_delivered", "Part delivered"], ["closed", "Closed"]];
  const idx = steps.findIndex(([k]) => k === po.status);

  return (
    <>
      <div className="po-print" aria-hidden="true">
        <h1>Purchase order {po.number}</h1>
        <p><strong>Supplier:</strong> {po.supplier_name}{po.supplier_city ? `, ${po.supplier_city}` : ""}{po.supplier_phone ? ` · ${po.supplier_phone}` : ""}<br /><strong>Project:</strong> {po.project_name}<br /><strong>Order date:</strong> {fmtDate(po.order_date)}{po.expected_date ? <> · <strong>Deliver by:</strong> {fmtDate(po.expected_date)}</> : null}</p>
        <table><thead><tr><th>Material</th><th>Quantity</th><th>Rate (PKR)</th><th>Amount (PKR)</th></tr></thead>
          <tbody>{po.lines.map((l: any) => <tr key={l.id}><td>{l.material}</td><td>{fmtNum(l.quantity, 2)} {l.unit}</td><td>{fmtNum(l.unit_rate)}</td><td>{fmtNum(l.amount)}</td></tr>)}<tr><td colSpan={3}><strong>Total</strong></td><td><strong>{fmtNum(po.total_value)}</strong></td></tr></tbody></table>
        {po.notes && <p><strong>Notes:</strong> {po.notes}</p>}
        <div className="sign"><span>Prepared by (Procurement)</span><span>Approved by</span><span>Supplier acknowledgement</span></div>
      </div>
      <div className="po-screen">
      <PageHeader title={po.number} crumbs={[{ label: "Purchase orders", to: "/purchase-orders" }, { label: po.number }]} subtitle={`${po.supplier_name} · ${po.project_name}`}
        actions={<>
          {po.status !== "draft" && po.status !== "cancelled" && <button className="btn secondary" onClick={() => window.print()}><Icon name="file" size={16} />Print order</button>}
          {canEdit && po.status !== "draft" && po.status !== "cancelled" && waNumber && <a className="btn secondary" href={`https://wa.me/${waNumber}?text=${waText}`} target="_blank" rel="noreferrer"><Icon name="phone" size={16} />Send on WhatsApp</a>}
          {canEdit && <>
          {po.status === "draft" && <button className="btn" onClick={() => act("place", "Order placed.")}><Icon name="check" size={16} />Place order</button>}
          {(po.status === "ordered" || po.status === "part_delivered") && <button className="btn" onClick={() => setDelivering(true)}><Icon name="procurement" size={16} />Record delivery</button>}
          {(po.status === "draft" || (po.status === "ordered" && po.deliveries.length === 0)) && <button className="btn secondary" onClick={() => act("cancel", "Order cancelled.", { title: "Cancel this order?", message: "The order is marked as cancelled and no delivery can be recorded.", label: "Cancel order" })}>Cancel order</button>}
        </>}</>} />
      <div className="split">
        <div className="stack">
          <section className="card">
            {po.status === "cancelled" ? <Pill kind="cancelled" text="Cancelled" /> : <div className="stepper" aria-label="Order progress">{steps.map(([k, t], i) => <span key={k} className={"step" + (i === idx ? " on" : i < idx ? " done" : "")}>{t}</span>)}</div>}
            <div className="table-wrap" style={{ marginTop: 16 }}><table>
              <thead><tr><th>Material</th><th className="num">Ordered</th><th className="num">Rate</th><th className="num">Amount</th><th className="num">Received</th><th className="num">Still to come</th></tr></thead>
              <tbody>{po.lines.map((l: any) => <tr key={l.id}><td><strong>{l.material}</strong></td><td className="num">{fmtNum(l.quantity, 2)} {l.unit}</td><td className="num">{fmtNum(l.unit_rate)}</td><td className="num">{fmtMoney(l.amount)}</td><td className="num">{fmtNum(l.received, 2)}</td><td className="num">{fmtNum(l.remaining, 2)}</td></tr>)}
                <tr className="rowtotal"><td colSpan={3}>Total</td><td className="num">{fmtMoney(po.total_value)}</td><td colSpan={2} /></tr></tbody>
            </table></div>
          </section>
          <section className="card"><h2><Icon name="procurement" size={18} />Deliveries ({po.deliveries.length})</h2>
            {po.deliveries.length === 0 ? <p className="muted" style={{ margin: 0 }}>No delivery recorded yet.</p> : po.deliveries.map((d: any) => (
              <div key={d.id} style={{ padding: "12px 0", borderTop: "1px solid #eef1ed" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}><strong>{fmtDate(d.delivery_date)}{d.challan_no ? ` · challan ${d.challan_no}` : ""}</strong>
                  <span>{d.late_days > 0 && <Pill kind="late" text={`${d.late_days} day(s) late`} />} {d.confirmed_by ? <Pill kind={d.confirm_ok ? "ok" : "bad"} text={d.confirm_ok ? `Confirmed by ${d.confirmed_by}` : "Problem reported"} /> : <Pill kind="warn" text="Waiting for site" />}</span></div>
                <ul className="list" style={{ marginTop: 6 }}>{d.lines.map((x: any, k: number) => { const l = po.lines.find((y: any) => y.id === x.po_line_id); return <li key={k}><span>{l?.material}</span><span>{fmtNum(x.quantity, 2)} {l?.unit} <Pill kind={x.condition} /></span></li>; })}</ul>
                {d.confirm_note && <p className="sub-note" style={{ margin: "4px 0 0" }}>Site note: {d.confirm_note}</p>}
                {d.notes && <p className="sub-note" style={{ margin: "4px 0 0" }}>{d.notes}</p>}
              </div>))}
          </section>
        </div>
        <aside className="stack">
          <section className="card widget"><h2>Summary</h2><dl className="kv"><dt>Status</dt><dd><Pill kind={po.status} /></dd><dt>Order date</dt><dd>{fmtDate(po.order_date)}</dd><dt>Expected</dt><dd>{po.expected_date ? fmtDate(po.expected_date) : "–"}</dd><dt>Value</dt><dd>{fmtMoney(po.total_value)}</dd><dt>Budget category</dt><dd>{po.category ?? "–"}</dd><dt>Paid to supplier</dt><dd>{fmtMoney(po.paid)}</dd><dt>Still to pay</dt><dd><strong>{fmtMoney(po.unpaid)}</strong></dd></dl>
            {po.status !== "draft" && po.status !== "cancelled" && <p className="muted" style={{ margin: "10px 0 0", fontSize: 13 }}>Until it is paid, this amount is kept aside in the project budget. Finance records the payment as an expense against this order.</p>}
            <div style={{ marginTop: 12 }}><Progress value={po.received_pct} name="Received" /></div>{po.late && <p className="late" style={{ margin: "10px 0 0" }}>This order is late.</p>}</section>
          {po.notes && <section className="card widget"><h2>Notes</h2><p style={{ margin: 0 }}>{po.notes}</p></section>}
        </aside>
      </div>
      </div>
      {delivering && <DeliveryForm po={po} onClose={() => setDelivering(false)} onSaved={() => { setDelivering(false); reload(); }} />}
    </>
  );
}

function DeliveryForm({ po, onClose, onSaved }: { po: any; onClose: () => void; onSaved: () => void }) {
  const { toast } = useUi();
  const open = po.lines.filter((l: any) => l.remaining > 0);
  const [date, setDate] = useState(todayISO()); const [challan, setChallan] = useState(""); const [notes, setNotes] = useState("");
  const [qty, setQty] = useState<Record<number, string>>({}); const [cond, setCond] = useState<Record<number, string>>({});
  const [err, setErr] = useState("");
  const submit = async () => {
    setErr("");
    const lines = open.filter((l: any) => Number(qty[l.id]) > 0).map((l: any) => ({ po_line_id: l.id, quantity: Number(qty[l.id]), condition: cond[l.id] ?? "good" }));
    if (lines.length === 0) { setErr("Enter the quantity received for at least one line."); return; }
    const over = open.find((l: any) => Number(qty[l.id]) > l.remaining + 1e-9);
    if (over) { setErr(`${over.material}: only ${fmtNum(over.remaining, 2)} ${over.unit} is still to come.`); return; }
    try { await api(`/purchase-orders/${po.id}/deliveries`, { method: "POST", body: { delivery_date: date, challan_no: challan.trim() || null, notes: notes.trim() || null, lines } }); toast("success", "Delivery recorded. The stock is updated."); onSaved(); }
    catch (e) { setErr((e as Error).message); }
  };
  return (
    <Modal title={`Record a delivery · ${po.number}`} wide onClose={onClose} footer={<><button className="btn secondary" onClick={onClose}>Cancel</button><button className="btn" onClick={submit}>Save delivery</button></>}>
      <ErrorNote text={err} />
      <div className="form-grid">
        <Field label="Delivery date" required><input type="date" max={todayISO()} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Challan number"><input value={challan} onChange={(e) => setChallan(e.target.value)} /></Field>
        <Field label="Notes" wide><input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
      <p className="section-title" style={{ margin: "18px 0 8px" }}>What arrived</p>
      <div className="lines">{open.map((l: any) => (
        <div className="line-row" key={l.id}>
          <div><strong>{l.material}</strong><div className="hint">Still to come: {fmtNum(l.remaining, 2)} {l.unit}</div></div>
          <Field label={`Received (${l.unit})`}><input type="number" min={0} step="any" value={qty[l.id] ?? ""} onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })} inputMode="decimal" /></Field>
          <Field label="Condition"><select value={cond[l.id] ?? "good"} onChange={(e) => setCond({ ...cond, [l.id]: e.target.value })}><option value="good">Good</option><option value="damaged">Damaged</option></select></Field>
          <button type="button" className="link" onClick={() => setQty({ ...qty, [l.id]: String(l.remaining) })}>All</button>
        </div>))}</div>
      <p className="hint" style={{ marginTop: 12 }}>Only material in good condition is added to the stock.</p>
    </Modal>
  );
}
