import { useState } from "react";
import { Link } from "react-router-dom";
import { api, apiBlob, readAsBase64 } from "../api";
import { useAuth } from "../auth";
import { fmtDate, fmtDateTime } from "../format";
import { useLoad } from "../hooks";
import { useUi } from "./Feedback";
import { Modal } from "./Feedback";
import Icon from "./Icons";
import { ErrorNote, Loading, Pill, ProtectedImage } from "./Kit";
import { Field } from "./ui";

/* eslint-disable @typescript-eslint/no-explicit-any */
// One daily log in full. The supervisor can correct it while it is open; the manager verifies or returns it.
export default function LogDetail({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) {
  const { user } = useAuth();
  const { toast } = useUi();
  const { data: log, error, reload } = useLoad<any>(`/daily-logs/${id}`);
  const [returning, setReturning] = useState(false);
  const [comment, setComment] = useState("");
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ progress_percent: "", description: "", delay_reason: "", late_reason: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const isPm = user?.role === "project_manager";
  const isSup = user?.role === "site_supervisor";

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setErr("");
    try { await fn(); toast("success", ok); await reload(); onChanged(); setReturning(false); setEditing(false); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const open = async (photoId: number) => {
    try { window.open(await apiBlob(`/daily-logs/${id}/photos/${photoId}`), "_blank", "noopener"); } catch { toast("error", "The photo could not be opened."); }
  };
  const addPhoto = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const f = list[0];
    await run(async () => api(`/daily-logs/${id}/photos`, { method: "POST", body: { filename: f.name, data: await readAsBase64(f) } }), "Photo added.");
  };
  const startEdit = () => { setForm({ progress_percent: String(log.progress_percent), description: log.description, delay_reason: log.delay_reason ?? "", late_reason: log.late_reason ?? "" }); setEditing(true); };

  return (
    <Modal title={log ? `Daily log · ${log.task_name}` : "Daily log"} wide onClose={onClose}
      footer={log && (
        <>
          <button className="btn secondary" onClick={onClose}>Close</button>
          {isPm && log.status === "submitted" && !returning && <><button className="btn secondary" onClick={() => setReturning(true)}>Return with comment</button><button className="btn" disabled={busy} onClick={() => run(() => api(`/daily-logs/${id}/verify`, { method: "POST" }), "Log verified. The task progress is updated.")}><Icon name="check" size={16} />Verify</button></>}
          {isPm && returning && <button className="btn danger" disabled={busy || comment.trim().length < 3} onClick={() => run(() => api(`/daily-logs/${id}/return`, { method: "POST", body: { comment } }), "Log returned to the supervisor.")}>Send back</button>}
          {isSup && log.editable && !editing && <button className="btn" onClick={startEdit}><Icon name="edit" size={16} />{log.status === "returned" ? "Correct and send again" : "Edit"}</button>}
          {isSup && editing && <button className="btn" disabled={busy} onClick={() => run(() => api(`/daily-logs/${id}`, { method: "PATCH", body: { progress_percent: Number(form.progress_percent), description: form.description, delay_reason: form.delay_reason || null, late_reason: form.late_reason || null } }), "Log saved and sent for checking.")}>Save</button>}
        </>
      )}>
      <ErrorNote text={error || err} />
      {!log ? <Loading /> : (
        <div className="stack" style={{ gap: 16 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <Pill kind={log.status} /> <Pill kind={log.quality} text={log.quality === "ok" ? "Checks passed" : "Needs a look"} />
            {log.is_late && <Pill kind="late" text="Late" />}
          </div>
          <dl className="info-grid">
            <div><dt>Project</dt><dd>{log.project_name}</dd></div>
            <div><dt>Task</dt><dd><Link to={`/tasks/${log.task_id}`}>{log.wbs_code ? `${log.wbs_code} ` : ""}{log.task_name}</Link></dd></div>
            <div><dt>Work date</dt><dd>{fmtDate(log.log_date)}</dd></div>
            <div><dt>Sent by</dt><dd>{log.user_name} · {fmtDateTime(log.created_at)}</dd></div>
            <div><dt>Progress</dt><dd>{log.previous_percent}% → <strong>{log.progress_percent}%</strong></dd></div>
            {log.verified_by_name && <div><dt>Verified by</dt><dd>{log.verified_by_name} · {fmtDateTime(log.verified_at)}</dd></div>}
          </dl>
          {editing ? (
            <div className="form-grid">
              <Field label="Progress (%)"><input type="number" min={0} max={100} value={form.progress_percent} onChange={(e) => setForm({ ...form, progress_percent: e.target.value })} /></Field>
              <Field label="Work description" wide><textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
              <Field label="Delay or issue" wide><textarea value={form.delay_reason} onChange={(e) => setForm({ ...form, delay_reason: e.target.value })} /></Field>
              {log.is_late && <Field label="Reason for sending late" wide><textarea value={form.late_reason} onChange={(e) => setForm({ ...form, late_reason: e.target.value })} /></Field>}
            </div>
          ) : (
            <>
              <div><strong>Work done</strong><p style={{ margin: "4px 0 0" }}>{log.description}</p></div>
              {log.delay_reason && <div><strong>Delay or issue</strong><p style={{ margin: "4px 0 0" }}>{log.delay_reason}</p></div>}
              {log.late_reason && <div><strong>Reason it was late</strong><p style={{ margin: "4px 0 0" }}>{log.late_reason}</p></div>}
            </>
          )}
          {log.review_comment && <div className="alert info"><Icon name="info" /><div><strong>Manager's comment:</strong> {log.review_comment}</div></div>}
          {log.flags.length > 0 && (<div><strong>What the automatic checks found</strong>
            <ul className="flaglist" style={{ marginTop: 8 }}>{log.flags.map((f: string, i: number) => <li key={i}><Icon name="alert" size={15} />{f}</li>)}</ul></div>)}
          {log.materials.length > 0 && (<div><strong>Material used</strong>
            <div className="table-wrap"><table className="compact"><thead><tr><th>Material</th><th className="num">Quantity</th></tr></thead>
              <tbody>{log.materials.map((m: any) => <tr key={m.material_id}><td>{m.name}</td><td className="num">{m.quantity} {m.unit}</td></tr>)}</tbody></table></div></div>)}
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><strong>Photos ({log.photos.length})</strong>
              {isSup && log.editable && <label className="btn secondary" style={{ cursor: "pointer", minHeight: 36 }}><Icon name="upload" size={15} />Add photo
                <input type="file" accept=".png,.jpg,.jpeg,.webp" style={{ position: "absolute", width: 1, height: 1, opacity: 0 }} onChange={(e) => { addPhoto(e.target.files); e.target.value = ""; }} /></label>}</div>
            {log.photos.length === 0 ? <p className="muted" style={{ margin: "6px 0 0" }}>No photo is attached.</p> : (
              <div className="files-grid" style={{ marginTop: 10 }}>
                {log.photos.map((p: any) => (
                  <div className="file-tile" key={p.id}><button className="row-link" style={{ padding: 0, margin: 0, display: "block" }} onClick={() => open(p.id)} aria-label={`Open ${p.original_name}`}><ProtectedImage path={`/daily-logs/${id}/photos/${p.id}`} alt={p.original_name} /></button>
                    <div className="cap"><strong title={p.original_name}>{p.original_name}</strong></div></div>
                ))}
              </div>
            )}
          </div>
          {returning && <Field label="What should the supervisor correct?" required hint="The supervisor sees this comment and can send the log again."><textarea value={comment} onChange={(e) => setComment(e.target.value)} data-autofocus /></Field>}
        </div>
      )}
    </Modal>
  );
}
