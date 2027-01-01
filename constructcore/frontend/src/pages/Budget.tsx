import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import Icon from "../components/Icons";
import { useUi } from "../components/Feedback";
import { ErrorNote, Loading, Pill, ProjectSelect, useProjects } from "../components/Kit";
import { Progress, PageHeader } from "../components/ui";
import { fmtMoney, fmtNum } from "../format";
import { useLoad } from "../hooks";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Budget() {
  const { user } = useAuth();
  const { toast, confirm } = useUi();
  const projects = useProjects();
  const [params, setParams] = useSearchParams();
  const project = params.get("project") ?? (projects && projects.length ? String(projects[0].id) : "");
  const { data: b, error, reload } = useLoad<any>(project ? `/projects/${project}/budget` : null);
  const { data: cats } = useLoad<any[]>("/cost-categories");
  const [amounts, setAmounts] = useState<Record<number, string>>({});
  const canEdit = user?.role === "finance";
  useEffect(() => { if (b) setAmounts(Object.fromEntries(b.lines.map((l: any) => [l.category_id, String(l.amount)]))); }, [b]);
  const total = (cats ?? []).reduce((s, c) => s + (Number(amounts[c.id]) || 0), 0);
  const locked = !!b?.locked;
  const dirty = b && (cats ?? []).some((c) => (Number(amounts[c.id]) || 0) !== (b.lines.find((l: any) => l.category_id === c.id)?.amount ?? 0));

  const save = async () => {
    try { await api(`/projects/${project}/budget`, { method: "PUT", body: { lines: (cats ?? []).map((c) => ({ category_id: c.id, amount: Number(amounts[c.id]) || 0 })) } }); toast("success", "Budget saved."); reload(); }
    catch (e) { toast("error", (e as Error).message); }
  };
  const lock = async () => {
    if (!(await confirm({ title: "Lock the budget baseline?", message: `The budget of ${fmtMoney(b.total)} becomes the approved baseline. After this, changes are possible only through variation orders.`, confirmLabel: "Lock baseline" }))) return;
    try { await api(`/projects/${project}/budget/lock`, { method: "POST" }); toast("success", "Budget baseline locked."); reload(); } catch (e) { toast("error", (e as Error).message); }
  };

  return (
    <>
      <PageHeader title="Budget baseline" subtitle="The planned cost of a project by category. Once locked, it changes only through approved variation orders." actions={canEdit && b ? <>
        {!locked && <button className="btn secondary" onClick={save} disabled={!dirty}>Save budget</button>}
        {!locked && <button className="btn" onClick={lock} disabled={!!dirty || b.total <= 0}><Icon name="check" size={16} />Lock baseline</button>}</> : undefined} />
      <ErrorNote text={error} />
      <div className="toolbar"><ProjectSelect projects={projects} value={project} onChange={(v) => setParams({ project: v })} /></div>
      {!project ? <p className="muted">No project to show.</p> : !b || !cats ? <Loading rows={4} /> : (
        <div className="split">
          <section className="card">
            <div style={{ marginBottom: 12 }}>{locked ? <Pill kind="ok" text="Baseline locked" /> : <Pill kind="warn" text="Not locked yet" />}</div>
            <div className="table-wrap"><table>
              <thead><tr><th>Cost category</th><th className="num" style={{ width: 200 }}>Budget (PKR)</th><th className="num">Ordered, not paid</th><th className="num">Spent</th><th className="num">Available</th><th style={{ width: 140 }}>Used</th></tr></thead>
              <tbody>{cats.map((c) => { const line = b.lines.find((l: any) => l.category_id === c.id); return (
                <tr key={c.id}><td><strong>{c.name}</strong></td>
                  <td className="num">{canEdit && !locked ? <input type="number" min={0} step="any" aria-label={`Budget for ${c.name}`} value={amounts[c.id] ?? ""} onChange={(e) => setAmounts({ ...amounts, [c.id]: e.target.value })} style={{ textAlign: "right", minWidth: 150 }} inputMode="decimal" /> : fmtNum(line?.amount ?? 0)}</td>
                  <td className="num">{fmtNum(line?.ordered ?? 0)}</td><td className="num">{fmtNum(line?.spent ?? 0)}</td><td className={"num" + ((line?.available ?? 0) < 0 ? " late" : "")}><strong>{fmtNum(line?.available ?? 0)}</strong></td><td>{line?.amount ? <Progress value={Math.min(line.committed_pct ?? 0, 100)} name={`${c.name} used or ordered`} /> : <span className="muted">No budget</span>}{(line?.available ?? 0) < 0 && line?.amount > 0 && <span className="sub late">Over by {fmtNum(-(line.available))}</span>}</td></tr>); })}
                <tr className="rowtotal"><td>Total</td><td className="num">{fmtNum(canEdit && !locked ? total : b.total)}</td><td className="num">{fmtNum(b.ordered_total)}</td><td className="num">{fmtNum(b.spent_total)}</td><td className="num"><strong>{fmtNum(b.available_total ?? 0)}</strong></td><td /></tr></tbody>
            </table></div>
          </section>
          <aside className="stack">
            <section className="card widget"><h2>Approved budget</h2><dl className="kv"><dt>Baseline</dt><dd>{fmtMoney(b.total)}</dd><dt>Approved variation orders</dt><dd>{fmtMoney(b.approved_vo)}</dd><dt>Approved budget (BAC)</dt><dd>{fmtMoney(b.bac)}</dd><dt>Spent so far</dt><dd>{fmtMoney(b.spent_total)}</dd><dt>Ordered, not yet paid</dt><dd>{fmtMoney(b.ordered_total)}</dd><dt>Still available</dt><dd><strong>{fmtMoney(b.available_total ?? 0)}</strong></dd></dl>
              <p className="muted" style={{ margin: "10px 0 0", fontSize: 13 }}>Client contract value: {b.project.contract_budget ? fmtMoney(b.project.contract_budget) : "not set"}. <Link to={`/client-payments?project=${project}`}>See client payments</Link></p></section>
            <section className="card widget tipbox"><h2>How it works</h2><ul><li>Finance enters the budget for each cost category.</li><li><strong>Lock baseline</strong> makes it official and informs the manager.</li><li>Later changes need a variation order approved by the Director.</li><li><strong>Ordered, not paid</strong> is money already promised to suppliers in placed purchase orders. <strong>Available</strong> = budget − spent − ordered.</li></ul></section>
          </aside>
        </div>
      )}
    </>
  );
}
