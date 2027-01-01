export type Role = "admin" | "director" | "project_manager" | "site_supervisor" | "procurement" | "finance";

// The signed-in user.
export interface Me { id: number; username: string; full_name: string; role: Role; is_active: boolean; email: string | null; mobile: string | null }
// A row of the user list (role = the person's own role).
export interface User {
  id: number; username: string; full_name: string; role: Role; is_active: boolean; email: string | null; mobile: string | null;
  approval_status: string; approval_note: string | null; last_login_at: string | null; created_at: string | null;
}
export interface UserDetail extends User {
  stats: { projects_managed: number; tasks_assigned: number; tasks_completed: number; logins: number }; recent_activity: AuditEntry[];
}
export interface ClientFile { id: number; kind: string; original_name: string; content_type: string; size_bytes: number; created_at: string }
export interface Client {
  id: number; name: string; company: string | null; cnic: string | null; mobile: string; alt_mobile: string | null; email: string | null;
  address: string; city: string; notes: string | null; created_at: string; is_archived: boolean; projects_count: number; files: ClientFile[];
}
export interface NotificationItem { id: number; kind: string; title: string; body: string | null; link: string | null; is_read: boolean; created_at: string }
export interface AdminSummary {
  totals: { users: number; active: number; deactivated: number; pending: number };
  by_role: Record<string, number>; users: User[]; pending: User[]; last_logins: User[]; recent_activity: AuditEntry[];
}
export interface Project {
  id: number; code: string; name: string; status: string; manager_id: number; is_archived: boolean;
  planned_start: string; planned_finish: string; location: string | null; description: string | null;
  project_type: string | null; priority: string | null; client_name: string | null; client_contact: string | null;
  contract_type: string | null; estimated_budget: number | null; address: string | null; city: string | null;
  area_sqft: number | null; floors: number | null; actual_start: string | null; client_id: number | null;
}
export interface Task {
  id: number; project_id: number; wbs_code: string | null; name: string; planned_start: string; planned_finish: string;
  actual_start: string | null; actual_finish: string | null; percent_complete: number; status: string;
  assigned_to_id: number | null;
}
export interface Dependency { id: number; predecessor_id: number; successor_id: number; dependency_type: string; lag_days: number }
export interface AuditEntry {
  id: number; user_id: number | null; user_name: string | null; project_id: number | null; action: string; entity: string;
  entity_id: number | null; old_value: unknown; new_value: unknown; created_at: string;
}
export interface DashboardProject {
  id: number; code: string; name: string; status: string; project_type: string | null; client_name: string | null;
  city: string | null; priority: string | null; planned_start: string; planned_finish: string;
  estimated_budget: number | null; progress: number; task_count: number; overdue_count: number;
}
export interface DashboardSummary {
  totals: { projects: number; active_projects: number; tasks: number; completed_tasks: number; overdue_tasks: number; estimated_budget_total: number };
  projects: DashboardProject[];
  overdue_tasks: { id: number; project_id: number; project_name: string; name: string; planned_finish: string; days_overdue: number; assigned_to: string | null }[];
  upcoming_tasks: { id: number; project_id: number; project_name: string; name: string; planned_start: string; assigned_to: string | null }[];
  recent_activity: AuditEntry[];
  extras?: { logs_waiting?: number; logs_flagged?: number; vo_drafts?: number };
}

// same lists as the backend (schemas.py)
export const PROJECT_TYPES = ["Residential", "Commercial", "Industrial", "Infrastructure", "Institutional", "Renovation"];
export const CONTRACT_TYPES = ["Lump sum", "Unit rate", "Cost plus", "Design and build"];
export const PRIORITIES = ["Low", "Medium", "High"];
export const STATUSES = [
  { value: "planning", label: "Planning" }, { value: "active", label: "Active" },
  { value: "on_hold", label: "On hold" }, { value: "completed", label: "Completed" },
];

const TOKEN_KEY = "cc_token";
export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t: string | null) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`/api${path}`, {
    method: options.method ?? "GET", headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = (data as { detail?: unknown }).detail;
    const msg = typeof d === "string" ? d : Array.isArray(d) ? d.map((x: { msg: string }) => x.msg).join("; ") : res.statusText;
    throw new ApiError(res.status, msg);
  }
  return data as T;
}

// Fetches a protected file (image or PDF) as a blob URL, because <img> cannot send the login token.
export async function apiBlob(path: string): Promise<string> {
  const token = getToken();
  const res = await fetch(`/api${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new ApiError(res.status, res.statusText);
  return URL.createObjectURL(await res.blob());
}

export const readAsBase64 = (file: File) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
  r.onerror = () => reject(new Error("The file could not be read"));
  r.readAsDataURL(file);
});

export const ROLE_LABEL: Record<string, string> = {
  admin: "System Administrator", director: "Director", project_manager: "Project Manager",
  site_supervisor: "Site Supervisor", procurement: "Procurement / Store Officer", finance: "Finance Officer",
};
export const ALL_ROLES: Role[] = ["admin", "director", "project_manager", "site_supervisor", "procurement", "finance"];

export const ROLE_INFO: Record<Role, string> = {
  admin: "Creates and manages accounts, approves registrations, reads the audit log. Has no access to project data.",
  director: "Sees every project and the portfolio dashboard, approves variation orders, reads reports.",
  project_manager: "Creates clients and projects, plans tasks, verifies daily logs, raises variation orders.",
  site_supervisor: "Reports daily progress and attendance for the tasks assigned, and confirms material receipt.",
  procurement: "Keeps suppliers, purchase orders, deliveries, stock and material rates.",
  finance: "Sets budgets, records expenses, follows cost performance and variation orders.",
};
