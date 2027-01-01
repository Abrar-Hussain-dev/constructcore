import { Children, cloneElement, isValidElement, useEffect, useId, useState, type ReactElement, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { label } from "../format";
import Icon from "./Icons";

export function StatusBadge({ status }: { status: string }) {
  return <span className={`badge st-${status}`}><span className="dot" aria-hidden="true" />{label(status)}</span>;
}

export function PriorityBadge({ priority }: { priority: string | null }) {
  if (!priority) return null;
  return <span className={`badge pr-${priority.toLowerCase()}`}>{priority} priority</span>;
}

export function Progress({ value, name }: { value: number; name?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="progress" role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100} aria-label={name ?? "Progress"}>
      <div className="bar" style={{ width: `${v}%` }} /><span>{Math.round(v)}%</span>
    </div>
  );
}

export interface Crumb { label: string; to?: string }

export function PageHeader({ title, subtitle, actions, crumbs, icon }: { title: string; subtitle?: ReactNode; actions?: ReactNode; crumbs?: Crumb[]; icon?: ReactNode }) {
  useEffect(() => { document.title = `${title} · ConstructCore`; }, [title]);
  return (
    <header className="banner">
      <div className="banner-main">
        {icon && <div className="banner-icon">{icon}</div>}
        <div>
          {crumbs && (
            <nav className="crumbs" aria-label="Breadcrumb">
              {crumbs.map((c, i) => (
                <span key={i}>{c.to ? <Link to={c.to}>{c.label}</Link> : <span aria-current="page">{c.label}</span>}{i < crumbs.length - 1 && <Icon name="chevron" size={14} />}</span>
              ))}
            </nav>
          )}
          <h1>{title}</h1>{subtitle && <p className="muted">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="actions">{actions}</div>}
    </header>
  );
}

// Label, hint and error message are linked to the control for keyboard and screen-reader users.
export function Field({ label: text, hint, error, required, wide, children }: {
  label: string; hint?: string; error?: string; required?: boolean; wide?: boolean; children: ReactElement;
}) {
  const id = useId();
  const child = Children.only(children);
  const described = [hint && !error ? `${id}-h` : "", error ? `${id}-e` : ""].filter(Boolean).join(" ") || undefined;
  const control = isValidElement(child)
    ? cloneElement(child as ReactElement<Record<string, unknown>>, { id, "aria-invalid": error ? true : undefined, "aria-describedby": described, "aria-required": required ? true : undefined })
    : child;
  return (
    <div className={"field" + (wide ? " wide" : "") + (error ? " has-error" : "")}>
      <label htmlFor={id}>{text}{required && <span className="req" aria-hidden="true"> *</span>}</label>
      {control}
      {hint && !error && <small id={`${id}-h`} className="hint">{hint}</small>}
      {error && <small id={`${id}-e`} className="err"><Icon name="alert" size={14} /> {error}</small>}
    </div>
  );
}

export function PasswordField({ label: text, value, onChange, hint, required, autoComplete, minLength, wide }: {
  label: string; value: string; onChange: (v: string) => void; hint?: string; required?: boolean; autoComplete?: string; minLength?: number; wide?: boolean;
}) {
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <div className={"field" + (wide ? " wide" : "")}>
      <label htmlFor={id}>{text}{required && <span className="req" aria-hidden="true"> *</span>}</label>
      <div className="pw">
        <input id={id} type={shown ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete}
          minLength={minLength} aria-required={required ? true : undefined} aria-describedby={hint ? `${id}-h` : undefined} />
        <button type="button" className="icon-btn" onClick={() => setShown(!shown)} aria-label={shown ? "Hide password" : "Show password"} aria-pressed={shown}><Icon name={shown ? "eyeoff" : "eye"} /></button>
      </div>
      {hint && <small id={`${id}-h`} className="hint">{hint}</small>}
    </div>
  );
}

export function EmptyState({ icon = "inbox", title, text, action }: { icon?: string; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <div className="ico"><Icon name={icon} size={26} /></div>
      <strong>{title}</strong>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

export function Skeleton({ h = 16, w = "100%" }: { h?: number; w?: string | number }) {
  return <span className="skeleton" style={{ height: h, width: w }} aria-hidden="true" />;
}
