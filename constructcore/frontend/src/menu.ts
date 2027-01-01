import type { Role } from "./api";

export interface MenuItem { label: string; path: string; icon: string; roles: Role[]; group: string; soon?: string; badge?: "approvals" }

const ALL: Role[] = ["admin", "director", "project_manager", "site_supervisor", "procurement", "finance"];

// Mirrors the role/permission matrix in the proposal. "soon" = module planned for a later week (shown but disabled).
export const MENU: MenuItem[] = [
  { label: "Dashboard", path: "/", icon: "dashboard", group: "Workspace", roles: ALL },
  { label: "Projects", path: "/projects", icon: "projects", group: "Workspace", roles: ["director", "project_manager", "site_supervisor", "procurement", "finance"] },
  { label: "Clients", path: "/clients", icon: "building", group: "Workspace", roles: ["director", "project_manager", "finance"] },

  { label: "My tasks", path: "/my-tasks", icon: "progress", group: "Site operations", roles: ["site_supervisor"] },
  { label: "My daily logs", path: "/my-logs", icon: "file", group: "Site operations", roles: ["site_supervisor"] },
  { label: "Attendance", path: "/attendance", icon: "workforce", group: "Site operations", roles: ["site_supervisor", "project_manager"] },
  { label: "Material receipts", path: "/receipts", icon: "procurement", group: "Site operations", roles: ["site_supervisor"] },
  { label: "Daily log review", path: "/logs/review", icon: "checkcircle", group: "Site operations", roles: ["project_manager"] },

  { label: "Suppliers", path: "/suppliers", icon: "building", group: "Procurement and stock", roles: ["procurement", "project_manager", "finance", "director"] },
  { label: "Purchase orders", path: "/purchase-orders", icon: "procurement", group: "Procurement and stock", roles: ["procurement", "project_manager", "finance"] },
  { label: "Inventory", path: "/inventory", icon: "inbox", group: "Procurement and stock", roles: ["procurement", "project_manager", "finance", "site_supervisor", "director"] },
  { label: "Material rates", path: "/rates", icon: "coins", group: "Procurement and stock", roles: ["procurement", "project_manager", "finance", "director"] },

  { label: "Budget", path: "/budget", icon: "budget", group: "Finance", roles: ["finance", "project_manager", "director"] },
  { label: "Expenses", path: "/expenses", icon: "coins", group: "Finance", roles: ["finance", "project_manager", "director"] },
  { label: "Cost performance", path: "/cost", icon: "progress", group: "Finance", roles: ["finance", "project_manager", "director"] },
  { label: "Client payments", path: "/client-payments", icon: "coins", group: "Finance", roles: ["finance", "project_manager", "director"] },
  { label: "Variation orders", path: "/variation-orders", icon: "edit", group: "Finance", roles: ["project_manager", "finance", "director"] },
  { label: "Reports", path: "/reports", icon: "file", group: "Finance", roles: ["director", "project_manager", "finance"] },

  { label: "Guide", path: "/help", icon: "file", group: "Help", roles: ALL },
  { label: "AI Risk Center", path: "#", icon: "ai", group: "Intelligence", roles: ["director", "project_manager"], soon: "Soon" },

  { label: "Users", path: "/users", icon: "users", group: "Administration", roles: ["admin"] },
  { label: "Approvals", path: "/approvals", icon: "checkcircle", group: "Administration", roles: ["admin"], badge: "approvals" },
  { label: "Master data", path: "/master", icon: "inbox", group: "Administration", roles: ["admin"] },
  { label: "Company settings", path: "/settings", icon: "edit", group: "Administration", roles: ["admin"] },
  { label: "Audit Log", path: "/audit", icon: "audit", group: "Administration", roles: ["admin", "director", "project_manager"] },
];
