import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, apiBlob, readAsBase64, type Client, type ClientFile, type Project } from "../api";
import { useAuth } from "../auth";
import Avatar from "../components/Avatar";
import ClientForm from "../components/ClientForm";
import { useUi } from "../components/Feedback";
import Icon from "../components/Icons";
import { EmptyState, PageHeader, Skeleton, StatusBadge } from "../components/ui";
import { fmtDate } from "../format";

function Thumb({ clientId, file }: { clientId: number; file: ClientFile }) {
  const [url, setUrl] = useState<string | null>(null);
  const isImage = file.content_type.startsWith("image/");
  useEffect(() => {
    if (!isImage) return;
    let live = true; let made = "";
    apiBlob(`/clients/${clientId}/files/${file.id}`).then((u) => { made = u; if (live) setUrl(u); }).catch(() => undefined);
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [clientId, file.id, isImage]);
  return <div className="thumb">{isImage ? (url ? <img src={url} alt={`Preview of ${file.original_name}`} /> : <Skeleton h={120} />) : <Icon name="file" size={34} />}</div>;
}

export default function ClientDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { toast, confirm } = useUi();
  const nav = useNavigate();
  const [c, setC] = useState<Client | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [error, setError] = useState("");
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const isPm = user?.role === "project_manager";

  const load = useCallback(async () => {
    try {
      setC(await api<Client>(`/clients/${id}`));
      const all = await api<Project[]>("/projects").catch(() => [] as Project[]);
      setProjects(all.filter((p) => p.client_id === Number(id)));
    } catch (e) { setError((e as Error).message); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const open = async (f: ClientFile) => {
    try { const url = await apiBlob(`/clients/${c!.id}/files/${f.id}`); window.open(url, "_blank", "noopener"); } catch { toast("error", "The file could not be opened."); }
  };
  const upload = async (list: FileList | null) => {
    if (!list || !c) return;
    setBusy(true);
    let failed = "";
    for (const file of Array.from(list)) {
      try { await api(`/clients/${c.id}/files`, { method: "POST", body: { kind: "blueprint", filename: file.name, data: await readAsBase64(file) } }); }
      catch (e) { failed = (e as Error).message; }
    }
    setBusy(false);
    toast(failed ? "error" : "success", failed || "File uploaded.");
    load();
  };
  const removeFile = async (f: ClientFile) => {
    if (!(await confirm({ title: "Delete this file?", message: `"${f.original_name}" will be removed permanently.`, confirmLabel: "Delete file", danger: true }))) return;
    try { await api(`/clients/${c!.id}/files/${f.id}`, { method: "DELETE" }); toast("success", "File deleted."); load(); } catch (e) { toast("error", (e as Error).message); }
  };
  const archive = async () => {
    if (!(await confirm({ title: `Archive ${c!.name}?`, message: "The client is hidden from the lists. Projects already linked to this client keep their record.", confirmLabel: "Archive client", danger: true }))) return;
    try { await api(`/clients/${c!.id}`, { method: "DELETE" }); toast("success", "Client archived."); nav("/clients"); } catch (e) { toast("error", (e as Error).message); }
  };

  if (error) return <div className="alert error" role="alert"><Icon name="alert" />{error}</div>;
  if (!c) return <div aria-busy="true"><Skeleton h={120} /><div style={{ height: 18 }} /><Skeleton h={220} /></div>;

  return (
    <>
      <PageHeader title={c.name} crumbs={[{ label: "Clients", to: "/clients" }, { label: c.name }]} icon={<Avatar name={c.name} size={64} />}
        subtitle={<span className="meta-line" style={{ marginTop: 6 }}><span><Icon name="phone" size={15} />{c.mobile}</span>{c.email && <span><Icon name="mail" size={15} />{c.email}</span>}<span><Icon name="map" size={15} />{c.city}</span></span>}
        actions={isPm ? <><button className="btn" onClick={() => setEdit(true)}><Icon name="edit" size={16} />Edit client</button><button className="btn secondary" onClick={archive}>Archive</button></> : undefined} />
      <div className="split">
        <div className="stack">
          <section className="card" aria-labelledby="cd">
            <h2 id="cd">Client details</h2>
            <dl className="info-grid">
              <div><dt>Full name</dt><dd>{c.name}</dd></div>
              <div><dt>Company</dt><dd>{c.company ?? "–"}</dd></div>
              <div><dt>CNIC number</dt><dd className="mono" style={{ fontSize: 14 }}>{c.cnic ?? "–"}</dd></div>
              <div><dt>Email address</dt><dd>{c.email ?? "–"}</dd></div>
              <div><dt>Mobile number</dt><dd>{c.mobile}</dd></div>
              <div><dt>Alternative mobile</dt><dd>{c.alt_mobile ?? "–"}</dd></div>
              <div style={{ gridColumn: "1 / -1" }}><dt>Complete address</dt><dd>{c.address}, {c.city}</dd></div>
              <div style={{ gridColumn: "1 / -1" }}><dt>Other information</dt><dd>{c.notes ?? "–"}</dd></div>
            </dl>
          </section>
          <section className="card" aria-labelledby="bp">
            <div className="card-head"><h2 id="bp"><Icon name="file" size={18} />Blueprints and pictures ({c.files.length})</h2>
              {isPm && <label className="btn secondary" style={{ cursor: "pointer" }}><Icon name="upload" size={16} />{busy ? "Uploading…" : "Upload"}
                <input type="file" multiple accept=".png,.jpg,.jpeg,.webp,.pdf" style={{ position: "absolute", width: 1, height: 1, opacity: 0 }} disabled={busy} onChange={(e) => { upload(e.target.files); e.target.value = ""; }} /></label>}
            </div>
            {c.files.length === 0 ? <EmptyState icon="upload" title="No blueprint yet" text={isPm ? "Upload the client's blueprint or site pictures (PNG, JPG, WEBP or PDF, up to 5 MB each)." : "No file has been uploaded."} /> : (
              <div className="files-grid">
                {c.files.map((f) => (
                  <div className="file-tile" key={f.id}>
                    <button className="row-link" style={{ padding: 0, margin: 0, display: "block" }} onClick={() => open(f)} aria-label={`Open ${f.original_name}`}><Thumb clientId={c.id} file={f} /></button>
                    <div className="cap"><strong title={f.original_name}>{f.original_name}</strong><span>{(f.size_bytes / 1024).toFixed(0)} KB · {fmtDate(f.created_at)}</span>
                      <div className="row-actions"><button className="link" onClick={() => open(f)}>Open</button>{isPm && <button className="link bad" onClick={() => removeFile(f)}>Delete</button>}</div></div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
        <aside className="stack">
          <section className="card widget"><h2>Projects for this client</h2>
            {projects.length === 0 ? <p className="muted" style={{ margin: 0 }}>No project is linked yet. Choose this client when you create a project.</p> : (
              <ul className="mini-list">{projects.map((p) => (
                <li key={p.id}><Link to={`/projects/${p.id}`} className="row-link"><span className="grow"><span className="name">{p.name}</span><span className="meta">{p.code} · {fmtDate(p.planned_start)} to {fmtDate(p.planned_finish)}</span></span><StatusBadge status={p.status} /></Link></li>
              ))}</ul>
            )}
          </section>
          <section className="card widget"><h2>Record</h2><p className="sub-note" style={{ margin: 0 }}>Added on {fmtDate(c.created_at)}</p></section>
        </aside>
      </div>
      {edit && <ClientForm client={c} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); load(); }} />}
    </>
  );
}
