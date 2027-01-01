import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ROLE_LABEL, type AdminSummary } from "../api";
import { useAuth } from "../auth";
import Avatar from "../components/Avatar";
import { Donut } from "../components/Charts";
import Icon from "../components/Icons";
import { PageHeader, Skeleton } from "../components/ui";
import { fmtDateTime, greeting, label } from "../format";

const ROLE_COLORS: Record<string, string> = { admin: "#0f2a33", director: "#7c3aed", project_manager: "#f97316", site_supervisor: "#0e7490", procurement: "#65a30d", finance: "#be123c" };

export default function AdminDashboard() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [d, setD] = useState<AdminSummary | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api<AdminSummary>("/admin/summary").then(setD).catch((e) => setError(e.message)); }, []);
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return (
    <>
      <PageHeader title={`${greeting()}, ${user?.full_name}`} subtitle={`${today} · System administration`}
        actions={<><Link to="/users" className="btn secondary"><Icon name="users" size={16} />Manage users</Link>
          <Link to="/users?new=1" className="btn"><Icon name="plus" size={16} />Add user</Link></>} />
      {error && <div className="alert error" role="alert"><Icon name="alert" />{error}</div>}
      {!d ? (
        <div className="grid kpis" aria-busy="true">{[0, 1, 2, 3].map((i) => <div className="card kpi" key={i}><Skeleton h={42} w={42} /><div style={{ flex: 1 }}><Skeleton h={12} w="60%" /><div style={{ height: 8 }} /><Skeleton h={22} w="40%" /></div></div>)}</div>
      ) : (
        <>
          <div className="grid kpis">
            <Link to="/users" className="card kpi teal kpi-link"><div className="ico"><Icon name="users" size={22} /></div><div><span className="l">Total users</span><strong>{d.totals.users}</strong></div></Link>
            <Link to="/users?status=active" className="card kpi green kpi-link"><div className="ico"><Icon name="checkcircle" size={22} /></div><div><span className="l">Active</span><strong>{d.totals.active}</strong></div></Link>
            <Link to="/users?status=inactive" className="card kpi red kpi-link"><div className="ico"><Icon name="alert" size={22} /></div><div><span className="l">Deactivated</span><strong>{d.totals.deactivated}</strong></div></Link>
            <Link to="/approvals" className="card kpi orange kpi-link"><div className="ico"><Icon name="clock" size={22} /></div><div><span className="l">Waiting for approval</span><strong>{d.totals.pending}</strong></div></Link>
          </div>

          <div className="split">
            <div className="stack">
              <section className="card" aria-labelledby="all-users">
                <div className="card-head"><h2 id="all-users"><Icon name="users" size={18} />Users</h2><Link to="/users">View all</Link></div>
                <p className="sub-note">Select a person to open the complete profile.</p>
                <ul className="mini-list">
                  {d.users.map((u) => (
                    <li key={u.id}>
                      <button className="row-link" onClick={() => nav(`/users/${u.id}`)} aria-label={`Open the profile of ${u.full_name}`}>
                        <Avatar name={u.full_name} />
                        <span className="grow"><span className="name">{u.full_name}</span><span className="meta">{ROLE_LABEL[u.role]} · {u.email ?? "no email"}{u.mobile ? ` · ${u.mobile}` : ""}</span></span>
                        <span className={`badge ${u.is_active ? "st-active" : "st-inactive"}`}><span className="dot" aria-hidden="true" />{u.is_active ? "Active" : "Deactivated"}</span>
                        <Icon name="chevron" size={16} />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="card" aria-labelledby="act">
                <div className="card-head"><h2 id="act"><Icon name="audit" size={18} />Recent activity</h2><Link to="/audit">Full audit log</Link></div>
                <ul className="list activity">
                  {d.recent_activity.map((a) => (
                    <li key={a.id}><span><span className="who">{a.user_name ?? "System"}</span> {a.action} {label(a.entity).toLowerCase()}<span className="sub">{fmtDateTime(a.created_at)}</span></span></li>
                  ))}
                  {d.recent_activity.length === 0 && <li className="muted">No activity yet.</li>}
                </ul>
              </section>
            </div>

            <aside className="stack" aria-label="Summary">
              <section className="card widget">
                <h2>Users by role</h2>
                <Donut slices={Object.entries(d.by_role).map(([r, v]) => ({ label: ROLE_LABEL[r], value: v, color: ROLE_COLORS[r] }))} caption="users" />
              </section>
              <section className="card widget">
                <div className="card-head"><h2>Waiting for approval</h2>{d.pending.length > 0 && <Link to="/approvals">Review</Link>}</div>
                {d.pending.length === 0 ? <p className="muted" style={{ margin: 0 }}>No registration is waiting.</p> : (
                  <ul className="mini-list">{d.pending.map((u) => (
                    <li key={u.id}><Link to="/approvals" className="row-link"><Avatar name={u.full_name} size={34} /><span className="grow"><span className="name">{u.full_name}</span><span className="meta">Wants a {ROLE_LABEL[u.role]} account</span></span></Link></li>
                  ))}</ul>
                )}
              </section>
              <section className="card widget">
                <h2>Recent sign-ins</h2>
                {d.last_logins.length === 0 ? <p className="muted" style={{ margin: 0 }}>No sign-ins recorded yet.</p> : (
                  <ul className="mini-list">{d.last_logins.map((u) => (
                    <li key={u.id}><Link to={`/users/${u.id}`} className="row-link"><Avatar name={u.full_name} size={34} /><span className="grow"><span className="name">{u.full_name}</span><span className="meta">{u.last_login_at ? fmtDateTime(u.last_login_at) : ""}</span></span></Link></li>
                  ))}</ul>
                )}
              </section>
            </aside>
          </div>
        </>
      )}
    </>
  );
}
