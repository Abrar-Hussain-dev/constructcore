import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import Icon from "../components/Icons";
import { useUi } from "../components/Feedback";
import { ErrorNote, Loading } from "../components/Kit";
import { Field, PageHeader } from "../components/ui";
import { useLoad } from "../hooks";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Settings() {
  const { toast } = useUi();
  const { data, error, reload } = useLoad<any>("/settings");
  const [f, setF] = useState({ log_cutoff: "20:00", edit_lock_hours: "24", price_tolerance: "5" });
  const [submitted, setSubmitted] = useState(false); const [err, setErr] = useState("");
  useEffect(() => { if (data) setF({ log_cutoff: data.log_cutoff, edit_lock_hours: String(data.edit_lock_hours), price_tolerance: String(data.price_tolerance) }); }, [data]);
  const errs: Record<string, string> = {};
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(f.log_cutoff)) errs.log_cutoff = "Enter a time such as 20:00."; const h = Number(f.edit_lock_hours); if (!Number.isInteger(h) || h < 1 || h > 168) errs.edit_lock_hours = "Enter whole hours from 1 to 168.";
  const t = Number(f.price_tolerance); if (Number.isNaN(t) || t < 0 || t > 100) errs.price_tolerance = "Enter a percentage from 0 to 100.";
  const dirty = data && (f.log_cutoff !== data.log_cutoff || Number(f.edit_lock_hours) !== data.edit_lock_hours || Number(f.price_tolerance) !== data.price_tolerance);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setSubmitted(true); setErr("");
    if (Object.keys(errs).length) return;
    try { await api("/settings", { method: "PUT", body: { log_cutoff: f.log_cutoff, edit_lock_hours: h, price_tolerance: t } }); toast("success", "Settings saved."); reload(); } catch (x) { setErr((x as Error).message); }
  };
  return (
    <>
      <PageHeader title="Company settings" subtitle="Rules that the whole system follows." />
      <ErrorNote text={error} />
      {!data ? <Loading rows={3} /> : (
        <div className="split">
          <form className="card" onSubmit={submit} noValidate><ErrorNote text={err} />
            <div className="form-grid">
              <Field label="Daily-log cut-off time" required error={submitted ? errs.log_cutoff : undefined} hint="A log sent after this time (Pakistan time) is marked late and needs a reason."><input type="time" value={f.log_cutoff} onChange={(e) => setF({ ...f, log_cutoff: e.target.value })} /></Field>
              <Field label="Edit-lock hours" required error={submitted ? errs.edit_lock_hours : undefined} hint="How long a supervisor can change a waiting log or attendance record."><input type="number" min={1} max={168} value={f.edit_lock_hours} onChange={(e) => setF({ ...f, edit_lock_hours: e.target.value })} /></Field>
              <Field label="Price tolerance (%)" required error={submitted ? errs.price_tolerance : undefined} hint="A material rate that changes by more than this sends a price alert."><input type="number" min={0} max={100} step="any" value={f.price_tolerance} onChange={(e) => setF({ ...f, price_tolerance: e.target.value })} /></Field>
              <Field label="Currency" hint="All amounts are in Pakistani rupees."><input value={data.currency} readOnly /></Field>
            </div>
            <div style={{ marginTop: 18 }}><button className="btn" disabled={!dirty}><Icon name="check" size={16} />Save settings</button></div>
          </form>
          <aside className="stack"><section className="card widget tipbox"><h2>Who is affected</h2><ul><li><strong>Cut-off:</strong> all site supervisors.</li><li><strong>Edit lock:</strong> daily logs and attendance.</li><li><strong>Tolerance:</strong> procurement, managers and finance get alerts.</li></ul></section></aside>
        </div>
      )}
    </>
  );
}
