import { useMemo, useState, type FormEvent } from "react";
import { api } from "../api";
import { useAuth } from "../auth";
import Icon from "../components/Icons";
import { Modal, useUi } from "../components/Feedback";
import { ErrorNote, Loading } from "../components/Kit";
import { EmptyState, Field, PageHeader } from "../components/ui";
import { isEmail } from "../validators";
import { useLoad } from "../hooks";

/* eslint-disable @typescript-eslint/no-explicit-any */
const blank = { name: "", contact_person: "", phone: "", email: "", city: "", address: "", materials_text: "" };
const PHONE = /^\+?[\d][\d\s\-()]{5,19}$/;

export default function Suppliers() {
  const { user } = useAuth();
  const { toast, confirm } = useUi();
  const canEdit = user?.role === "procurement";
  const { data: rows, error, reload } = useLoad<any[]>("/suppliers");
  const [q, setQ] = useState("");
  const [form, setForm] = useState<{ s?: any } | null>(null);
  const shown = useMemo(() => (rows ?? []).filter((s) => !q || [s.name, s.city ?? "", s.materials_text ?? "", s.contact_person ?? ""].some((v) => v.toLowerCase().includes(q.toLowerCase()))), [rows, q]);
  const archive = async (s: any) => {
    if (!(await confirm({ title: `Archive ${s.name}?`, message: "The supplier is hidden from the lists. Past orders keep their record.", confirmLabel: "Archive", danger: true }))) return;
    try { await api(`/suppliers/${s.id}`, { method: "DELETE" }); toast("success", "Supplier archived."); reload(); } catch (e) { toast("error", (e as Error).message); }
  };
  return (
    <>
      <PageHeader title="Suppliers" subtitle="Who we buy from, how to reach them and how reliable they are." actions={canEdit ? <button className="btn" onClick={() => setForm({})}><Icon name="plus" size={16} />Add supplier</button> : undefined} />
      <ErrorNote text={error} />
      <div className="split">
        <section className="card">
          <div className="toolbar"><div className="grow"><input type="search" aria-label="Search suppliers" placeholder="Search by name, city or material" value={q} onChange={(e) => setQ(e.target.value)} /></div></div>
          {!rows ? <Loading /> : shown.length === 0 ? <EmptyState icon="building" title="No supplier yet" text={canEdit ? "Add the shops and dealers you buy from." : "Procurement adds suppliers."} action={canEdit ? <button className="btn" onClick={() => setForm({})}><Icon name="plus" size={16} />Add supplier</button> : undefined} /> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Supplier</th><th>Contact</th><th>Supplies</th><th className="num">Orders</th><th className="num">On time</th>{canEdit && <th><span className="sr-only">Actions</span></th>}</tr></thead>
              <tbody>{shown.map((s) => (
                <tr key={s.id}><td><strong>{s.name}</strong><span className="sub">{s.city ?? ""}{s.address ? ` · ${s.address}` : ""}</span></td>
                  <td>{s.contact_person ?? "–"}<span className="sub">{s.phone}{s.email ? ` · ${s.email}` : ""}</span></td><td>{s.materials_text ?? "–"}</td>
                  <td className="num">{s.orders_count}</td><td className="num">{s.on_time_rate == null ? "–" : `${s.on_time_rate}%`}</td>
                  {canEdit && <td><div className="row-actions"><button className="link" onClick={() => setForm({ s })}><Icon name="edit" size={14} /> Edit</button><button className="link bad" onClick={() => archive(s)}>Archive</button></div></td>}</tr>))}</tbody>
            </table></div>
          )}
        </section>
        <aside className="stack"><section className="card widget"><h2>At a glance</h2><div className="stat-row"><div className="stat"><strong>{rows?.length ?? "–"}</strong><span>Suppliers</span></div><div className="stat"><strong>{(rows ?? []).reduce((s, x) => s + x.orders_count, 0)}</strong><span>Orders placed</span></div></div></section>
          <section className="card widget tipbox"><h2>On-time rate</h2><ul><li>The share of finished orders whose last delivery came by the expected date.</li></ul></section></aside>
      </div>
      {form && <SupplierForm s={form.s} onClose={() => setForm(null)} onSaved={() => { setForm(null); reload(); }} />}
    </>
  );
}

function SupplierForm({ s, onClose, onSaved }: { s?: any; onClose: () => void; onSaved: () => void }) {
  const { toast } = useUi();
  const [f, setF] = useState({ ...blank, ...(s ? { name: s.name, contact_person: s.contact_person ?? "", phone: s.phone, email: s.email ?? "", city: s.city ?? "", address: s.address ?? "", materials_text: s.materials_text ?? "" } : {}) });
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState("");
  const errs: Record<string, string> = {};
  if (f.name.trim().length < 2) errs.name = "Enter the supplier's name.";
  if (!PHONE.test(f.phone.trim())) errs.phone = "Enter a valid phone number such as 0300 1234567 or 051 1234567.";
  if (f.email.trim() && !isEmail(f.email)) errs.email = "Enter a valid email address.";
  const set = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setSubmitted(true); setServerError("");
    if (Object.keys(errs).length) return;
    const body = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim() || null]));
    try { await api(s ? `/suppliers/${s.id}` : "/suppliers", { method: s ? "PATCH" : "POST", body }); toast("success", s ? "Supplier updated." : "Supplier added."); onSaved(); } catch (err) { setServerError((err as Error).message); }
  };
  return (
    <Modal title={s ? `Edit ${s.name}` : "Add a supplier"} wide onClose={onClose} footer={<><button className="btn secondary" onClick={onClose}>Cancel</button><button type="submit" form="sup-form" className="btn">{s ? "Save changes" : "Add supplier"}</button></>}>
      <form id="sup-form" onSubmit={submit} noValidate>
        <ErrorNote text={serverError} />
        <div className="form-grid">
          <Field label="Supplier name" required wide error={submitted ? errs.name : undefined}><input value={f.name} onChange={set("name")} /></Field>
          <Field label="Contact person"><input value={f.contact_person} onChange={set("contact_person")} /></Field>
          <Field label="Phone" required error={submitted ? errs.phone : undefined}><input type="tel" value={f.phone} onChange={set("phone")} /></Field>
          <Field label="Email" error={submitted ? errs.email : undefined}><input type="email" value={f.email} onChange={set("email")} /></Field>
          <Field label="City"><input value={f.city} onChange={set("city")} /></Field>
          <Field label="Address" wide><input value={f.address} onChange={set("address")} /></Field>
          <Field label="Materials supplied" wide hint="For example: cement, steel rebar."><input value={f.materials_text} onChange={set("materials_text")} /></Field>
        </div>
      </form>
    </Modal>
  );
}
