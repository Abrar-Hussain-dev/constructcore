import { useState } from "react";
import { api } from "../api";
import Icon from "../components/Icons";
import { Modal, useUi } from "../components/Feedback";
import { ErrorNote, Loading, Pill } from "../components/Kit";
import { EmptyState, Field, PageHeader } from "../components/ui";
import { fmtDate, fmtNum } from "../format";
import { useLoad } from "../hooks";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Receipts() {
  const { toast } = useUi();
  const { data: rows, error, reload } = useLoad<any[]>("/receipts");
  const [problem, setProblem] = useState<any>(null);
  const [note, setNote] = useState("");
  const waiting = (rows ?? []).filter((r) => !r.confirmed);
  const done = (rows ?? []).filter((r) => r.confirmed);

  const confirm = async (id: number, ok: boolean, n?: string) => {
    try { await api(`/deliveries/${id}/confirm`, { method: "POST", body: { ok, note: n || null } }); toast("success", ok ? "Receipt confirmed." : "The problem was reported to Procurement."); setProblem(null); setNote(""); reload(); }
    catch (e) { toast("error", (e as Error).message); }
  };
  const Card = ({ r }: { r: any }) => (
    <div className="card" style={{ padding: 18 }}>
      <div className="card-head" style={{ marginBottom: 8 }}><div><strong style={{ fontSize: 16 }}>{r.po_number}</strong> <span className="muted">· {r.supplier}</span><div className="muted" style={{ fontSize: 13 }}>{r.project_name} · delivered {fmtDate(r.delivery_date)}{r.challan_no ? ` · challan ${r.challan_no}` : ""}</div></div>
        {r.confirmed ? <Pill kind={r.confirm_ok ? "ok" : "bad"} text={r.confirm_ok ? "Confirmed" : "Problem reported"} /> : <Pill kind="warn" text="Please confirm" />}</div>
      <div className="table-wrap"><table className="compact"><thead><tr><th>Material</th><th className="num">Quantity</th><th>Condition</th></tr></thead>
        <tbody>{r.items.map((i: any, k: number) => <tr key={k}><td>{i.material}</td><td className="num">{fmtNum(i.quantity, 2)} {i.unit}</td><td><Pill kind={i.condition} /></td></tr>)}</tbody></table></div>
      {r.confirmed ? <p className="sub-note" style={{ margin: "10px 0 0" }}>By {r.confirmed_by}{r.confirm_note ? `: ${r.confirm_note}` : ""}</p> : (
        <div className="row-actions" style={{ marginTop: 12 }}><button className="btn" onClick={() => confirm(r.id, true)}><Icon name="check" size={16} />Everything was received</button><button className="btn secondary" onClick={() => { setProblem(r); setNote(""); }}>Report a problem</button></div>
      )}
    </div>
  );
  return (
    <>
      <PageHeader title="Material receipts" subtitle="Procurement records a delivery. You confirm that the material really arrived on site." />
      <ErrorNote text={error} />
      {!rows ? <Loading /> : (
        <div className="split">
          <div className="stack">
            <h2 style={{ margin: 0 }}>Waiting for your confirmation ({waiting.length})</h2>
            {waiting.length === 0 ? <section className="card"><EmptyState icon="procurement" title="No delivery is waiting" text="When Procurement records a delivery for your project, it appears here." /></section> : waiting.map((r) => <Card key={r.id} r={r} />)}
            {done.length > 0 && <><h2 style={{ margin: "8px 0 0" }}>Already confirmed</h2>{done.map((r) => <Card key={r.id} r={r} />)}</>}
          </div>
          <aside className="stack"><section className="card widget tipbox"><h2>Before you confirm</h2><ul><li>Count the material and check its condition.</li><li>If something is missing or damaged, report it. Procurement is notified.</li></ul></section></aside>
        </div>
      )}
      {problem && (
        <Modal title="Report a problem" onClose={() => setProblem(null)} footer={<><button className="btn secondary" onClick={() => setProblem(null)}>Cancel</button><button className="btn danger" disabled={note.trim().length < 3} onClick={() => confirm(problem.id, false, note)}>Report problem</button></>}>
          <Field label="What is wrong?" required hint={`${problem.po_number}: for example less quantity, damaged bags, wrong material.`}><textarea value={note} onChange={(e) => setNote(e.target.value)} data-autofocus /></Field>
        </Modal>
      )}
    </>
  );
}
