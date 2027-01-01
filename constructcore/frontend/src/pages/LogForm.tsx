import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, readAsBase64 } from "../api";
import Icon from "../components/Icons";
import { useUi } from "../components/Feedback";
import { ErrorNote, Loading, Pill } from "../components/Kit";
import { Field, PageHeader } from "../components/ui";
import { fmtDate, fmtNum, todayISO } from "../format";
import { useLoad } from "../hooks";

/* eslint-disable @typescript-eslint/no-explicit-any */
type MatRow = { material_id: string; quantity: string };
const MAX_MB = 5, MAX_PHOTOS = 5;

export default function LogForm() {
  const [params] = useSearchParams();
  const { toast } = useUi();
  const { data: tasks } = useLoad<any[]>("/my-tasks");
  const { data: materials } = useLoad<any[]>("/materials");
  const { data: settings } = useLoad<any>("/settings");
  const { data: stock } = useLoad<any[]>("/inventory");
  const [taskId, setTaskId] = useState(params.get("task") ?? "");
  const [date, setDate] = useState(todayISO());
  const [progress, setProgress] = useState("");
  const [description, setDescription] = useState("");
  const [delay, setDelay] = useState("");
  const [lateReason, setLateReason] = useState("");
  const [mats, setMats] = useState<MatRow[]>([]);
  const [photos, setPhotos] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [fileError, setFileError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);

  const task = useMemo(() => (tasks ?? []).find((t) => String(t.id) === taskId), [tasks, taskId]);
  useEffect(() => { if (task && progress === "") setProgress(String(task.percent_complete)); }, [task, progress]);
  useEffect(() => { const urls = photos.map((f) => URL.createObjectURL(f)); setPreviews(urls); return () => urls.forEach((u) => URL.revokeObjectURL(u)); }, [photos]);

  // is the log late? (same rule as the server: an older date, or today after the cut-off)
  const isLate = useMemo(() => {
    if (date < todayISO()) return true;
    if (!settings) return false;
    const now = new Date(Date.now() + 5 * 3600000);
    const [h, m] = settings.log_cutoff.split(":").map(Number);
    return now.getUTCHours() * 60 + now.getUTCMinutes() > h * 60 + m;
  }, [date, settings]);
  const stockOf = (mid: string) => (stock ?? []).find((s) => s.project_id === task?.project_id && String(s.material_id) === mid)?.stock ?? 0;

  const errs: Record<string, string> = {};
  if (!taskId) errs.task = "Choose the task you are reporting on.";
  const p = Number(progress);
  if (progress === "" || Number.isNaN(p) || p < 0 || p > 100) errs.progress = "Enter the progress as a number from 0 to 100.";
  if (description.trim().length < 3) errs.description = "Say briefly what work was done.";
  if (isLate && !lateReason.trim()) errs.late = "This log is late. Please write the reason.";
  mats.forEach((m, i) => { if (!m.material_id || !(Number(m.quantity) > 0)) errs[`m${i}`] = "Choose the material and enter a quantity above zero."; });

  const pick = (list: FileList | null) => {
    if (!list) return; setFileError("");
    const next = [...photos];
    for (const f of Array.from(list)) {
      const ext = f.name.slice(f.name.lastIndexOf(".")).toLowerCase();
      if (![".png", ".jpg", ".jpeg", ".webp"].includes(ext)) { setFileError(`"${f.name}" is not a picture. Use PNG, JPG or WEBP.`); continue; }
      if (f.size > MAX_MB * 1024 * 1024) { setFileError(`"${f.name}" is larger than ${MAX_MB} MB.`); continue; }
      if (next.length >= MAX_PHOTOS) { setFileError(`You can attach up to ${MAX_PHOTOS} photos.`); break; }
      next.push(f);
    }
    setPhotos(next);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setSubmitted(true); setServerError("");
    if (Object.keys(errs).length > 0) { window.setTimeout(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), 0); return; }
    setBusy(true);
    try {
      const body = { task_id: Number(taskId), log_date: date, progress_percent: p, description: description.trim(), delay_reason: delay.trim() || null, late_reason: isLate ? lateReason.trim() : null,
        materials: mats.map((m) => ({ material_id: Number(m.material_id), quantity: Number(m.quantity) })),
        photos: await Promise.all(photos.map(async (f) => ({ filename: f.name, data: await readAsBase64(f) }))) };
      const r = await api<any>("/daily-logs", { method: "POST", body });
      setResult(r);
      toast("success", "Your log was sent to the manager.");
    } catch (err) { setServerError((err as Error).message); }
    setBusy(false);
  };

  if (result) {
    return (
      <>
        <PageHeader title="Log sent" crumbs={[{ label: "My daily logs", to: "/my-logs" }, { label: "Sent" }]} subtitle="Your manager will check and verify it. The progress of the task changes after verification." />
        <div className="split">
          <section className="card">
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}><Pill kind="submitted" /> <Pill kind={result.quality} text={result.quality === "ok" ? "Checks passed" : "Needs a look"} />{result.is_late && <Pill kind="late" text="Late" />}</div>
            <p style={{ marginTop: 0 }}><strong>{result.task_name}</strong> · {fmtDate(result.log_date)} · {result.progress_percent}%</p>
            {result.flags.length > 0 ? (<><p className="muted">The automatic checks found something your manager will look at. You can still fix it while the log is open.</p>
              <ul className="flaglist">{result.flags.map((f: string, i: number) => <li key={i}><Icon name="alert" size={15} />{f}</li>)}</ul></>) : <p>All automatic checks passed.</p>}
            <div className="row-actions" style={{ marginTop: 18 }}><Link to="/my-logs" className="btn">Go to my logs</Link><Link to="/attendance" className="btn secondary">Record attendance</Link><Link to="/logs/new" className="btn secondary">Write another log</Link></div>
          </section>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Write a daily log" crumbs={[{ label: "My tasks", to: "/my-tasks" }, { label: "New log" }]} subtitle="Report the work of one task. Fields marked * are required." />
      <ErrorNote text={serverError} />
      {submitted && Object.keys(errs).length > 0 && <div className="alert error" role="alert"><Icon name="alert" />Please fix {Object.keys(errs).length} item{Object.keys(errs).length > 1 ? "s" : ""} marked in red.</div>}
      {!tasks ? <Loading /> : (
        <form onSubmit={submit} noValidate>
          <div className="split">
            <div className="stack">
              <section className="card">
                <p className="section-title"><span className="n">1</span>Task and progress</p>
                <div className="form-grid">
                  <Field label="Task" required wide error={submitted ? errs.task : undefined}>
                    <select value={taskId} onChange={(e) => { setTaskId(e.target.value); setProgress(""); setMats([]); }}>
                      <option value="">Choose a task</option>{tasks.map((t) => <option key={t.id} value={t.id}>{t.project_name} · {t.wbs_code ? `${t.wbs_code} ` : ""}{t.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Work date" required hint="Today, or up to 7 days back."><input type="date" max={todayISO()} min={new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10)} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
                  <Field label="Progress of the task now (%)" required error={submitted ? errs.progress : undefined} hint={task ? `The last recorded progress is ${task.percent_complete}%.` : undefined}>
                    <input type="number" min={0} max={100} step="any" value={progress} onChange={(e) => setProgress(e.target.value)} inputMode="decimal" />
                  </Field>
                  <Field label="What work was done" required wide error={submitted ? errs.description : undefined}><textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="For example: columns of the first floor shuttered, steel fixing 60% complete" /></Field>
                  <Field label="Delay or issue" wide hint="Optional. Weather, shortage, equipment problem, instruction waiting."><textarea value={delay} onChange={(e) => setDelay(e.target.value)} /></Field>
                  {isLate && <div className="field wide"><div className="alert info" style={{ margin: 0 }}><Icon name="clock" /><div>This log is <strong>late</strong> (cut-off {settings?.log_cutoff}). Please say why.</div></div></div>}
                  {isLate && <Field label="Reason for sending late" required wide error={submitted ? errs.late : undefined}><textarea value={lateReason} onChange={(e) => setLateReason(e.target.value)} /></Field>}
                </div>
              </section>

              <section className="card">
                <p className="section-title"><span className="n">2</span>Material used today</p>
                <div className="lines">
                  {mats.map((m, i) => {
                    const mat = (materials ?? []).find((x) => String(x.id) === m.material_id);
                    const over = mat && Number(m.quantity) > stockOf(m.material_id);
                    return (
                      <div key={i}>
                        <div className="line-row two">
                          <Field label="Material" error={submitted ? errs[`m${i}`] : undefined}><select value={m.material_id} onChange={(e) => setMats(mats.map((x, j) => j === i ? { ...x, material_id: e.target.value } : x))}><option value="">Choose</option>{(materials ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
                          <Field label={`Quantity${mat ? ` (${mat.unit})` : ""}`}><input type="number" min={0} step="any" value={m.quantity} onChange={(e) => setMats(mats.map((x, j) => j === i ? { ...x, quantity: e.target.value } : x))} inputMode="decimal" /></Field>
                          <button type="button" className="link bad" onClick={() => setMats(mats.filter((_, j) => j !== i))} aria-label="Remove this material">Remove</button>
                        </div>
                        {mat && <small className={over ? "err" : "hint"}>{over && <Icon name="alert" size={14} />} In stock on this project: {fmtNum(stockOf(m.material_id))} {mat.unit}{over ? ". This is more than the stock, so the log will be flagged." : ""}</small>}
                      </div>
                    );
                  })}
                  <div><button type="button" className="btn secondary" onClick={() => setMats([...mats, { material_id: "", quantity: "" }])} disabled={!task}><Icon name="plus" size={16} />Add a material</button>{!task && <small className="hint" style={{ marginLeft: 10 }}>Choose the task first.</small>}</div>
                </div>
              </section>

              <section className="card">
                <p className="section-title"><span className="n">3</span>Photos</p>
                <label className="drop" htmlFor="log-photos"><input id="log-photos" type="file" multiple accept=".png,.jpg,.jpeg,.webp" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
                  <Icon name="upload" size={26} /><strong>Add site photos</strong><span>Up to {MAX_PHOTOS} pictures, {MAX_MB} MB each</span></label>
                {fileError && <small className="err" style={{ marginTop: 8 }}><Icon name="alert" size={14} /> {fileError}</small>}
                {photos.length > 0 && <div className="files-grid" style={{ marginTop: 12 }}>{photos.map((f, i) => (
                  <div className="file-tile" key={i}><div className="thumb"><img src={previews[i]} alt={`Preview of ${f.name}`} /></div><div className="cap"><strong title={f.name}>{f.name}</strong><div className="row-actions"><button type="button" className="link bad" onClick={() => setPhotos(photos.filter((_, j) => j !== i))}>Remove</button></div></div></div>))}</div>}
              </section>
            </div>
            <aside className="stack">
              <section className="card widget tipbox"><h2>What the system checks</h2>
                <ul><li>The time is taken from the server, you cannot change it.</li><li>After the cut-off ({settings?.log_cutoff ?? "…"}) the log is marked late.</li><li>Progress without workers recorded for the day is flagged.</li><li>Material above the stock is flagged.</li><li>Progress that goes down, or jumps by more than 40 points, is flagged.</li><li>A log without a photo is flagged.</li></ul></section>
              <section className="card widget"><h2>After you send</h2><p className="sub-note" style={{ margin: 0 }}>You can edit the log for a limited time. The manager verifies it, and only then the task progress and the stock change.</p></section>
            </aside>
          </div>
          <div className="sticky-actions"><Link to="/my-tasks" className="btn secondary">Cancel</Link><button className="btn" disabled={busy}>{busy ? "Sending…" : "Send log"}</button></div>
        </form>
      )}
    </>
  );
}
