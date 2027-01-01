import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { api, ROLE_LABEL, type NotificationItem } from "./api";
import { useAuth } from "./auth";
import AddAccount from "./components/AddAccount";
import Avatar from "./components/Avatar";
import { useUi } from "./components/Feedback";
import Icon from "./components/Icons";
import { Logo, LogoMark } from "./components/Logo";
import Popover from "./components/Popover";
import { MENU } from "./menu";
import { fmtDateTime } from "./format";

export { ROLE_LABEL };

export default function Layout({ children }: { children: ReactNode }) {
  const { user, accounts, logout, logoutAll, switchTo } = useAuth();
  const { toast } = useUi();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [unread, setUnread] = useState(0);
  const [notes, setNotes] = useState<NotificationItem[]>([]);
  const [pending, setPending] = useState(0);
  const loc = useLocation();
  const role = user?.role;
  const roleRef = useRef(role);
  roleRef.current = role;

  useEffect(() => { setOpen(false); }, [loc.pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const n = await api<{ unread: number; items: NotificationItem[] }>("/notifications");
      setUnread(n.unread); setNotes(n.items);
      if (roleRef.current === "admin") setPending((await api<unknown[]>("/approvals")).length);
      else setPending(0);
    } catch { /* the bell is a convenience; ignore network errors */ }
  }, []);
  useEffect(() => {
    refresh();
    const t = window.setInterval(refresh, 30000);
    return () => window.clearInterval(t);
  }, [refresh, loc.pathname, role]);

  // A table that scrolls sideways must be reachable with the keyboard.
  useEffect(() => {
    const mark = () => document.querySelectorAll<HTMLElement>(".table-wrap").forEach((el) => {
      if (el.scrollWidth > el.clientWidth + 1) { el.tabIndex = 0; el.setAttribute("role", "region"); el.setAttribute("aria-label", "Table, scroll sideways to see all columns"); }
      else { el.removeAttribute("tabindex"); el.removeAttribute("role"); el.removeAttribute("aria-label"); }
    });
    mark();
    const mo = new MutationObserver(mark);
    mo.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", mark);
    return () => { mo.disconnect(); window.removeEventListener("resize", mark); };
  }, []);

  if (!user) return null;
  const items = MENU.filter((m) => m.roles.includes(user.role));
  const groups = Array.from(new Set(items.map((m) => m.group)));
  const others = accounts.filter((a) => a.id !== user.id);

  const doSwitch = async (id: number, name: string, close: () => void) => {
    close();
    try { await switchTo(id); toast("success", `You are now signed in as ${name}.`); nav("/"); }
    catch (e) { toast("error", (e as Error).message); setAdding(true); }
  };
  const openNote = async (n: NotificationItem, close: () => void) => {
    close();
    if (!n.is_read) { await api(`/notifications/${n.id}/read`, { method: "POST" }).catch(() => undefined); refresh(); }
    if (n.link) nav(n.link);
  };
  const readAll = async () => { await api("/notifications/read-all", { method: "POST" }).catch(() => undefined); refresh(); };

  return (
    <div className="shell">
      <a href="#main" className="skip">Skip to main content</a>
      <aside className={"sidebar" + (open ? " open" : "")} aria-label="Main navigation">
        <Link to="/" className="logo-link" aria-label="ConstructCore, go to the home page"><Logo /></Link>
        <nav>
          {groups.map((g) => (
            <div className="navgroup" key={g}>
              <small>{g}</small>
              {items.filter((m) => m.group === g).map((m) =>
                m.soon ? (
                  <span key={m.label} className="nav soon" aria-disabled="true" title="Coming in a later week"><Icon name={m.icon} />{m.label}<em>{m.soon}</em></span>
                ) : (
                  <NavLink key={m.label} to={m.path} end={m.path === "/"} className={({ isActive }) => "nav" + (isActive ? " active" : "")}>
                    <Icon name={m.icon} />{m.label}
                    {m.badge === "approvals" && pending > 0 && <em className="hot" aria-label={`${pending} waiting`}>{pending}</em>}
                  </NavLink>
                )
              )}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">ConstructCore · FYP prototype</div>
      </aside>
      <div className={"scrim" + (open ? " show" : "")} onClick={() => setOpen(false)} aria-hidden="true" />
      <div className="main">
        <header className="topbar">
          <button className="icon-btn burger" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open}><Icon name="menu" size={22} /></button>
          <Link to="/" className="brand-mobile" aria-label="ConstructCore, go to the home page"><LogoMark size={30} /></Link>
          <div className="topbar-right">
            <Popover label={unread ? `Notifications, ${unread} unread` : "Notifications"} badge={unread} button={<Icon name="bell" size={20} />}>
              {(close) => (
                <div className="notes">
                  <div className="notes-head"><strong>Notifications</strong>{unread > 0 && <button className="link" onClick={readAll}>Mark all as read</button>}</div>
                  {notes.length === 0 ? <p className="muted" style={{ padding: "18px 16px", margin: 0 }}>Nothing new. Alerts will appear here.</p> : (
                    <ul>{notes.map((n) => (
                      <li key={n.id}><button className={"note" + (n.is_read ? "" : " unread")} onClick={() => openNote(n, close)}>
                        <strong>{n.title}</strong>{n.body && <span>{n.body}</span>}<small>{fmtDateTime(n.created_at)}</small></button></li>
                    ))}</ul>
                  )}
                </div>
              )}
            </Popover>
            <Popover label="Switch account" button={<><Icon name="switch" size={17} /><span className="pop-text">Switch</span>{others.length > 0 && <span className="pop-n" aria-hidden="true">{accounts.length}</span>}</>}>
              {(close) => (
                <div className="switch-menu">
                  <p className="switch-title">Signed-in accounts</p>
                  <div className="acct current"><Avatar name={user.full_name} size={34} /><span className="grow"><strong>{user.full_name}</strong><small>{ROLE_LABEL[user.role]}</small></span><em>Current</em></div>
                  {others.map((a) => (
                    <button key={a.id} className="acct" onClick={() => doSwitch(a.id, a.full_name, close)} aria-label={`Switch to ${a.full_name}, ${ROLE_LABEL[a.role]}`}>
                      <Avatar name={a.full_name} size={34} /><span className="grow"><strong>{a.full_name}</strong><small>{ROLE_LABEL[a.role]}</small></span><Icon name="chevron" size={16} />
                    </button>
                  ))}
                  <button className="acct add" onClick={() => { close(); setAdding(true); }}><span className="plus"><Icon name="plus" size={18} /></span><span className="grow"><strong>Add another account</strong><small>Sign in as someone else, for example a Project Manager</small></span></button>
                  {others.length > 0 && <button className="switch-out" onClick={() => { close(); logoutAll(); }}>Sign out of all accounts</button>}
                </div>
              )}
            </Popover>
            <div className="whoami"><strong>{user.full_name}</strong><span>{ROLE_LABEL[user.role]}</span></div>
            <Avatar name={user.full_name} />
            <button className="btn secondary" onClick={() => { logout(); nav("/"); }}><Icon name="logout" size={16} /><span className="pop-text">Sign out</span></button>
          </div>
        </header>
        <main className="content" id="main" tabIndex={-1}>{children}</main>
      </div>
      {adding && <AddAccount onClose={() => setAdding(false)} onDone={() => { setAdding(false); toast("success", "Signed in. You can switch back from the Switch menu."); nav("/"); }} />}
    </div>
  );
}
