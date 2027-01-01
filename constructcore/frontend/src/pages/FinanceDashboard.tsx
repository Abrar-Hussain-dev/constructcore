import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth";
import { BarList } from "../components/Charts";
import Icon from "../components/Icons";
import { ErrorNote, HEALTH, Kpi, Loading, Pill, ScopeBar, useProjects } from "../components/Kit";
import { Progress, PageHeader } from "../components/ui";
import { fmtDate, fmtMoney, fmtMoneyShort, fmtNum, greeting } from "../format";
import { useLoad } from "../hooks";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function FinanceDashboard() {
  const { user } = useAuth();
  const projects = useProjects();
  const [params, setParams] = useSearchParams();
  const project = params.get("project") ?? "";
  const { data: d, error } = useLoad<any>(`/dashboard/finance${project ? `?project_id=${project}` : ""}`);
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return (
    <>
      <PageHeader title={`${greeting()}, ${user?.full_name}`} subtitle={today} actions={<><Link to="/cost" className="btn secondary"><Icon name="progress" size={16} />Cost performance</Link><Link to="/expenses?new=1" className="btn"><Icon name="plus" size={16} />Add expense</Link></>} />
      <ErrorNote text={error} />
      <ScopeBar projects={projects} value={project} onChange={(v) => setParams(v ? { project: v } : {})} scope={d?.scope} />
      {!d ? <Loading /> : (
        <>
          <div className="grid kpis">
            <Kpi icon="budget" tone="teal" label="Approved budget" value={fmtMoneyShort(d.bac)} to={project ? `/budget?project=${project}` : "/budget"} />
            <Kpi icon="procurement" tone="purple" label="Ordered, not yet paid" value={fmtMoneyShort(d.ordered)} sub="kept aside in the budget" to="/purchase-orders" />
            <Kpi icon="coins" tone="orange" label="Spent so far" value={fmtMoneyShort(d.spent)} sub={d.utilization == null ? undefined : `${d.utilization}% of budget`} to="/expenses" />
            <Kpi icon="checkcircle" tone={d.available != null && d.available < 0 ? "red" : "green"} label="Still available" value={d.available == null ? "–" : fmtMoneyShort(d.available)} sub="budget − spent − ordered" />
            <Kpi icon="progress" tone={d.avg_cpi != null && d.avg_cpi < 0.95 ? "red" : "green"} label={project ? "Cost performance (CPI)" : "Average CPI"} value={d.avg_cpi ?? "–"} to="/cost" />
            <Kpi icon="clock" tone={d.payments_due.overdue_count ? "red" : "teal"} label="Client payments overdue" value={d.payments_due.overdue_count} sub={d.payments_due.overdue_count ? fmtMoneyShort(d.payments_due.overdue_amount) : "none late"} to={project ? `/client-payments?project=${project}` : "/client-payments"} />
            <Kpi icon="clock" tone="purple" label="Variation orders waiting" value={d.vo.pending} sub={d.vo.pending ? fmtMoneyShort(d.vo.pending_value) : undefined} to="/variation-orders" />
          </div>
          <div className="split">
            <div className="stack">
              <section className="card"><div className="card-head"><h2>Cost and schedule by project</h2><Link to="/cost">Open</Link></div>
                <div className="table-wrap"><table>
                  <thead><tr><th>Project</th><th className="num">Budget</th><th className="num">Spent</th><th className="num">SPI</th><th className="num">CPI</th><th className="num">Forecast (EAC)</th><th>Health</th></tr></thead>
                  <tbody>{d.projects.map((p: any) => (
                    <tr key={p.project_id}><td><Link to={`/cost?project=${p.project_id}`}><strong>{p.name}</strong></Link><span className="sub">{p.code}</span></td><td className="num">{fmtMoneyShort(p.bac)}</td><td className="num">{fmtMoneyShort(p.ac)}</td><td className="num">{p.spi ?? "–"}</td><td className="num">{p.cpi ?? "–"}</td><td className="num">{p.eac == null ? "–" : fmtMoneyShort(p.eac)}</td><td><Pill kind={p.health} text={HEALTH[p.health]} /></td></tr>))}</tbody>
                </table></div></section>
              <section className="card"><h2>Spending by cost category</h2><BarList rows={d.expenses_by_category.map((c: any) => ({ label: c.category, value: c.amount }))} format={fmtMoneyShort} /></section>
            </div>
            <aside className="stack">
              <section className="card widget"><div className="card-head"><h2>Variation orders</h2><Link to="/variation-orders">Open</Link></div>
                <dl className="kv"><dt>Waiting for approval</dt><dd>{d.vo.pending} · {fmtMoney(d.vo.pending_value)}</dd><dt>Approved</dt><dd>{fmtMoney(d.vo.approved_value)}</dd><dt>Drafts</dt><dd>{d.vo.drafts}</dd></dl></section>
              <section className="card widget"><div className="card-head"><h2>Recent expenses</h2><Link to="/expenses">All</Link></div>
                {d.recent_expenses.length === 0 ? <p className="muted" style={{ margin: 0 }}>No expense yet.</p> : <ul className="list">{d.recent_expenses.map((e: any) => <li key={e.id}><div><strong>{e.category}</strong><span className="sub">{fmtDate(e.expense_date)} · {e.vendor ?? "–"}</span></div><strong>{fmtNum(e.amount)}</strong></li>)}</ul>}</section>
              {d.over_budget.length > 0 && <section className="card widget"><h2>Needs attention</h2><ul className="mini-list">{d.over_budget.map((p: any) => <li key={p.project_id}><Link to={`/cost?project=${p.project_id}`} className="row-link"><span className="grow"><span className="name">{p.name}</span><span className="meta">Cost performance {p.cpi ?? "–"}</span></span><Progress value={p.utilization ?? 0} name="Budget used" /></Link></li>)}</ul></section>}
            </aside>
          </div>
        </>
      )}
    </>
  );
}
