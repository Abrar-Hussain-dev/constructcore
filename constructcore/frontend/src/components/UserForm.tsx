import { useState, type FormEvent } from "react";
import { ALL_ROLES, api, ROLE_LABEL, type Role, type User } from "../api";
import { cleanMobile, isEmail, MOBILE_HINT } from "../validators";
import Icon from "./Icons";
import { Modal, useUi } from "./Feedback";
import { Field, PasswordField } from "./ui";

type Form = { full_name: string; email: string; mobile: string; username: string; role: Role; password: string; confirm: string };
type Errors = Partial<Record<keyof Form, string>>;

function validate(f: Form, creating: boolean): Errors {
  const e: Errors = {};
  if (f.full_name.trim().length < 2) e.full_name = "Enter the person's full name.";
  if (!f.email.trim()) e.email = "Enter the email address.";
  else if (!isEmail(f.email)) e.email = "Enter a valid email address such as name@company.com.";
  if (!f.mobile.trim()) e.mobile = "Enter the mobile number.";
  else if (!cleanMobile(f.mobile)) e.mobile = "That mobile number does not look right. " + MOBILE_HINT;
  if (creating) {
    if (!/^[A-Za-z0-9_.-]{3,50}$/.test(f.username)) e.username = "Use 3 to 50 letters, numbers, dots, dashes or underscores.";
    if (f.password.length < 8) e.password = "The password needs at least 8 characters.";
  } else if (f.password && f.password.length < 8) e.password = "The new password needs at least 8 characters.";
  if ((creating || f.password) && f.confirm !== f.password) e.confirm = "The two passwords do not match.";
  return e;
}

export default function UserForm({ user, onClose, onSaved }: { user?: User; onClose: () => void; onSaved: (u: User) => void }) {
  const { toast } = useUi();
  const creating = !user;
  const [f, setF] = useState<Form>({
    full_name: user?.full_name ?? "", email: user?.email ?? "", mobile: user?.mobile ?? "", username: user?.username ?? "",
    role: user?.role ?? "site_supervisor", password: "", confirm: "" });
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState("");
  const [busy, setBusy] = useState(false);
  const errors = validate(f, creating);
  const show = (k: keyof Form) => (submitted ? errors[k] : undefined);
  const text = (k: "full_name" | "email" | "mobile" | "username") => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setSubmitted(true); setServerError("");
    if (Object.keys(errors).length > 0) { window.setTimeout(() => document.querySelector<HTMLElement>('.modal [aria-invalid="true"]')?.focus(), 0); return; }
    setBusy(true);
    try {
      const saved = creating
        ? await api<User>("/users", { method: "POST", body: { username: f.username.trim(), full_name: f.full_name.trim(), email: f.email.trim(), mobile: f.mobile, role: f.role, password: f.password, confirm_password: f.confirm } })
        : await api<User>(`/users/${user!.id}`, { method: "PATCH", body: { full_name: f.full_name.trim(), email: f.email.trim(), mobile: f.mobile, role: f.role, ...(f.password ? { password: f.password } : {}) } });
      toast("success", creating ? `${saved.full_name} can now sign in as ${ROLE_LABEL[saved.role]}.` : "User updated.");
      onSaved(saved);
    } catch (err) { setServerError((err as Error).message); setBusy(false); }
  };

  return (
    <Modal title={creating ? "Add a new user" : `Edit ${user!.full_name}`} wide onClose={onClose}
      footer={<><button type="button" className="btn secondary" onClick={onClose}>Cancel</button><button type="submit" form="user-form" className="btn" disabled={busy}>{busy ? "Saving…" : creating ? "Create user" : "Save changes"}</button></>}>
      <form id="user-form" onSubmit={submit} noValidate>
        {serverError && <div className="alert error" role="alert"><Icon name="alert" /><div><strong>The user could not be saved.</strong> {serverError}</div></div>}
        <div className="form-grid">
          <Field label="Full name" required error={show("full_name")}><input value={f.full_name} onChange={text("full_name")} autoComplete="off" /></Field>
          <Field label="Email address" required error={show("email")} hint="Used for contact and notices."><input type="email" value={f.email} onChange={text("email")} autoComplete="off" /></Field>
          <Field label="Mobile number" required error={show("mobile")} hint={MOBILE_HINT}><input type="tel" value={f.mobile} onChange={text("mobile")} placeholder="0300 1234567" autoComplete="off" /></Field>
          <Field label="Username" required error={show("username")} hint={creating ? "The person types this to sign in." : "The username cannot be changed."}>
            <input value={f.username} onChange={text("username")} readOnly={!creating} autoComplete="off" />
          </Field>
          <Field label="Role" required hint="The role decides which screens and data this person can use.">
            <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>{ALL_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
          </Field>
          <PasswordField label={creating ? "Temporary password" : "New password (optional)"} required={creating} autoComplete="new-password" value={f.password} onChange={(v) => setF({ ...f, password: v })}
            hint={creating ? "At least 8 characters. Ask the person to change it after the first sign-in." : "Leave empty to keep the current password."} />
          {(creating || f.password) && <div>
            <PasswordField label="Type the password again" required={creating} autoComplete="new-password" value={f.confirm} onChange={(v) => setF({ ...f, confirm: v })} />
            {submitted && errors.confirm && <small className="err" role="alert"><Icon name="alert" size={14} /> {errors.confirm}</small>}
          </div>}
        </div>
      </form>
    </Modal>
  );
}
