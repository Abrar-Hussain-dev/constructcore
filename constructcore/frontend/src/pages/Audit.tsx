import { useEffect, useMemo, useState } from "react";
import { api, type AuditEntry } from "../api";
import Icon from "../components/Icons";
import { EmptyState, PageHeader, Skeleton } from "../components/ui";
import { fmtDateTime, label } from "../format";

export default function Audit() {
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState("");
  const [entity, setEntity] = useState("");
  useEffect(() => { api<AuditEntry[]>("/audit?limit=200").then(setRows).catch((e) => { setError(e.message); setRows([]); }); }, []);
  const entities = useMemo(() => Array.from(new Set((rows ?? []).map((r) => r.entity))), [rows]);
  const shown = (rows ?? []).filter((r) => !entity || r.entity === entity);
  return (
    <>
      <PageHeader title="Audit log" subtitle="A read-only record of every change: who did what, and when. Entries cannot be edited or deleted." />
      {error && <div className="alert error" role="alert"><Icon name="alert" />{error}</div>}
      <div className="card">
        <div className="chips" role="group" aria-label="Filter by record type" style={{ marginBottom: 16 }}>
          <button className="chip" aria-pressed={entity === ""} onClick={() => setEntity("")}>All</button>
          {entities.map((e) => <button key={e} className="chip" aria-pressed={entity === e} onClick={() => setEntity(e)}>{label(e)}</button>)}
        </div>
        {!rows ? <div aria-busy="true">{[0, 1, 2, 3].map((i) => <div key={i} style={{ padding: "10px 0" }}><Skeleton h={16} /></div>)}</div>
          : shown.length === 0 ? <EmptyState title="No entries" text="Changes will be recorded here as people use the system." /> : (
          <div className="table-wrap"><table>
            <thead><tr><th>When</th><th>User</th><th>Action</th><th>Record</th><th>Details</th></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td style={{ whiteSpace: "nowrap" }}>{fmtDateTime(r.created_at)}</td><td>{r.user_name ?? "System"}</td>
                  <td><span className="badge">{label(r.action)}</span></td><td>{label(r.entity)} #{r.entity_id ?? "–"}</td>
                  <td className="mono" style={{ maxWidth: 420, wordBreak: "break-all" }}>{r.new_value ? JSON.stringify(r.new_value) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
