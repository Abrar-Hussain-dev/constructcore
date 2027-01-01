import { Link } from "react-router-dom";
import { useAuth } from "../auth";
import Icon from "../components/Icons";
import { ErrorNote, Kpi, Loading, Pill } from "../components/Kit";
import { PageHeader } from "../components/ui";
import { fmtDate, fmtNum, greeting } from "../format";
import { useLoad } from "../hooks";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function ProcurementDashboard() {
  const { user } = useAuth();
  const { data: d, error } = useLoad<any>("/dashboard/procurement");
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return (
    <>
      <PageHeader title={`${greeting()}, ${user?.full_name}`} subtitle={today} actions={<><Link to="/rates" className="btn secondary"><Icon name="coins" size={16} />Enter today's rates</Link><Link to="/purchase-orders?new=1" className="btn"><Icon name="plus" size={16} />New purchase order</Link></>} />
      <ErrorNote text={error} />
      {!d ? <Loading /> : (
        <>
          <div className="grid kpis">
            <Kpi icon="procurement" tone="teal" label="Open orders" value={d.open_orders} sub={d.draft_orders ? `${d.draft_orders} draft` : undefined} to="/purchase-orders" />
            <Kpi icon="alert" tone="red" label="Late deliveries" value={d.late_deliveries.length} to="/purchase-orders" />
            <Kpi icon="checkcircle" tone="green" label="Supplier on-time rate" value={d.on_time_rate == null ? "–" : `${d.on_time_rate}%`} to="/suppliers" />
            <Kpi icon="inbox" tone="orange" label="Below reorder level" value={d.below_reorder.length} to="/inventory" />
            <Kpi icon="clock" tone="purple" label="Not yet confirmed on site" value={d.unconfirmed} />
          </div>
          <div className="split">
            <div className="stack">
              <section className="card"><div className="card-head"><h2><Icon name="alert" size={18} />Late deliveries</h2><Link to="/purchase-orders">All orders</Link></div>
                {d.late_deliveries.length === 0 ? <p className="muted" style={{ margin: 0 }}>No order is late.</p> : <ul className="list">{d.late_deliveries.map((o: any) => <li key={o.id}><div><Link to={`/purchase-orders/${o.id}`}><strong>{o.number}</strong></Link><span className="sub">{o.supplier} · expected {fmtDate(o.expected_date)}</span></div><span className="late">{o.days_late} days late</span></li>)}</ul>}</section>
              <section className="card"><div className="card-head"><h2><Icon name="inbox" size={18} />Below the reorder level</h2><Link to="/inventory">Stock</Link></div>
                {d.below_reorder.length === 0 ? <p className="muted" style={{ margin: 0 }}>Every material is above its reorder level.</p> : <div className="table-wrap"><table className="compact"><thead><tr><th>Material</th><th>Project</th><th className="num">In stock</th><th className="num">Reorder at</th></tr></thead><tbody>{d.below_reorder.map((r: any) => <tr key={`${r.project_id}-${r.material_id}`}><td><strong>{r.material}</strong></td><td>{r.project_name}</td><td className="num">{fmtNum(r.stock, 1)} {r.unit}</td><td className="num">{fmtNum(r.reorder_level)} {r.unit}</td></tr>)}</tbody></table></div>}</section>
              <section className="card"><div className="card-head"><h2>Recent deliveries</h2></div>
                {d.recent_deliveries.length === 0 ? <p className="muted" style={{ margin: 0 }}>No delivery recorded yet.</p> : <ul className="list">{d.recent_deliveries.map((x: any) => <li key={x.id}><div><Link to={`/purchase-orders/${x.po_id}`}><strong>{x.po_number}</strong></Link><span className="sub">{fmtDate(x.delivery_date)}</span></div>{x.confirmed ? <Pill kind={x.confirm_ok ? "ok" : "bad"} text={x.confirm_ok ? "Confirmed on site" : "Problem reported"} /> : <Pill kind="warn" text="Waiting for site" />}</li>)}</ul>}</section>
            </div>
            <aside className="stack">
              <section className="card widget"><div className="card-head"><h2>Market rates</h2><Link to="/rates">Open</Link></div>
                <ul className="mini-list">{d.rates.map((r: any) => (
                  <li key={r.material_id}><div className="row-link" style={{ cursor: "default" }}><span className="grow"><span className="name">{r.material}</span><span className="meta">{r.rate == null ? "No rate yet" : `PKR ${fmtNum(r.rate)} per ${r.unit}`}</span></span>
                    {r.change_pct != null && <Pill kind={r.beyond_tolerance ? "bad" : "ok"} text={`${r.change_pct > 0 ? "+" : ""}${r.change_pct}%`} />}</div></li>))}</ul></section>
              <section className="card widget tipbox"><h2>Quick tips</h2><ul><li>Record a delivery as soon as the truck arrives. The stock updates at once.</li><li>Enter new market rates often. A big change sends an alert to the managers and finance.</li></ul></section>
            </aside>
          </div>
        </>
      )}
    </>
  );
}
