import { Link } from "react-router-dom";
import { useAuth } from "../auth";
import { ROLE_INFO, ROLE_LABEL, type Role } from "../api";
import Icon from "../components/Icons";
import { PageHeader } from "../components/ui";

type Step = { text: string; to?: string; link?: string };
const STEPS: Record<Role, { title: string; steps: Step[] }[]> = {
  admin: [
    { title: "Set up the company (once)", steps: [
      { text: "Check the company rules: the daily-log cut-off, how long a log can be edited, and how big a price change raises an alert.", to: "/settings", link: "Company settings" },
      { text: "Check the lists of materials and cost categories. Add your own, and set the reorder level for each material.", to: "/master", link: "Master data" },
      { text: "Create an account for every person: name, email, mobile, role and a temporary password.", to: "/users", link: "Users" } ] },
    { title: "Whenever someone asks for an account", steps: [
      { text: "Open the request, check that you know the person, change the role if needed, then approve or reject.", to: "/approvals", link: "Approvals" } ] },
  ],
  project_manager: [
    { title: "Start a project", steps: [
      { text: "Add the client: name, CNIC, mobile, address, and upload the drawing.", to: "/clients", link: "Clients" },
      { text: "Create the project, choose the client, and fill in the dates.", to: "/projects/new", link: "New project" },
      { text: "Open the project, add the tasks with their dates, and give each task to a Site Supervisor.", to: "/projects", link: "Projects" } ] },
    { title: "Every day", steps: [
      { text: "Check the logs your supervisors sent. Open one, look at the photos and numbers, then Verify it or Return it with a comment. Progress and stock change only when you verify.", to: "/logs/review", link: "Daily log review" } ] },
    { title: "When the client asks for extra work", steps: [
      { text: "Raise a variation order with the cost and the extra days. Finance checks the cost and the Director approves.", to: "/variation-orders", link: "Variation orders" } ] },
  ],
  site_supervisor: [
    { title: "Every day on site", steps: [
      { text: "Record how many workers came, by trade. Do this first, so the checks on your log match.", to: "/attendance", link: "Attendance" },
      { text: "For each task, write what work was done, the progress now (0 to 100), the material used, and add a photo. Send before the cut-off time.", to: "/my-tasks", link: "My tasks" },
      { text: "If the manager returns a log, open it, read the comment, fix it and send it again.", to: "/my-logs", link: "My daily logs" } ] },
    { title: "When material arrives", steps: [
      { text: "Count it. Press “Everything was received”, or report what is wrong.", to: "/receipts", link: "Material receipts" } ] },
  ],
  procurement: [
    { title: "Before you buy", steps: [
      { text: "Add your suppliers with their phone numbers.", to: "/suppliers", link: "Suppliers" },
      { text: "Enter today's market rates. A big change sends an alert to the managers and finance.", to: "/rates", link: "Material rates" },
      { text: "Set how much of each material every project needs, so the system can tell you what is still to order.", to: "/inventory", link: "Inventory" } ] },
    { title: "To order material", steps: [
      { text: "Create a purchase order. Press “Place order” to reserve the money in the project budget. Then print it or send it on WhatsApp to the supplier. The system does not contact the supplier by itself.", to: "/purchase-orders", link: "Purchase orders" },
      { text: "When the truck arrives, open the order and record the delivery. Only good material is added to the stock." } ] },
  ],
  finance: [
    { title: "At the start of a project", steps: [
      { text: "Write the budget for each cost category, then lock it. After that it changes only through approved variation orders.", to: "/budget", link: "Budget" },
      { text: "Set the contract value and the instalments the client agreed to pay.", to: "/client-payments", link: "Client payments" } ] },
    { title: "As money moves", steps: [
      { text: "Record every payment you make as an expense. If it pays a purchase order, choose the order, so the money moves from “ordered” to “spent”.", to: "/expenses", link: "Expenses" },
      { text: "Record every payment that arrives from the client.", to: "/client-payments", link: "Client payments" },
      { text: "Check the cost of variation orders the manager sends.", to: "/variation-orders", link: "Variation orders" } ] },
    { title: "To see how a project is doing", steps: [
      { text: "Choose one project at the top of the dashboard to see its own numbers.", to: "/", link: "Dashboard" },
      { text: "Read the schedule and cost indicators and the forecast profit.", to: "/cost", link: "Cost performance" } ] },
  ],
  director: [
    { title: "Your routine", steps: [
      { text: "Open the dashboard. Choose one project at the top to see it alone, or leave it on all projects. Red means at risk.", to: "/", link: "Dashboard" },
      { text: "Approve or reject the variation orders waiting for you. A rejection needs a reason.", to: "/variation-orders", link: "Variation orders" },
      { text: "Check whether the client has paid on time.", to: "/client-payments", link: "Client payments" },
      { text: "Print the portfolio report.", to: "/reports", link: "Reports" } ] },
  ],
};

const WORDS: [string, string][] = [
  ["Budget", "What you plan to spend on a project, split by category. Written by Finance, then locked."],
  ["Ordered, not paid", "Money promised to suppliers in placed purchase orders, not yet paid. It is kept aside so you do not spend it twice."],
  ["Spent", "Money actually paid out, recorded by Finance as expenses."],
  ["Available", "Budget − spent − ordered. What you can still commit."],
  ["Contract value", "What the client pays you. It is your income, not your cost."],
  ["Verify", "The Project Manager accepts a daily log. Only then the task progress and the stock change."],
  ["SPI", "Schedule performance. Below 1 means the project is behind its plan."],
  ["CPI", "Cost performance. Below 1 means the work costs more than planned."],
  ["EAC", "Forecast of what the whole project will cost at the current pace."],
  ["Variation order", "A request to change the budget because the client asked for extra or different work."],
];

export default function Help() {
  const { user } = useAuth();
  const role = (user?.role ?? "admin") as Role;
  return (
    <>
      <PageHeader title="Guide" subtitle={`How to use ConstructCore as ${ROLE_LABEL[role]}`} />
      <div className="split">
        <div className="stack">
          <section className="card"><p style={{ margin: 0 }}>{ROLE_INFO[role]}</p></section>
          {STEPS[role].map((g, gi) => (
            <section className="card" key={g.title}><h2>{gi + 1}. {g.title}</h2>
              <ol className="guide-steps">{g.steps.map((s, i) => <li key={i}><span>{s.text}</span>{s.to && <Link to={s.to} className="btn small secondary">{s.link}<Icon name="chevron" size={14} /></Link>}</li>)}</ol>
            </section>
          ))}
        </div>
        <aside className="stack">
          <section className="card widget"><h2>Words you will see</h2><dl className="kv words">{WORDS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>
          <section className="card widget tipbox"><h2>If something does not work</h2><ul>
            <li>A button is missing: it may belong to another role.</li>
            <li>A list is empty: someone must create the earlier step first, for example tasks must exist before a supervisor can write a log.</li>
            <li>Nothing is clear: ask your administrator.</li></ul></section>
        </aside>
      </div>
    </>
  );
}
