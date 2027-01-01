import { useEffect, useState } from "react";
import { api, ROLE_INFO, ROLE_LABEL, type Role, type User } from "../api";
import Avatar from "../components/Avatar";
import { Modal, useUi } from "../components/Feedback";
import Icon from "../components/Icons";
import { EmptyState, Field, PageHeader, Skeleton } from "../components/ui";
import { fmtDateTime } from "../format";

export default function Approvals() {
  const { toast, confirm } = useUi();
  const [rows, setRows] = useState<User[] | null>(null);
  const [error, setError] = useState("");
  const [rejecting, setRejecting] = useState<User | null>(null);
  const [reason, setReason] = useState("");
  const [roles, setRoles] = useState<Record<number, Role>>({});
  const load = () => api<User[]>("/approvals").then(setRows).catch((e) => { setError(e.message); setRows([]); });
  useEffect(() => { load(); }, []);

  const approve = async (u: User) => {
    const role = roles[u.id] ?? u.role;
    if (!(await confirm({ title: `Approve ${u.full_name} as ${ROLE_LABEL[role]}?`, message: `You confirm that ${u.full_name} works as ${ROLE_LABEL[role]}. ${ROLE_INFO[role]} They can sign in right away.`, confirmLabel: "Approve" }))) return;
    try { await api(`/approvals/${u.id}/approve`, { method: "POST", body: { role } }); toast("success", `${u.full_name} was approved as ${ROLE_LABEL[role]}.`); load(); } catch (e) { toast("error", (e as Error).message); }
  };
  const reject = async () => {
    if (!rejecting) return;
    try { await api(`/approvals/${rejecting.id}/reject`, { method: "POST", body: { reason } }); toast("success", `${rejecting.full_name}'s request was rejected.`); setRejecting(null); setReason(""); load(); } catch (e) { toast("error", (e as Error).message); }
  };

  return (
    <>
      <PageHeader title="Registration approvals" subtitle="Anyone who asks for an account waits here until you check and approve them." />
      {error && <div className="alert error" role="alert"><Icon name="alert" />{error}</div>}
      <div className="split">
        <section className="card" aria-label="Pending requests">
          {!rows ? <div aria-busy="true"><Skeleton h={70} /></div> : rows.length === 0 ? (
            <EmptyState icon="checkcircle" title="Nothing is waiting" text="When someone asks for an account on the sign-in page, you get a notification and the request appears here." />
          ) : rows.map((u) => (
            <div className="pending-card" key={u.id}>
              <Avatar name={u.full_name} size={48} />
              <div className="grow">
                <strong style={{ fontSize: 16 }}>{u.full_name}</strong> <span className="badge st-pending"><span className="dot" aria-hidden="true" />Waiting</span>
                <div className="info">
                  <span><Icon name="mail" size={14} />{u.email}</span><span><Icon name="phone" size={14} />{u.mobile}</span>
                  <span><Icon name="user" size={14} />@{u.username}</span><span><Icon name="clock" size={14} />Requested {u.created_at ? fmtDateTime(u.created_at) : ""}</span>
                </div>
                <div className="info role-pick"><label>Asks for the role <select value={roles[u.id] ?? u.role} onChange={(e) => setRoles({ ...roles, [u.id]: e.target.value as Role })}>{(["project_manager", "site_supervisor", "procurement", "finance", "director"] as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></label></div>
                {["director", "finance"].includes(roles[u.id] ?? u.role) && <div className="alert warn" role="status" style={{ marginTop: 8 }}><Icon name="alert" />This role can see money and every project. Approve only if you know this person.</div>}
              </div>
              <div className="row-actions">
                <button className="btn" onClick={() => approve(u)}><Icon name="check" size={16} />Approve</button>
                <button className="btn secondary" onClick={() => { setRejecting(u); setReason(""); }}>Reject</button>
              </div>
            </div>
          ))}
        </section>
        <aside className="stack">
          <section className="card widget tipbox"><h2>Before you approve</h2>
            <ul><li>Check that the name, email and mobile belong to someone you know.</li><li>Approving means you confirm the person really holds the role shown. You can change the role before you approve.</li><li>Director and Finance see every project and all the money, so be extra careful with those.</li><li>Rejecting keeps the request on record. You can add a reason the person sees when they try to sign in.</li></ul></section>
        </aside>
      </div>
      {rejecting && (
        <Modal title={`Reject ${rejecting.full_name}?`} onClose={() => setRejecting(null)}
          footer={<><button className="btn secondary" onClick={() => setRejecting(null)}>Cancel</button><button className="btn danger" onClick={reject}>Reject request</button></>}>
          <Field label="Reason (optional)" hint="The person will see this when they try to sign in."><textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={255} /></Field>
        </Modal>
      )}
    </>
  );
}
