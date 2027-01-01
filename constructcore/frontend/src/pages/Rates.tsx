import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import { useAuth } from "../auth";
import { LineChart } from "../components/Charts";
import Icon from "../components/Icons";
import { Modal, useUi } from "../components/Feedback";
import { ErrorNote, Loading, Pill } from "../components/Kit";
import { Field, PageHeader } from "../components/ui";
import { fmtDate, fmtMoney, fmtNum, todayISO } from "../format";
import { useLoad } from "../hooks";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Rates() {
  const { user } = useAuth();
  const { toast } = useUi();
  const { data: rates, error, reload } = useLoad<any[]>("/material-rates/latest");
  const { data: settings } = useLoad<any>("/settings");
  const [selected, setSelected] = useState<number | null>(null);
  const [series, setSeries] = useState<any[]>([]);
  const [adding, setAdding] = useState<any>(null);
  const [result, setResult] = useState<any>(null);
  const canAdd = user?.role === "procurement";
  const current = (rates ?? []).find((r) => r.material_id === selected) ?? (rates ?? [])[0];
  useEffect(() => { if (current) api<any[]>(`/material-rates?material_id=${current.material_id}`).then(setSeries).catch(() => setSeries([])); }, [current?.material_id, rates]); // eslint-disable-line react-hooks/exhaustive-deps
  const beyond = (rates ?? []).filter((r) => r.beyond_tolerance);

  return (
    <>
      <PageHeader title="Material rates" subtitle="Today's market price of the main materials. A big change sends an alert to the managers and finance." actions={canAdd ? <button className="btn" onClick={() => setAdding({})}><Icon name="plus" size={16} />Enter a rate</button> : undefined} />
      <ErrorNote text={error} />
      {result && (
        <div className={"alert " + (result.alert ? "error" : "info")} role="status"><Icon name={result.alert ? "alert" : "checkcircle"} /><div>
          <strong>{result.material}: PKR {fmtNum(result.rate)} saved.</strong> {result.change_pct == null ? "This is the first rate for this material." : `Change since the last rate: ${result.change_pct > 0 ? "+" : ""}${result.change_pct}%.`}
          {result.alert && <> The change is above the {result.tolerance}% tolerance, so an alert was sent. {result.projects.length > 0 ? <>Estimated effect on material not yet ordered: <strong>{fmtMoney(result.estimated_extra_cost)}</strong> ({result.projects.map((p: any) => `${p.project_name}: ${fmtNum(p.unpurchased_qty)} left to order`).join("; ")}).</> : "No project has planned quantities for this material."}</>}
        </div></div>
      )}
      <div className="split">
        <div className="stack">
          <section className="card"><h2>Latest rates</h2>
            {!rates ? <Loading /> : <div className="table-wrap"><table>
              <thead><tr><th>Material</th><th className="num">Rate (PKR)</th><th>Date</th><th className="num">Change</th><th>Source</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{rates.map((r) => (
                <tr key={r.material_id} className="clickable" onClick={() => setSelected(r.material_id)} style={current?.material_id === r.material_id ? { background: "#eef6f7" } : undefined}>
                  <td><strong>{r.material}</strong><span className="sub">per {r.unit}</span></td><td className="num">{r.rate == null ? "–" : fmtNum(r.rate)}</td><td>{r.rate_date ? fmtDate(r.rate_date) : "–"}</td>
                  <td className="num">{r.change_pct == null ? "–" : <Pill kind={r.beyond_tolerance ? "bad" : "ok"} text={`${r.change_pct > 0 ? "+" : ""}${r.change_pct}%`} />}</td><td>{r.source ?? "–"}</td>
                  <td onClick={(e) => e.stopPropagation()}>{canAdd && <button className="link" onClick={() => setAdding(r)}>New rate</button>}</td></tr>))}</tbody>
            </table></div>}
          </section>
          {current && <section className="card"><h2>{current.material}: trend</h2><LineChart points={series.map((s) => ({ x: fmtDate(s.rate_date), y: s.rate }))} format={(n) => fmtNum(n)} color="#f97316" /></section>}
        </div>
        <aside className="stack">
          <section className="card widget"><h2>Tolerance</h2><p className="sub-note" style={{ margin: 0 }}>An alert is sent when a rate changes by more than <strong>{settings?.price_tolerance ?? "…"}%</strong> from the previous one.</p>
            <p style={{ margin: "10px 0 0" }}>{beyond.length === 0 ? "No material is outside the tolerance now." : `${beyond.length} material(s) are outside the tolerance: ${beyond.map((b) => b.material).join(", ")}.`}</p></section>
          <section className="card widget tipbox"><h2>What happens on a big change</h2><ul><li>Managers of the projects and finance get a notification.</li><li>The extra cost is estimated for the quantity not yet ordered.</li><li>Material already ordered keeps its price.</li></ul></section>
        </aside>
      </div>
      {adding && <RateForm start={adding} onClose={() => setAdding(null)} onSaved={(r) => { setAdding(null); setResult(r); setSelected(r.material_id ?? null); toast(r.alert ? "error" : "success", r.alert ? "Rate saved. A price alert was sent." : "Rate saved."); reload(); }} />}
    </>
  );
}

function RateForm({ start, onClose, onSaved }: { start: any; onClose: () => void; onSaved: (r: any) => void }) {
  const { data: materials } = useLoad<any[]>("/materials");
  const [f, setF] = useState({ material_id: start.material_id ? String(start.material_id) : "", rate: "", rate_date: todayISO(), source: "" });
  const [submitted, setSubmitted] = useState(false); const [err, setErr] = useState("");
  const errs: Record<string, string> = {};
  if (!f.material_id) errs.material_id = "Choose the material."; if (!(Number(f.rate) > 0)) errs.rate = "Enter the rate in PKR, above zero."; if (f.source.trim().length < 2) errs.source = "Write where the rate comes from.";
  const mat = (materials ?? []).find((m) => String(m.id) === f.material_id);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setSubmitted(true); setErr("");
    if (Object.keys(errs).length) return;
    try { const r = await api<any>("/material-rates", { method: "POST", body: { material_id: Number(f.material_id), rate: Number(f.rate), rate_date: f.rate_date, source: f.source.trim() } }); onSaved({ ...r, material_id: Number(f.material_id) }); } catch (x) { setErr((x as Error).message); }
  };
  return (
    <Modal title="Enter a market rate" onClose={onClose} footer={<><button className="btn secondary" onClick={onClose}>Cancel</button><button type="submit" form="rate-form" className="btn">Save rate</button></>}>
      <form id="rate-form" onSubmit={submit} noValidate><ErrorNote text={err} />
        <div className="form-grid" style={{ gridTemplateColumns: "1fr" }}>
          <Field label="Material" required error={submitted ? errs.material_id : undefined}><select value={f.material_id} onChange={(e) => setF({ ...f, material_id: e.target.value })}><option value="">Choose</option>{(materials ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
          <Field label={`Rate (PKR${mat ? ` per ${mat.unit}` : ""})`} required error={submitted ? errs.rate : undefined}><input type="number" min={0} step="any" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} inputMode="decimal" /></Field>
          <Field label="Rate date" required><input type="date" max={todayISO()} value={f.rate_date} onChange={(e) => setF({ ...f, rate_date: e.target.value })} /></Field>
          <Field label="Source" required error={submitted ? errs.source : undefined} hint="For example: dealer quotation, market visit, supplier call."><input value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} /></Field>
        </div>
      </form>
    </Modal>
  );
}
