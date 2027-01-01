import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, ROLE_INFO, ROLE_LABEL, type UserDetail } from "../api";
import { useAuth } from "../auth";
import Avatar from "../components/Avatar";
import { useUi } from "../components/Feedback";
import Icon from "../components/Icons";
import UserForm from "../components/UserForm";
import { PageHeader, Skeleton } from "../components/ui";
import { fmtDate, fmtDateTime, label } from "../format";

export default function UserProfile() {
  const { id } = useParams();
  const { user: me } = useAuth();
  const { toast, confirm } = useUi();
  const nav = useNavigate();
  const [u, setU] = useState<UserDetail | null>(null);
  const [error, setError] = useState("");
  const [edit, setEdit] = useState(false);
  const load = useCallback(() => api<UserDetail>(`/users/${id}`).then(setU).catch((e) => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load]);

  if (error) return <div className="alert error" role="alert"><Icon name="alert" />{error}</div>;
  if (!u) return <div aria-busy="true"><Skeleton h={120} /><div style={{ height: 18 }} /><Skeleton h={220} /></div>;
  const self = u.id === me?.id;
  const status = u.approval_status !== "approved" ? u.approval_status : u.is_active ? "active" : "inactive";

  const toggle = async () => {
    const going = u.is_active ? "Deactivate" : "Activate";
    if (!(await confirm({ title: `${going} ${u.full_name}?`, message: u.is_active ? "This person will not be able to sign in until you activate the account again." : "This person will be able to sign in again.", confirmLabel: going, danger: u.is_active }))) return;
    try { await api(`/users/${u.id}`, { method: "PATCH", body: { is_active: !u.is_active } }); toast("success", u.is_active ? "Account deactivated." : "Account activated."); load(); } catch (e) { toast("error", (e as Error).message); }
  };
  const remove = async () => {
    if (!(await confirm({ title: `Delete ${u.full_name}?`, message: "The account is removed and the person can no longer sign in. Their past actions stay in the audit log. This cannot be undone.", confirmLabel: "Delete user", danger: true }))) return;
    try { await api(`/users/${u.id}`, { method: "DELETE" }); toast("success", `${u.full_name} was deleted.`); nav("/users"); } catch (e) { toast("error", (e as Error).message); }
  };

  return (
    <>
      <PageHeader title={u.full_name} crumbs={[{ label: "Users", to: "/users" }, { label: u.full_name }]}
        icon={<Avatar name={u.full_name} size={64} />}
        subtitle={<span className="meta-line" style={{ marginTop: 6 }}><span><Icon name="user" size={15} />@{u.username}</span><span><Icon name="mail" size={15} />{u.email ?? "no email"}</span><span><Icon name="phone" size={15} />{u.mobile ?? "no mobile"}</span></span>}
        actions={<>
          <button className="btn" onClick={() => setEdit(true)}><Icon name="edit" size={16} />Edit user</button>
          {!self && u.approval_status === "approved" && <button className="btn secondary" onClick={toggle}>{u.is_active ? "Deactivate" : "Activate"}</button>}
          {!self && <button className="btn danger" onClick={remove}><Icon name="trash" size={16} />Delete</button>}
        </>} />
      <div className="split">
        <div className="stack">
          <section className="card" aria-labelledby="det">
            <h2 id="det">Profile details</h2>
            <dl className="info-grid">
              <div><dt>Full name</dt><dd>{u.full_name}</dd></div>
              <div><dt>Username</dt><dd>{u.username}</dd></div>
              <div><dt>Email address</dt><dd>{u.email ?? "–"}</dd></div>
              <div><dt>Mobile number</dt><dd>{u.mobile ?? "–"}</dd></div>
              <div><dt>Role</dt><dd>{ROLE_LABEL[u.role]}</dd></div>
              <div><dt>Account status</dt><dd><span className={`badge st-${status}`}><span className="dot" aria-hidden="true" />{status === "active" ? "Active" : status === "inactive" ? "Deactivated" : label(status)}</span></dd></div>
              <div><dt>Member since</dt><dd>{fmtDate(u.created_at)}</dd></div>
              <div><dt>Last sign-in</dt><dd>{u.last_login_at ? fmtDateTime(u.last_login_at) : "Has not signed in yet"}</dd></div>
              {u.approval_note && <div style={{ gridColumn: "1 / -1" }}><dt>Note from the administrator</dt><dd>{u.approval_note}</dd></div>}
            </dl>
          </section>
          <section className="card" aria-labelledby="stats">
            <h2 id="stats">Work summary</h2>
            <div className="stat-row">
              <div className="stat"><strong>{u.stats.projects_managed}</strong><span>Projects managed</span></div>
              <div className="stat"><strong>{u.stats.tasks_assigned}</strong><span>Tasks assigned</span></div>
              <div className="stat"><strong>{u.stats.tasks_completed}</strong><span>Tasks completed</span></div>
              <div className="stat"><strong>{u.stats.logins}</strong><span>Sign-ins</span></div>
            </div>
          </section>
          <section className="card" aria-labelledby="rec">
            <h2 id="rec">Recent activity</h2>
            <ul className="list activity">
              {u.recent_activity.map((a) => <li key={a.id}><span>{label(a.action)} {label(a.entity).toLowerCase()}<span className="sub">{fmtDateTime(a.created_at)}</span></span></li>)}
              {u.recent_activity.length === 0 && <li className="muted">No activity yet.</li>}
            </ul>
          </section>
        </div>
        <aside className="stack">
          <section className="card widget"><h2>About this role</h2>
            <div className="chip-roles" style={{ marginBottom: 10 }}><span className="rolechip own">{ROLE_LABEL[u.role]}</span></div>
            <p className="sub-note" style={{ margin: 0 }}>{ROLE_INFO[u.role]}</p>
          </section>
          <section className="card widget tipbox"><h2>What the buttons do</h2>
            <ul><li><strong>Edit</strong> changes name, contact, role and password.</li><li><strong>Deactivate</strong> blocks sign-in but keeps the history.</li><li><strong>Delete</strong> removes the account. It is refused while the person manages a project or has tasks.</li></ul></section>
        </aside>
      </div>
      {edit && <UserForm user={u} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); load(); }} />}
    </>
  );
}
