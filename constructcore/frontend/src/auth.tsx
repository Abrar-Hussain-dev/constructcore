import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api, getToken, setToken, type Me, type Role } from "./api";

// Several people can be signed in in the same browser (like switching Google accounts).
// Each account keeps its own sign-in token; the server always applies the rules of the account the token belongs to.
export interface Account { id: number; username: string; full_name: string; role: Role; token: string }

const ACC_KEY = "cc_accounts";
const read = (): Account[] => { try { return JSON.parse(localStorage.getItem(ACC_KEY) ?? "[]") as Account[]; } catch { return []; } };
const write = (a: Account[]) => localStorage.setItem(ACC_KEY, JSON.stringify(a));

interface AuthState {
  user: Me | null; loading: boolean; accounts: Account[];
  login: (username: string, password: string) => Promise<void>;     // signs in and makes this the active account
  switchTo: (id: number) => Promise<void>;
  logout: () => void;                                                // signs out the active account only
  logoutAll: () => void;
}
const Ctx = createContext<AuthState>(null!);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [accounts, setAccounts] = useState<Account[]>(read());
  const accRef = useRef(accounts);
  const save = useCallback((a: Account[]) => { accRef.current = a; setAccounts(a); write(a); }, []);

  useEffect(() => {
    if (!getToken()) { setLoading(false); return; }
    api<Me>("/auth/me").then((me) => {
      setUser(me);
      if (!accRef.current.some((a) => a.id === me.id)) save([...accRef.current, { id: me.id, username: me.username, full_name: me.full_name, role: me.role, token: getToken()! }]);
    }).catch(() => setToken(null)).finally(() => setLoading(false));
  }, [save]);

  const remember = (me: Me, token: string) => {
    const others = accRef.current.filter((a) => a.id !== me.id);
    save([...others, { id: me.id, username: me.username, full_name: me.full_name, role: me.role, token }]);
  };

  const login = async (username: string, password: string) => {
    const r = await api<{ access_token: string; user: Me }>("/auth/login", { method: "POST", body: { username, password } });
    setToken(r.access_token);
    remember(r.user, r.access_token);
    setUser(r.user);
  };

  const dropAccount = (id: number) => save(accRef.current.filter((a) => a.id !== id));

  const switchTo = async (id: number) => {
    const acc = accRef.current.find((a) => a.id === id);
    if (!acc) throw new Error("That account is not signed in here any more");
    setToken(acc.token);
    try { setUser(await api<Me>("/auth/me")); }
    catch {
      dropAccount(id);
      throw new Error(`The sign-in of ${acc.full_name} has expired. Please sign in to that account again.`);
    }
  };

  const logout = () => {
    const current = user;
    const rest = current ? accRef.current.filter((a) => a.id !== current.id) : accRef.current;
    save(rest);
    if (rest.length > 0) {
      setToken(rest[0].token);
      api<Me>("/auth/me").then(setUser).catch(() => { setToken(null); setUser(null); });
    } else { setToken(null); setUser(null); }
  };
  const logoutAll = () => { save([]); setToken(null); setUser(null); };

  return <Ctx.Provider value={{ user, loading, accounts, login, switchTo, logout, logoutAll }}>{children}</Ctx.Provider>;
}
