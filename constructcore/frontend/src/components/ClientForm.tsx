import { useState, type FormEvent } from "react";
import { api, readAsBase64, type Client } from "../api";
import { cleanCnic, cleanMobile, isEmail, MOBILE_HINT } from "../validators";
import Icon from "./Icons";
import { Modal, useUi } from "./Feedback";
import { Field } from "./ui";

const MAX_MB = 5;
const OK_EXT = [".png", ".jpg", ".jpeg", ".webp", ".pdf"];

const blank = { name: "", company: "", cnic: "", mobile: "", alt_mobile: "", email: "", address: "", city: "", notes: "" };
type Form = typeof blank;
type Errors = Partial<Record<keyof Form, string>>;

function validate(f: Form): Errors {
  const e: Errors = {};
  if (f.name.trim().length < 2) e.name = "Enter the client's full name.";
  if (!f.mobile.trim()) e.mobile = "Enter the mobile number.";
  else if (!cleanMobile(f.mobile)) e.mobile = "That mobile number does not look right. " + MOBILE_HINT;
  if (f.alt_mobile.trim() && !cleanMobile(f.alt_mobile)) e.alt_mobile = "That number does not look right. " + MOBILE_HINT;
  if (f.cnic.trim() && !cleanCnic(f.cnic)) e.cnic = "Enter the 13 digits of the CNIC, for example 35202-1234567-1.";
  if (f.email.trim() && !isEmail(f.email)) e.email = "Enter a valid email address such as name@company.com.";
  if (f.address.trim().length < 3) e.address = "Enter the complete address.";
  if (f.city.trim().length < 2) e.city = "Enter the city.";
  return e;
}

export default function ClientForm({ client, onClose, onSaved }: { client?: Client; onClose: () => void; onSaved: (c: Client) => void }) {
  const { toast } = useUi();
  const [f, setF] = useState<Form>(client ? {
    name: client.name, company: client.company ?? "", cnic: client.cnic ?? "", mobile: client.mobile, alt_mobile: client.alt_mobile ?? "",
    email: client.email ?? "", address: client.address, city: client.city, notes: client.notes ?? "" } : blank);
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState("");
  const [busy, setBusy] = useState(false);
  const errors = validate(f);
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const show = (k: keyof Form) => (submitted ? errors[k] : undefined);

  const pick = (list: FileList | null) => {
    if (!list) return;
    setFileError("");
    const next = [...files];
    for (const file of Array.from(list)) {
      const ext = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
      if (!OK_EXT.includes(ext)) { setFileError(`"${file.name}" is not allowed. Use PNG, JPG, WEBP or PDF.`); continue; }
      if (file.size > MAX_MB * 1024 * 1024) { setFileError(`"${file.name}" is larger than ${MAX_MB} MB.`); continue; }
      next.push(file);
    }
    setFiles(next);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setSubmitted(true); setServerError("");
    if (Object.keys(errors).length > 0) { window.setTimeout(() => document.querySelector<HTMLElement>('.modal [aria-invalid="true"]')?.focus(), 0); return; }
    setBusy(true);
    const body = { name: f.name.trim(), company: f.company.trim() || null, cnic: f.cnic.trim() || null, mobile: f.mobile, alt_mobile: f.alt_mobile.trim() || null,
      email: f.email.trim() || null, address: f.address.trim(), city: f.city.trim(), notes: f.notes.trim() || null };
    try {
      const saved = client ? await api<Client>(`/clients/${client.id}`, { method: "PATCH", body }) : await api<Client>("/clients", { method: "POST", body });
      let failed = 0;
      for (const file of files) {
        try { await api(`/clients/${saved.id}/files`, { method: "POST", body: { kind: "blueprint", filename: file.name, data: await readAsBase64(file) } }); }
        catch { failed++; }
      }
      toast(failed ? "error" : "success", failed ? `Client saved, but ${failed} file(s) could not be uploaded. You can add them again on the client page.` : client ? "Client updated." : "Client added.");
      onSaved(saved);
    } catch (err) { setServerError((err as Error).message); setBusy(false); }
  };

  return (
    <Modal title={client ? "Edit client" : "Add a new client"} wide onClose={onClose}
      footer={<><button type="button" className="btn secondary" onClick={onClose}>Cancel</button><button type="submit" form="client-form" className="btn" disabled={busy}>{busy ? "Saving…" : client ? "Save changes" : "Add client"}</button></>}>
      <form id="client-form" onSubmit={submit} noValidate>
        {serverError && <div className="alert error" role="alert"><Icon name="alert" /><div><strong>The client could not be saved.</strong> {serverError}</div></div>}
        <div className="form-grid">
          <Field label="Full name" required error={show("name")}><input value={f.name} onChange={set("name")} autoComplete="off" /></Field>
          <Field label="Company (if any)"><input value={f.company} onChange={set("company")} /></Field>
          <Field label="CNIC number" hint="13 digits, for example 35202-1234567-1." error={show("cnic")}><input value={f.cnic} onChange={set("cnic")} inputMode="numeric" placeholder="35202-1234567-1" /></Field>
          <Field label="Email address" error={show("email")}><input type="email" value={f.email} onChange={set("email")} /></Field>
          <Field label="Mobile number" required error={show("mobile")} hint={MOBILE_HINT}><input type="tel" value={f.mobile} onChange={set("mobile")} placeholder="0300 1234567" /></Field>
          <Field label="Alternative mobile number" error={show("alt_mobile")}><input type="tel" value={f.alt_mobile} onChange={set("alt_mobile")} /></Field>
          <Field label="Complete address" required wide error={show("address")}><input value={f.address} onChange={set("address")} placeholder="Office or house number, street, area" /></Field>
          <Field label="City" required error={show("city")}><input value={f.city} onChange={set("city")} /></Field>
          <Field label="Other information" wide hint="Anything useful: preferred contact time, who signs, payment terms."><textarea value={f.notes} onChange={set("notes")} /></Field>
          <div className="field wide">
            <label htmlFor="blueprints">Blueprint or pictures</label>
            <label className="drop" htmlFor="blueprints">
              <input id="blueprints" type="file" multiple accept=".png,.jpg,.jpeg,.webp,.pdf" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
              <Icon name="upload" size={26} /><strong>Click to choose the client's blueprint or pictures</strong>
              <span>PNG, JPG, WEBP or PDF, up to {MAX_MB} MB each</span>
            </label>
            {fileError && <small className="err"><Icon name="alert" size={14} /> {fileError}</small>}
            {files.length > 0 && (
              <ul className="picked">{files.map((file, i) => (
                <li key={i}><span><Icon name="file" size={15} /> {file.name} <span className="muted">({(file.size / 1024).toFixed(0)} KB)</span></span>
                  <button type="button" className="link bad" onClick={() => setFiles(files.filter((_, j) => j !== i))} aria-label={`Remove ${file.name}`}>Remove</button></li>
              ))}</ul>
            )}
          </div>
        </div>
      </form>
    </Modal>
  );
}
