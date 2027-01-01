import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ALL_ROLES, api, ROLE_LABEL, type Role, type User } from "../api";
import { useAuth } from "../auth";
import Avatar from "../components/Avatar";
import { Donut } from "../components/Charts";
import { useUi } from "../components/Feedback";
import Icon from "../components/Icons";
import UserForm from "../components/UserForm";
import { EmptyState, PageHeader, Skeleton } from "../components/ui";

const ROLE_COLORS: Record<string, string> = { admin: "#0f2a33", director: "#7c3aed", project_manager: "#f97316", site_supervisor: "#0e7490", procurement: "#65a30d", finance: "#be123c" };

export default function Users() {
  const { user: me } = useAuth();
  const { toast, confirm } = useUi();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [users, setUsers] = useState<User[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [role, setRole] = useState<"" | Role>((params.get("role") as Role) ?? "");
  const [status, setStatus] = useState(params.get("status") ?? "");
  const [form, setForm] = useState<{ user?: User } | null>(params.get("new") ? {} : null);
  const load = () => api<User[]>("/users").then(setUsers).catch((e) => { setError(e.message); setUsers([]); });
  useEffect(() => { load(); }, []);

  const approved = useMemo(() => (users ?? []).filter((u) => u.approval_status === "approved"), [users]);
  const shown = useMemo(() => (users ?? []).filter((u) =>
    (!role || u.role === role) && (!status || (status === "active" ? u.is_active : status === "inactive" ? !u.is_active && u.approval_status === "approved" : u.approval_status === status)) &&
    (!q || [u.full_name, u.username, u.email ?? "", u.mobile ?? ""].some((v) => v.toLowerCase().includes(q.toLowerCase())))), [users, q, role, status]);
  const closeForm = () => { setForm(null); if (params.get("new")) { params.delete("new"); setParams(params, { replace: true }); } };

  const toggle = async (u: User) => {
    const going = u.is_active ? "Deactivate" : "Activate";
    if (!(await confirm({ title: `${going} ${u.full_name}?`, message: u.is_active ? "This person will not be able to sign in until you activate the account again. Their records stay." : "This person will be able to sign in again.", confirmLabel: going, danger: u.is_active }))) return;
    try { await api(`/users/${u.id}`, { method: "PATCH", body: { is_active: !u.is_active } }); toast("success", `${u.full_name} ${u.is_active ? "was deactivated" : "is active again"}.`); load(); }
    catch (err) { toast("error", (err as Error).message); }
  };
  const remove = async (u: User) => {
    if (!(await confirm({ title: `Delete ${u.full_name}?`, message: "The account is removed and the person can no longer sign in. Their past actions stay in the audit log. This cannot be undone.", confirmLabel: "Delete user", danger: true }))) return;
    try { await api(`/users/${u.id}`, { method: "DELETE" }); toast("success", `${u.full_name} was deleted.`); load(); }
    catch (err) { toast("error", (err as Error).message); }
  };

  const counts: Record<string, number> = {};
  approved.forEach((u) => { counts[u.role] = (counts[u.role] ?? 0) + 1; });

  return (
    <>
      <PageHeader title="Users" subtitle="Accounts and the role each person has. Only the administrator creates or changes accounts."
        actions={<button className="btn" onClick={() => setForm({})}><Icon name="plus" size={16} />Add user</button>} />
      {error && <div className="alert error" role="alert"><Icon name="alert" />{error}</div>}
      <div className="split">
        <section className="card" aria-label="User list">
          <div style={{ display: "flex", gap: 12, marginBottom: 14, flexWrap: "wrap", alignItems: "center" }}>
            <div style={{ flex: "1 1 260px" }}><input type="search" aria-label="Search users" placeholder="Search by name, username, email or mobile" value={q} onChange={(e) => setQ(e.target.value)} /></div>
            <select style={{ width: "auto", minWidth: 190 }} aria-label="Filter by role" value={role} onChange={(e) => setRole(e.target.value as "" | Role)}>
              <option value="">All roles</option>{ALL_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select>
          </div>
          <div className="chips" role="group" aria-label="Filter by status" style={{ marginBottom: 14 }}>
            {[["", "All"], ["active", "Active"], ["inactive", "Deactivated"], ["pending", "Waiting for approval"]].map(([v, t]) => <button key={v} className="chip" aria-pressed={status === v} onClick={() => setStatus(v)}>{t}</button>)}
          </div>
          {!users ? <div aria-busy="true">{[0, 1, 2, 3].map((i) => <div key={i} style={{ padding: "12px 0" }}><Skeleton h={18} /></div>)}</div>
            : shown.length === 0 ? <EmptyState icon="users" title="No user matches" text="Try a different word or clear the filters." action={<button className="btn secondary" onClick={() => { setQ(""); setRole(""); setStatus(""); }}>Clear filters</button>} /> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Person</th><th>Contact</th><th>Role</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {shown.map((u) => (
                  <tr key={u.id} className="clickable" onClick={() => nav(`/users/${u.id}`)}>
                    <td><div style={{ display: "flex", alignItems: "center", gap: 12 }}><Avatar name={u.full_name} />
                      <div><Link to={`/users/${u.id}`} onClick={(e) => e.stopPropagation()}><strong>{u.full_name}</strong></Link><span className="sub">@{u.username}</span></div></div></td>
                    <td>{u.email ?? "–"}<span className="sub">{u.mobile ?? "no mobile"}</span></td>
                    <td>{ROLE_LABEL[u.role]}</td>
                    <td><span className={`badge st-${u.approval_status === "approved" ? (u.is_active ? "active" : "inactive") : u.approval_status}`}><span className="dot" aria-hidden="true" />
                      {u.approval_status === "pending" ? "Waiting" : u.approval_status === "rejected" ? "Rejected" : u.is_active ? "Active" : "Deactivated"}</span></td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <div className="row-actions">
                        <button className="link" onClick={() => setForm({ user: u })} aria-label={`Edit ${u.full_name}`}><Icon name="edit" size={14} /> Edit</button>
                        {u.approval_status === "approved" && u.id !== me?.id && <button className={"link" + (u.is_active ? " bad" : "")} onClick={() => toggle(u)}>{u.is_active ? "Deactivate" : "Activate"}</button>}
                        {u.id !== me?.id && <button className="link bad" onClick={() => remove(u)} aria-label={`Delete ${u.full_name}`}><Icon name="trash" size={14} /> Delete</button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
          {users && <p className="muted" style={{ margin: "12px 0 0", fontSize: 13 }}>Showing {shown.length} of {users.length}</p>}
        </section>

        <aside className="stack" aria-label="Summary">
          <section className="card widget"><h2>Users by role</h2>
            <Donut slices={ALL_ROLES.map((r) => ({ label: ROLE_LABEL[r], value: counts[r] ?? 0, color: ROLE_COLORS[r] }))} caption="users" /></section>
          <section className="card widget tipbox"><h2>How accounts work</h2>
            <ul><li>You can add people here, or they can request an account on the sign-in page and you approve it. Nobody can register as Admin.</li>
              <li>A Project Manager may ask for an account; the request appears under <Link to="/approvals">Approvals</Link>.</li>
              <li>Deactivate keeps a person's history; Delete removes the account.</li>
              <li>Select a person to see their full profile.</li></ul></section>
        </aside>
      </div>
      {form && <UserForm user={form.user} onClose={closeForm} onSaved={() => { closeForm(); load(); }} />}
    </>
  );
}
