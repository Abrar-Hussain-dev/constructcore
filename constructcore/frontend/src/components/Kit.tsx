import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api, apiBlob, type Project } from "../api";
import { label } from "../format";
import Icon from "./Icons";
import { Skeleton } from "./ui";

// ---- KPI card (optionally a link)
export function Kpi({ icon, tone = "teal", label: text, value, sub, to }: { icon: string; tone?: string; label: string; value: ReactNode; sub?: ReactNode; to?: string }) {
  const body = (<><div className="ico"><Icon name={icon} size={22} /></div><div><span className="l">{text}</span><strong>{value}</strong>{sub ? <> <small>{sub}</small></> : null}</div></>);
  return to ? <Link to={to} className={`card kpi ${tone} kpi-link`}>{body}</Link> : <div className={`card kpi ${tone}`}>{body}</div>;
}

// ---- coloured status pill: any status word is shown with a readable label
const PILL: Record<string, string> = {
  submitted: "info", verified: "ok", returned: "warn", draft: "muted", ordered: "info", part_delivered: "warn", closed: "ok", cancelled: "muted",
  approved: "ok", rejected: "bad", ok: "ok", flagged: "warn", green: "ok", amber: "warn", red: "bad", none: "muted", good: "ok", damaged: "bad", late: "bad", paid: "ok", overdue: "bad", partial: "warn", upcoming: "info",
};
export function Pill({ kind, text }: { kind: string; text?: string }) {
  return <span className={`pill ${PILL[kind] ?? "muted"}`}><span className="dot" aria-hidden="true" />{text ?? label(kind)}</span>;
}
export const HEALTH: Record<string, string> = { green: "On track", amber: "Needs attention", red: "At risk", none: "No data yet" };

// ---- project picker used by Budget, Expenses, Cost performance, Inventory ...
export function useProjects() {
  const [projects, setProjects] = useState<Project[] | null>(null);
  useEffect(() => { api<Project[]>("/projects").then(setProjects).catch(() => setProjects([])); }, []);
  return projects;
}
export function ProjectSelect({ projects, value, onChange, all, labelText = "Project" }: { projects: Project[] | null; value: string; onChange: (v: string) => void; all?: string; labelText?: string }) {
  return (
    <label className="inline-field"><span>{labelText}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} disabled={!projects}>
        {all !== undefined && <option value="">{all}</option>}
        {(projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
      </select>
    </label>
  );
}

// ---- image that needs the login token (site photos)
export function ProtectedImage({ path, alt, height = 120 }: { path: string; alt: string; height?: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true; let made = "";
    apiBlob(path).then((u) => { made = u; if (live) setUrl(u); }).catch(() => undefined);
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [path]);
  return url ? <img src={url} alt={alt} style={{ width: "100%", height, objectFit: "cover", display: "block" }} /> : <Skeleton h={height} />;
}

export function Loading({ rows = 3 }: { rows?: number }) {
  return <div aria-busy="true">{Array.from({ length: rows }).map((_, i) => <div key={i} style={{ padding: "12px 0" }}><Skeleton h={18} /></div>)}</div>;
}

export function ErrorNote({ text }: { text: string }) {
  return text ? <div className="alert error" role="alert"><Icon name="alert" />{text}</div> : null;
}

export function ConfirmNote({ children }: { children: ReactNode }) {
  return <div className="alert info"><Icon name="info" /><div>{children}</div></div>;
}

// ---- "which project am I looking at" bar for dashboards: one project, or every project added together
export function ScopeBar({ projects, value, onChange, scope }: { projects: Project[] | null; value: string; onChange: (v: string) => void; scope?: "all" | "project" }) {
  const many = (projects ?? []).length > 1;
  if (!many && !value) return null;
  return (
    <div className="scope-bar" role="group" aria-label="Choose what the numbers cover">
      <ProjectSelect projects={projects} value={value} onChange={onChange} all="All projects together" labelText="Showing" />
      <span className="scope-note">{scope === "project" || value ? "Every number on this page is for this project only." : "These numbers add up all your projects. Choose one project to see it alone."}</span>
    </div>
  );
}
