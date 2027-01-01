import { useState, type FormEvent } from "react";
import { api, ROLE_INFO, ROLE_LABEL, type Role } from "../api";
import { useAuth } from "../auth";
import Icon from "../components/Icons";
import { Logo } from "../components/Logo";
import { Field, PasswordField } from "../components/ui";
import { DEMO } from "../demoAccounts";
import { cleanMobile, isEmail, MOBILE_HINT } from "../validators";

// Styles for this page only (class names start with "lg-"), so no other file needs to change.
const CSS = `
.lg-page { min-height:100vh; display:grid; place-items:center; padding:24px; position:relative; overflow:hidden;
  background-color:#eef3f2;
  background-image:
    radial-gradient(900px 500px at 50% -10%, rgba(14,116,144,.16), transparent 70%),
    linear-gradient(rgba(14,116,144,.07) 1px, transparent 1px),
    linear-gradient(90deg, rgba(14,116,144,.07) 1px, transparent 1px);
  background-size:auto, 34px 34px, 34px 34px; }
.lg-deco { position:absolute; pointer-events:none; }
.lg-deco.a { left:-60px; bottom:-40px; } .lg-deco.b { right:-50px; top:-30px; }
.lg-wrap { position:relative; z-index:1; width:100%; max-width:430px; }
.lg-card { background:#fff; border:1px solid #e2e5df; border-radius:22px; padding:38px 36px 30px; box-shadow:0 2px 6px rgba(15,42,51,.06), 0 24px 60px rgba(15,42,51,.14); position:relative; overflow:hidden; }
.lg-card::before { content:""; position:absolute; left:0; right:0; top:0; height:6px; background:linear-gradient(90deg,#f97316,#fb923c 45%,#0e7490); }
.lg-head { display:flex; flex-direction:column; align-items:center; text-align:center; gap:18px; margin-bottom:26px; }
.lg-head h1 { font-size:26px; margin:0; } .lg-head p { margin:6px 0 0; color:#586972; }
.lg-form { display:flex; flex-direction:column; gap:18px; }
.lg-form .btn { min-height:48px; font-size:16px; width:100%; }
.lg-help { margin:20px 0 0; padding-top:18px; border-top:1px solid #e2e5df; font-size:13.5px; color:#586972; text-align:center; }
.lg-demo { margin-top:14px; text-align:center; }
.lg-demo summary { cursor:pointer; display:inline-block; color:#155e75; font-size:13.5px; font-weight:600; padding:6px 10px; border-radius:8px; }
.lg-demo summary:hover { background:#ecfeff; }
.lg-demo .chips { justify-content:center; margin-top:10px; }
.lg-switch { margin:16px 0 0; text-align:center; font-size:14px; } .lg-switch button { background:none; border:0; color:#155e75; font:inherit; font-weight:700; cursor:pointer; padding:4px 6px; border-radius:6px; } .lg-switch button:hover { text-decoration:underline; }
.lg-sent { text-align:center; padding:10px 0 4px; } .lg-sent .ok { width:60px; height:60px; border-radius:50%; background:#dcfce7; color:#15803d; display:grid; place-items:center; margin:0 auto 14px; }
.lg-foot { text-align:center; margin-top:18px; font-size:12.5px; color:#586972; }
@media (max-width:520px) { .lg-card { padding:30px 22px 24px; border-radius:18px; } .lg-deco { display:none; } }
`;

function Deco({ className, size }: { className: string; size: number }) {
  // outlined blocks (the logo shape) as a light "blueprint" decoration
  const cube = (x: number, y: number, s: number, accent = false) => (
    <g key={`${x}-${y}`} transform={`translate(${x} ${y}) scale(${s})`} fill={accent ? "rgba(249,115,22,.18)" : "none"} stroke={accent ? "#f97316" : "#0e7490"} strokeOpacity={accent ? 0.7 : 0.35} strokeWidth={0.9 / s * 1.6} strokeLinejoin="round">
      <polygon points="24,3 43,14 24,25 5,14" /><polygon points="5,14 24,25 24,45 5,34" /><polygon points="24,25 43,14 43,34 24,45" />
    </g>
  );
  return (
    <svg className={`lg-deco ${className}`} width={size} height={size} viewBox="0 0 400 400" aria-hidden="true">
      {cube(40, 150, 4.4)}{cube(210, 60, 3)}{cube(230, 230, 3.4, true)}{cube(120, 20, 2)}
    </svg>
  );
}

type Mode = "signin" | "register" | "sent";

export default function Login() {
  const { login } = useAuth();
  const [mode, setMode] = useState<Mode>("signin");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reg, setReg] = useState({ full_name: "", email: "", mobile: "", username: "", password: "", confirm_password: "", role: "site_supervisor" as Role });
  const [submitted, setSubmitted] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError("");
    try { await login(username.trim(), password); }
    catch (err) { setError((err as Error).message + (/approval|approved|deactivated/i.test((err as Error).message) ? "." : ". Check the username and password and try again.")); }
    finally { setBusy(false); }
  };

  const errs: Partial<Record<keyof typeof reg, string>> = {};
  if (reg.full_name.trim().length < 2) errs.full_name = "Enter your full name.";
  if (!reg.email.trim()) errs.email = "Enter your email address."; else if (!isEmail(reg.email)) errs.email = "Enter a valid email address such as name@company.com.";
  if (!reg.mobile.trim()) errs.mobile = "Enter your mobile number."; else if (!cleanMobile(reg.mobile)) errs.mobile = "That mobile number does not look right. " + MOBILE_HINT;
  if (!/^[A-Za-z0-9_.-]{3,50}$/.test(reg.username)) errs.username = "Use 3 to 50 letters, numbers, dots, dashes or underscores.";
  if (reg.password.length < 8) errs.password = "The password needs at least 8 characters.";
  if (reg.confirm_password !== reg.password) errs.confirm_password = "The two passwords do not match.";
  const sh = (k: keyof typeof reg) => (submitted ? errs[k] : undefined);
  const rset = (k: "full_name" | "email" | "mobile" | "username") => (e: React.ChangeEvent<HTMLInputElement>) => setReg({ ...reg, [k]: e.target.value });

  const register = async (e: FormEvent) => {
    e.preventDefault(); setSubmitted(true); setError("");
    if (Object.keys(errs).length > 0) { window.setTimeout(() => document.querySelector<HTMLElement>('.lg-card [aria-invalid="true"]')?.focus(), 0); return; }
    setBusy(true);
    try { await api("/auth/register", { method: "POST", body: { ...reg, full_name: reg.full_name.trim(), email: reg.email.trim(), username: reg.username.trim() } }); setMode("sent"); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <div className="lg-page">
      <style>{CSS}</style>
      <Deco className="a" size={420} />
      <Deco className="b" size={340} />
      <div className="lg-wrap">
        <div className="lg-card">
          <div className="lg-head">
            <Logo dark size={46} />
            {mode === "signin" && <div><h1>Sign in to your workspace</h1><p>Plan sites, stores and budgets in one place.</p></div>}
            {mode === "register" && <div><h1>Request an account</h1><p>An administrator checks every request before you can sign in.</p></div>}
          </div>

          {mode === "signin" && (
            <form onSubmit={submit} noValidate aria-label="Sign in">
              <div className="lg-form">
                {error && <div className="alert error" role="alert" style={{ margin: 0 }}><Icon name="alert" />{error}</div>}
                <Field label="Username or email" required><input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus /></Field>
                <PasswordField label="Password" required value={password} onChange={setPassword} autoComplete="current-password" />
                <button className="btn" disabled={busy || !username || !password}>{busy ? "Signing in…" : "Sign in"}</button>
              </div>
              <p className="lg-switch">New here? <button type="button" onClick={() => { setMode("register"); setError(""); }}>Request an account</button></p>
              <p className="lg-help">Your administrator can also create an account for you.</p>
              <details className="lg-demo">
                <summary>Try a demo account</summary>
                <div className="chips">
                  {DEMO.map((d) => <button type="button" key={d.u} className="chip" onClick={() => { setUsername(d.u); setPassword(d.p); setError(""); }}>{d.label}</button>)}
                </div>
              </details>
            </form>
          )}

          {mode === "register" && (
            <form onSubmit={register} noValidate aria-label="Request an account">
              <div className="lg-form">
                {error && <div className="alert error" role="alert" style={{ margin: 0 }}><Icon name="alert" />{error}</div>}
                <Field label="Full name" required error={sh("full_name")}><input value={reg.full_name} onChange={rset("full_name")} autoComplete="name" autoFocus /></Field>
                <Field label="Email address" required error={sh("email")}><input type="email" value={reg.email} onChange={rset("email")} autoComplete="email" /></Field>
                <Field label="Mobile number" required error={sh("mobile")} hint={MOBILE_HINT}><input type="tel" value={reg.mobile} onChange={rset("mobile")} autoComplete="tel" placeholder="0300 1234567" /></Field>
                <Field label="Your role in the company" required hint={ROLE_INFO[reg.role]}><select value={reg.role} onChange={(e) => setReg({ ...reg, role: e.target.value as Role })}>{(["project_manager", "site_supervisor", "procurement", "finance", "director"] as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></Field>
                <Field label="Choose a username" required error={sh("username")}><input value={reg.username} onChange={rset("username")} autoComplete="username" /></Field>
                <PasswordField label="Choose a password" required value={reg.password} onChange={(v) => setReg({ ...reg, password: v })} autoComplete="new-password" hint="At least 8 characters." />
                {submitted && errs.password && <small className="err" style={{ marginTop: -10 }}><Icon name="alert" size={14} /> {errs.password}</small>}
                <PasswordField label="Type the password again" required value={reg.confirm_password} onChange={(v) => setReg({ ...reg, confirm_password: v })} autoComplete="new-password" />
                {submitted && errs.confirm_password && <small className="err" style={{ marginTop: -10 }} role="alert"><Icon name="alert" size={14} /> {errs.confirm_password}</small>}
                <button className="btn" disabled={busy}>{busy ? "Sending…" : "Send registration request"}</button>
              </div>
              <p className="lg-switch">Already approved? <button type="button" onClick={() => { setMode("signin"); setError(""); }}>Back to sign in</button></p>
            </form>
          )}

          {mode === "sent" && (
            <div className="lg-sent" role="status">
              <div className="ok"><Icon name="checkcircle" size={30} /></div>
              <h1 style={{ fontSize: 22 }}>Request sent</h1>
              <p style={{ color: "#586972", margin: "8px 0 18px" }}>An administrator has been notified. You can sign in after your request is approved.</p>
              <button className="btn" onClick={() => { setMode("signin"); setUsername(reg.username); setPassword(""); }}>Back to sign in</button>
            </div>
          )}
        </div>
        <p className="lg-foot">ConstructCore · Build smarter</p>
      </div>
    </div>
  );
}
