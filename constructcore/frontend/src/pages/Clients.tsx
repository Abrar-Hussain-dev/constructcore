import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, type Client } from "../api";
import { useAuth } from "../auth";
import Avatar from "../components/Avatar";
import ClientForm from "../components/ClientForm";
import Icon from "../components/Icons";
import { EmptyState, PageHeader, Skeleton } from "../components/ui";

export default function Clients() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [clients, setClients] = useState<Client[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const isPm = user?.role === "project_manager";
  const load = () => api<Client[]>("/clients").then(setClients).catch((e) => { setError(e.message); setClients([]); });
  useEffect(() => { load(); }, []);

  const shown = useMemo(() => (clients ?? []).filter((c) => !q || [c.name, c.company ?? "", c.mobile, c.city].some((v) => v.toLowerCase().includes(q.toLowerCase()))), [clients, q]);
  const cities = new Set((clients ?? []).map((c) => c.city)).size;
  const withProjects = (clients ?? []).filter((c) => c.projects_count > 0).length;
  const addBtn = isPm ? <button className="btn" onClick={() => setAdding(true)}><Icon name="plus" size={16} />Add client</button> : undefined;

  return (
    <>
      <PageHeader title="Clients" subtitle="Owners and customers you build for: contact details, address and their blueprints." actions={addBtn} />
      {error && <div className="alert error" role="alert"><Icon name="alert" />{error}</div>}
      <div className="split">
        <section className="card" aria-label="Client list">
          <div style={{ marginBottom: 14, maxWidth: 400 }}><input type="search" aria-label="Search clients" placeholder="Search by name, company, mobile or city" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          {!clients ? <div aria-busy="true">{[0, 1, 2].map((i) => <div key={i} style={{ padding: "12px 0" }}><Skeleton h={18} /></div>)}</div>
            : shown.length === 0 ? (clients.length === 0
              ? <EmptyState icon="building" title="No clients yet" text={isPm ? "Add the person or company you are building for. You can attach their blueprints too." : "Clients appear here once the Project Manager adds them."} action={addBtn} />
              : <EmptyState icon="search" title="No client matches" text="Try a different word." action={<button className="btn secondary" onClick={() => setQ("")}>Clear search</button>} />) : (
            <div className="table-wrap"><table>
              <thead><tr><th>Client</th><th>Contact</th><th>City</th><th>CNIC</th><th>Projects</th></tr></thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={c.id} className="clickable" onClick={() => nav(`/clients/${c.id}`)}>
                    <td><div style={{ display: "flex", alignItems: "center", gap: 12 }}><Avatar name={c.name} />
                      <div><Link to={`/clients/${c.id}`} onClick={(e) => e.stopPropagation()}><strong>{c.name}</strong></Link>{c.company && <span className="sub">{c.company}</span>}</div></div></td>
                    <td>{c.mobile}<span className="sub">{c.email ?? "no email"}</span></td>
                    <td>{c.city}</td><td className="mono">{c.cnic ?? "–"}</td><td>{c.projects_count}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </section>
        <aside className="stack">
          <section className="card widget"><h2>At a glance</h2>
            <div className="stat-row">
              <div className="stat"><strong>{clients?.length ?? "–"}</strong><span>Clients</span></div>
              <div className="stat"><strong>{withProjects}</strong><span>With projects</span></div>
              <div className="stat"><strong>{cities}</strong><span>Cities</span></div>
            </div></section>
          <section className="card widget tipbox"><h2>Good to know</h2>
            <ul><li>The CNIC is hidden in this list and shown in full on the client page.</li><li>Upload the client's blueprint or site pictures on the client page.</li><li>Choose a client when you create a new project.</li></ul></section>
        </aside>
      </div>
      {adding && <ClientForm onClose={() => setAdding(false)} onSaved={(c) => { setAdding(false); nav(`/clients/${c.id}`); }} />}
    </>
  );
}
