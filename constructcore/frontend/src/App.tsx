import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth";
import Layout from "./Layout";
import AdminDashboard from "./pages/AdminDashboard";
import Approvals from "./pages/Approvals";
import Attendance from "./pages/Attendance";
import Audit from "./pages/Audit";
import Budget from "./pages/Budget";
import ClientDetail from "./pages/ClientDetail";
import Clients from "./pages/Clients";
import CostPerformance from "./pages/CostPerformance";
import Dashboard from "./pages/Dashboard";
import DirectorDashboard from "./pages/DirectorDashboard";
import Expenses from "./pages/Expenses";
import FinanceDashboard from "./pages/FinanceDashboard";
import Inventory from "./pages/Inventory";
import LogForm from "./pages/LogForm";
import LogReview from "./pages/LogReview";
import Login from "./pages/Login";
import MasterData from "./pages/MasterData";
import MyLogs from "./pages/MyLogs";
import MyTasks from "./pages/MyTasks";
import PODetail from "./pages/PODetail";
import ProcurementDashboard from "./pages/ProcurementDashboard";
import ProjectDetail from "./pages/ProjectDetail";
import ProjectNew from "./pages/ProjectNew";
import Projects from "./pages/Projects";
import PurchaseOrders from "./pages/PurchaseOrders";
import Rates from "./pages/Rates";
import Receipts from "./pages/Receipts";
import Reports from "./pages/Reports";
import Settings from "./pages/Settings";
import Suppliers from "./pages/Suppliers";
import SupervisorDashboard from "./pages/SupervisorDashboard";
import TaskDetail from "./pages/TaskDetail";
import UserProfile from "./pages/UserProfile";
import Users from "./pages/Users";
import ClientPayments from "./pages/ClientPayments";
import Help from "./pages/Help";
import VariationOrders from "./pages/VariationOrders";

export default function App() {
  const { user, loading } = useAuth();
  if (loading) return <div className="center">Loading…</div>;
  if (!user) return <Login />;
  const r = user.role;
  const is = (...roles: string[]) => roles.includes(r);
  const home = { admin: <AdminDashboard />, director: <DirectorDashboard />, project_manager: <Dashboard />, site_supervisor: <SupervisorDashboard />, procurement: <ProcurementDashboard />, finance: <FinanceDashboard /> }[r];
  return (
    <Layout>
      <Routes>
        <Route path="/" element={home} />
        {!is("admin") && <Route path="/projects" element={<Projects />} />}
        {is("project_manager") && <Route path="/projects/new" element={<ProjectNew />} />}
        {!is("admin") && <Route path="/projects/:id" element={<ProjectDetail />} />}
        {is("project_manager", "director", "finance") && <Route path="/clients" element={<Clients />} />}
        {is("project_manager", "director", "finance") && <Route path="/clients/:id" element={<ClientDetail />} />}

        {is("site_supervisor") && <Route path="/my-tasks" element={<MyTasks />} />}
        {is("site_supervisor") && <Route path="/my-logs" element={<MyLogs />} />}
        {is("site_supervisor") && <Route path="/logs/new" element={<LogForm />} />}
        {is("site_supervisor") && <Route path="/receipts" element={<Receipts />} />}
        {is("site_supervisor", "project_manager") && <Route path="/attendance" element={<Attendance />} />}
        {is("project_manager") && <Route path="/logs/review" element={<LogReview />} />}
        {is("project_manager", "site_supervisor", "director") && <Route path="/tasks/:id" element={<TaskDetail />} />}

        {is("procurement", "project_manager", "finance", "director") && <Route path="/suppliers" element={<Suppliers />} />}
        {is("procurement", "project_manager", "finance") && <Route path="/purchase-orders" element={<PurchaseOrders />} />}
        {is("procurement", "project_manager", "finance") && <Route path="/purchase-orders/:id" element={<PODetail />} />}
        {is("procurement", "project_manager", "finance", "site_supervisor", "director") && <Route path="/inventory" element={<Inventory />} />}
        {is("procurement", "project_manager", "finance", "director") && <Route path="/rates" element={<Rates />} />}

        {is("finance", "project_manager", "director") && <Route path="/budget" element={<Budget />} />}
        {is("finance", "project_manager", "director") && <Route path="/expenses" element={<Expenses />} />}
        {is("finance", "project_manager", "director") && <Route path="/cost" element={<CostPerformance />} />}
        {is("finance", "project_manager", "director") && <Route path="/client-payments" element={<ClientPayments />} />}
        {is("project_manager", "finance", "director") && <Route path="/variation-orders" element={<VariationOrders />} />}
        {is("director", "project_manager", "finance") && <Route path="/reports" element={<Reports />} />}

        {is("admin") && <Route path="/users" element={<Users />} />}
        {is("admin") && <Route path="/users/:id" element={<UserProfile />} />}
        {is("admin") && <Route path="/approvals" element={<Approvals />} />}
        {is("admin") && <Route path="/master" element={<MasterData />} />}
        {is("admin") && <Route path="/settings" element={<Settings />} />}
        {is("admin", "director", "project_manager") && <Route path="/audit" element={<Audit />} />}
        <Route path="/help" element={<Help />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
