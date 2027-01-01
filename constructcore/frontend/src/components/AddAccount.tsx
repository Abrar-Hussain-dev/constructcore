import { useState, type FormEvent } from "react";
import { useAuth } from "../auth";
import { DEMO } from "../demoAccounts";
import Icon from "./Icons";
import { Modal } from "./Feedback";
import { Field, PasswordField } from "./ui";

// Sign in to another account without signing out of the current one.
export default function AddAccount({ onClose, onDone, hint }: { onClose: () => void; onDone: (name: string) => void; hint?: string }) {
  const { login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError("");
    try { await login(username.trim(), password); onDone(username.trim()); }
    catch (err) { setError((err as Error).message); setBusy(false); }
  };

  return (
    <Modal title="Sign in to another account" onClose={onClose}
      footer={<><button type="button" className="btn secondary" onClick={onClose}>Cancel</button><button type="submit" form="add-account" className="btn" disabled={busy || !username || !password}>{busy ? "Signing in…" : "Sign in and switch"}</button></>}>
      <form id="add-account" onSubmit={submit} noValidate>
        <p className="muted" style={{ marginTop: 0 }}>{hint ?? "Your current account stays signed in. You can switch back at any time from the Switch menu."}</p>
        {error && <div className="alert error" role="alert"><Icon name="alert" />{error}</div>}
        <div className="form-grid" style={{ gridTemplateColumns: "1fr" }}>
          <Field label="Username or email" required><input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" /></Field>
          <PasswordField label="Password" required value={password} onChange={setPassword} autoComplete="off" />
        </div>
        <details className="lg-demo" style={{ textAlign: "left" }}>
          <summary>Try a demo account</summary>
          <div className="chips">{DEMO.map((d) => <button type="button" key={d.u} className="chip" onClick={() => { setUsername(d.u); setPassword(d.p); setError(""); }}>{d.label}</button>)}</div>
        </details>
      </form>
    </Modal>
  );
}
