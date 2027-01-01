import { useState, type FormEvent } from "react";
import { api } from "../api";
import Icon from "../components/Icons";
import { Modal, useUi } from "../components/Feedback";
import { ErrorNote, Loading } from "../components/Kit";
import { EmptyState, Field, PageHeader } from "../components/ui";
import { fmtNum } from "../format";
import { useLoad } from "../hooks";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function MasterData() {
  const { toast, confirm } = useUi();
  const [tab, setTab] = useState<"materials" | "categories">("materials");
  const mats = useLoad<any[]>("/materials"); const cats = useLoad<any[]>("/cost-categories");
  const [form, setForm] = useState<{ kind: "materials" | "categories"; item?: any } | null>(null);
  const archive = async (kind: "materials" | "categories", item: any) => {
    if (!(await confirm({ title: `Archive ${item.name}?`, message: "It is hidden from new entries. Records that already use it keep it.", confirmLabel: "Archive", danger: true }))) return;
    try { await api(`/${kind === "materials" ? "materials" : "cost-categories"}/${item.id}`, { method: "DELETE" }); toast("success", "Archived."); (kind === "materials" ? mats : cats).reload(); } catch (e) { toast("error", (e as Error).message); }
  };
  return (
    <>
      <PageHeader title="Master data" subtitle="The lists used across the system: materials for stock and orders, and cost categories for budgets and expenses." actions={<button className="btn" onClick={() => setForm({ kind: tab })}><Icon name="plus" size={16} />{tab === "materials" ? "Add material" : "Add category"}</button>} />
      <div className="tabs" role="tablist" aria-label="Lists">
        <button role="tab" className="tab" aria-selected={tab === "materials"} onClick={() => setTab("materials")}>Materials ({mats.data?.length ?? 0})</button>
        <button role="tab" className="tab" aria-selected={tab === "categories"} onClick={() => setTab("categories")}>Cost categories ({cats.data?.length ?? 0})</button>
      </div>
      <ErrorNote text={mats.error || cats.error} />
      <div className="split">
        <section className="card">
          {tab === "materials" ? (!mats.data ? <Loading /> : mats.data.length === 0 ? <EmptyState icon="inbox" title="No material yet" /> : (
            <div className="table-wrap"><table><thead><tr><th>Material</th><th>Unit</th><th className="num">Reorder level</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{mats.data.map((m) => <tr key={m.id}><td><strong>{m.name}</strong></td><td>{m.unit}</td><td className="num">{fmtNum(m.reorder_level)}</td><td><div className="row-actions"><button className="link" onClick={() => setForm({ kind: "materials", item: m })}><Icon name="edit" size={14} /> Edit</button><button className="link bad" onClick={() => archive("materials", m)}>Archive</button></div></td></tr>)}</tbody></table></div>
          )) : (!cats.data ? <Loading /> : cats.data.length === 0 ? <EmptyState icon="inbox" title="No category yet" /> : (
            <div className="table-wrap"><table><thead><tr><th>Cost category</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{cats.data.map((c) => <tr key={c.id}><td><strong>{c.name}</strong></td><td><div className="row-actions"><button className="link" onClick={() => setForm({ kind: "categories", item: c })}><Icon name="edit" size={14} /> Rename</button><button className="link bad" onClick={() => archive("categories", c)}>Archive</button></div></td></tr>)}</tbody></table></div>
          ))}
        </section>
        <aside className="stack"><section className="card widget tipbox"><h2>What these lists do</h2><ul><li><strong>Materials</strong> appear in daily logs, purchase orders, stock and market rates. The reorder level raises a low-stock warning.</li><li><strong>Cost categories</strong> are used in budgets and expenses.</li><li>Archiving never deletes old records.</li></ul></section></aside>
      </div>
      {form && <MasterForm kind={form.kind} item={form.item} onClose={() => setForm(null)} onSaved={() => { (form.kind === "materials" ? mats : cats).reload(); setForm(null); }} />}
    </>
  );
}

function MasterForm({ kind, item, onClose, onSaved }: { kind: "materials" | "categories"; item?: any; onClose: () => void; onSaved: () => void }) {
  const { toast } = useUi();
  const [name, setName] = useState(item?.name ?? ""); const [unit, setUnit] = useState(item?.unit ?? ""); const [reorder, setReorder] = useState(String(item?.reorder_level ?? "0"));
  const [submitted, setSubmitted] = useState(false); const [err, setErr] = useState("");
  const errs: Record<string, string> = {};
  if (name.trim().length < 2) errs.name = "Enter a name of at least 2 letters."; if (kind === "materials" && !unit.trim()) errs.unit = "Enter the unit, for example bag, ton or cft."; if (kind === "materials" && Number(reorder) < 0) errs.reorder = "The reorder level cannot be negative.";
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setSubmitted(true); setErr("");
    if (Object.keys(errs).length) return;
    const path = kind === "materials" ? "/materials" : "/cost-categories";
    const body = kind === "materials" ? { name: name.trim(), unit: unit.trim(), reorder_level: Number(reorder) || 0 } : { name: name.trim() };
    try { await api(item ? `${path}/${item.id}` : path, { method: item ? "PATCH" : "POST", body }); toast("success", "Saved."); onSaved(); } catch (x) { setErr((x as Error).message); }
  };
  return (
    <Modal title={item ? "Edit" : kind === "materials" ? "Add a material" : "Add a cost category"} onClose={onClose} footer={<><button className="btn secondary" onClick={onClose}>Cancel</button><button type="submit" form="md-form" className="btn">Save</button></>}>
      <form id="md-form" onSubmit={submit} noValidate><ErrorNote text={err} />
        <div className="form-grid" style={{ gridTemplateColumns: "1fr" }}>
          <Field label="Name" required error={submitted ? errs.name : undefined}><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          {kind === "materials" && <><Field label="Unit" required error={submitted ? errs.unit : undefined} hint="For example bag, ton, cft, m³, 1000 pcs."><input value={unit} onChange={(e) => setUnit(e.target.value)} /></Field>
            <Field label="Reorder level" error={submitted ? errs.reorder : undefined} hint="A low-stock warning appears when the stock is at or below this number."><input type="number" min={0} step="any" value={reorder} onChange={(e) => setReorder(e.target.value)} /></Field></>}
        </div>
      </form>
    </Modal>
  );
}
