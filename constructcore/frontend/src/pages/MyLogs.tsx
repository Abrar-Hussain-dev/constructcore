import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Icon from "../components/Icons";
import LogDetail from "../components/LogDetail";
import { ErrorNote, Loading, Pill } from "../components/Kit";
import { EmptyState, PageHeader } from "../components/ui";
import { fmtDate } from "../format";
import { useLoad } from "../hooks";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function MyLogs() {
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState("");
  const { data: logs, error, reload } = useLoad<any[]>("/daily-logs");
  const open = params.get("open") ? Number(params.get("open")) : null;
  const shown = (logs ?? []).filter((l) => !status || l.status === status);
  const count = (s: string) => (logs ?? []).filter((l) => l.status === s).length;
  const close = () => { params.delete("open"); setParams(params, { replace: true }); };

  return (
    <>
      <PageHeader title="My daily logs" subtitle="Every log you sent and what happened to it." actions={<Link to="/logs/new" className="btn"><Icon name="plus" size={16} />Write a log</Link>} />
      <ErrorNote text={error} />
      <div className="split">
        <section className="card">
          <div className="chips" role="group" aria-label="Filter by status" style={{ marginBottom: 14 }}>
            {[["", `All (${logs?.length ?? 0})`], ["submitted", `Waiting (${count("submitted")})`], ["returned", `Returned (${count("returned")})`], ["verified", `Verified (${count("verified")})`]].map(([v, t]) => <button key={v} className="chip" aria-pressed={status === v} onClick={() => setStatus(v)}>{t}</button>)}
          </div>
          {!logs ? <Loading /> : shown.length === 0 ? <EmptyState icon="file" title="No log here" text="Logs you send will appear in this list." action={<Link to="/logs/new" className="btn"><Icon name="plus" size={16} />Write a log</Link>} /> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Date</th><th>Task</th><th className="num">Progress</th><th>Status</th><th>Checks</th><th><span className="sr-only">Open</span></th></tr></thead>
              <tbody>{shown.map((l) => (
                <tr key={l.id} className="clickable" onClick={() => setParams({ open: String(l.id) })}>
                  <td>{fmtDate(l.log_date)}{l.is_late && <span className="sub"><Pill kind="late" text="Late" /></span>}</td>
                  <td><strong>{l.task_name}</strong><span className="sub">{l.project_name}</span></td>
                  <td className="num">{l.previous_percent}% → {l.progress_percent}%</td>
                  <td><Pill kind={l.status} />{l.status === "returned" && l.review_comment && <span className="sub">{l.review_comment}</span>}</td>
                  <td><Pill kind={l.quality} text={l.quality === "ok" ? "Passed" : `${l.flags.length} to check`} />{l.photo_count > 0 && <span className="sub">{l.photo_count} photo(s)</span>}</td>
                  <td><button className="link">{l.editable ? "Open or edit" : "Open"}</button></td>
                </tr>))}</tbody>
            </table></div>
          )}
        </section>
        <aside className="stack">
          <section className="card widget"><h2>Status guide</h2><ul className="list"><li><Pill kind="submitted" /><span className="sub" style={{ margin: 0 }}>Waiting for the manager</span></li><li><Pill kind="returned" /><span className="sub" style={{ margin: 0 }}>Please correct and send again</span></li><li><Pill kind="verified" /><span className="sub" style={{ margin: 0 }}>Accepted and locked</span></li></ul></section>
        </aside>
      </div>
      {open && <LogDetail id={open} onClose={close} onChanged={reload} />}
    </>
  );
}
