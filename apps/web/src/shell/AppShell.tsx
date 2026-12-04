import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { ROLE_LABEL } from "../ui/format";
import { Icon } from "../ui/icons";
import { useProject } from "./ProjectContext";

const NAV = [
  { to: "/", label: "工作台", end: true, icon: "bench" as const },
  { to: "/tasks", label: "任务", icon: "tasks" as const },
  { to: "/map", label: "一张图", icon: "map" as const },
  { to: "/briefings", label: "简报", icon: "brief" as const },
  { to: "/catalog", label: "资源", icon: "layers" as const },
  { to: "/admin", label: "管理", icon: "admin" as const, manageOnly: true },
];

export function AppShell() {
  const { user, logout, canManage } = useAuth();
  const { projects, project, setProjectId } = useProject();
  const navigate = useNavigate();
  const location = useLocation();
  const role = user?.roles[0] ?? "";
  const present = location.pathname === "/map" && new URLSearchParams(location.search).get("present") === "1";
  const mapFirst =
    location.pathname === "/" ||
    /^\/tasks\/[^/]+$/.test(location.pathname) ||
    location.pathname === "/qc" ||
    location.pathname === "/map";

  if (present) {
    return (
      <div className="present-shell">
        <Outlet />
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="topnav">
        <NavLink to="/" className="brand" end>
          <span className="brand-mark">
            <Icon name="wave" />
          </span>
          <span className="brand-text">
            <strong>SARAP</strong>
            <span>SAR 应用平台</span>
          </span>
        </NavLink>
        <nav className="nav-list" aria-label="主导航">
          {NAV.filter((item) => !item.manageOnly || canManage).map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => {
                const path = location.pathname;
                const onBrief = item.to === "/briefings" && path.startsWith("/briefing");
                const onAdmin = item.to === "/admin" && (path === "/projects" || path === "/scenes");
                const onCatalog = item.to === "/catalog" && path.startsWith("/catalog");
                return `nav-item${isActive || onBrief || onAdmin || onCatalog ? " active" : ""}`;
              }}
            >
              <Icon name={item.icon} />
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="topnav-side">
          <label className="project-switch">
            <select value={project?.id ?? ""} onChange={(event) => setProjectId(event.target.value)} aria-label="当前项目">
              {projects.length === 0 && <option value="">暂无项目</option>}
              {projects.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <div className="user-chip">
            <span className="avatar">{(user?.name || "用").slice(0, 1)}</span>
            <span className="user-meta">
              <strong>{user?.name}</strong>
              <span>{ROLE_LABEL[role] ?? role}</span>
            </span>
          </div>
          <button
            className="btn sm ghost"
            type="button"
            onClick={() => {
              logout();
              navigate("/login");
            }}
          >
            退出
          </button>
        </div>
      </header>
      <div className={mapFirst ? "content map-first" : "content"}>
        <Outlet />
      </div>
    </div>
  );
}
