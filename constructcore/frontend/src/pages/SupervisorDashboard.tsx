import { Link } from "react-router-dom";
import { useAuth } from "../auth";
import Icon from "../components/Icons";
import { ErrorNote, Kpi, Loading, Pill } from "../components/Kit";
import { PageHeader } from "../components/ui";
import { fmtDate, fmtNum, greeting } from "../format";
import { useLoad } from "../hooks";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function SupervisorDashboard() {
  const { user } = useAuth();
  const { data: d, error } = useLoad<any>("/dashboard/supervisor");
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return (
    <>
      <PageHeader title={`${greeting()}, ${user?.full_name}`} subtitle={today} actions={<><Link to="/attendance" className="btn secondary"><Icon name="workforce" size={16} />Attendance</Link><Link to="/logs/new" className="btn"><Icon name="plus" size={16} />Write today's log</Link></>} />
      <ErrorNote text={error} />
      {!d ? <Loading /> : (
        <>
          <div className="grid kpis">
            <Kpi icon="progress" tone="teal" label="Active tasks" value={d.tasks_active} sub={`of ${d.tasks_total}`} to="/my-tasks" />
            <Kpi icon="checkcircle" tone="green" label="Logged today" value={d.logged_today} sub={`of ${d.tasks_active}`} to="/my-logs" />
            <Kpi icon="clock" tone="orange" label="Waiting for the manager" value={d.logs.submitted} to="/my-logs" />
            <Kpi icon="alert" tone="red" label="Returned to correct" value={d.logs.returned} to="/my-logs" />
          </div>
          <div className="split">
            <div className="stack">
              <section className="card" aria-labelledby="miss">
                <div className="card-head"><h2 id="miss"><Icon name="file" size={18} />Tasks without a log today</h2><Link to="/my-tasks">All my tasks</Link></div>
                {d.missing_today.length === 0 ? <p className="muted" style={{ margin: 0 }}>Every active task has a log for today. Well done.</p> : (
                  <ul className="list">{d.missing_today.map((t: any) => <li key={t.id}><span><strong>{t.name}</strong></span><Link className="btn secondary" style={{ minHeight: 36 }} to={`/logs/new?task=${t.id}`}>Write log</Link></li>)}</ul>
                )}
              </section>
              <section className="card" aria-labelledby="ret">
                <div className="card-head"><h2 id="ret"><Icon name="alert" size={18} />Returned by the manager</h2></div>
                {d.returned.length === 0 ? <p className="muted" style={{ margin: 0 }}>Nothing was returned.</p> : (
                  <ul className="list">{d.returned.map((r: any) => <li key={r.id}><div><strong>{r.task_name}</strong><span className="sub">{r.comment}</span></div><Link to={`/my-logs?open=${r.id}`}>Correct</Link></li>)}</ul>
                )}
              </section>
            </div>
            <aside className="stack">
              <section className="card widget"><h2>Today</h2>
                <dl className="kv"><dt>Workers recorded</dt><dd>{fmtNum(d.workers_today)}</dd><dt>Deliveries to confirm</dt><dd>{d.pending_receipts}</dd><dt>Date</dt><dd>{fmtDate(d.today)}</dd></dl>
                <p style={{ margin: "12px 0 0" }}>{d.workers_today === 0 ? <Link to="/attendance">Record today's attendance</Link> : <Link to="/attendance">See attendance</Link>}</p>
              </section>
              <section className="card widget"><div className="card-head"><h2>Low stock on my projects</h2><Link to="/inventory">Stock</Link></div>
                {d.low_stock.length === 0 ? <p className="muted" style={{ margin: 0 }}>No material is below its reorder level.</p> : (
                  <ul className="mini-list">{d.low_stock.map((r: any) => <li key={`${r.project_id}-${r.material_id}`}><div className="row-link" style={{ cursor: "default" }}><span className="grow"><span className="name">{r.material}</span><span className="meta">{r.project_name}</span></span><Pill kind={r.negative ? "bad" : "warn"} text={`${fmtNum(r.stock)} ${r.unit}`} /></div></li>)}</ul>
                )}
              </section>
              <section className="card widget tipbox"><h2>Reminder</h2><ul><li>Send your log before the daily cut-off, or it is marked late and needs a reason.</li><li>You can edit a waiting log for a limited time.</li><li>Record attendance first, so the checks match.</li></ul></section>
            </aside>
          </div>
        </>
      )}
    </>
  );
}
