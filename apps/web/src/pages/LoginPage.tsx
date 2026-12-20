import { FormEvent, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ApiError } from "@sarap/api-client";
import { useAuth } from "../auth/AuthContext";
import { Icon } from "../ui/icons";
import { LoginScene } from "../ui/LoginScene";

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/";
  const [email, setEmail] = useState("duty@sarap.local");
  const [password, setPassword] = useState("duty123");
  const [error, setError] = useState("");

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      await login(email, password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "登录失败");
    }
  }

  return (
    <div className="login-scene">
      <LoginScene />
      <div className="login-copy">
        <span className="brand-mark">
          <Icon name="wave" />
        </span>
        <h1>SARAP</h1>
        <p>多场景 SAR 应用平台。第一版用于应急出图：在工作台一键建任务，经找数、处理、质检后发布到一张图。</p>
      </div>
      <form className="panel login-card" onSubmit={onSubmit}>
        <h2>登录</h2>
        <p className="lead">使用项目账号进入工作台。管理员、值班员与只读角色将进入对应权限的界面。</p>
        <div className="field">
          <label htmlFor="email">账号</label>
          <input id="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="username" />
        </div>
        <div className="field">
          <label htmlFor="password">密码</label>
          <input id="password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required autoComplete="current-password" />
        </div>
        {error && <p className="error">{error}</p>}
        <button className="btn block" type="submit">
          进入
        </button>
        <p className="hint mt12">演示账号：duty@sarap.local / duty123，admin@sarap.local / admin123，readonly@sarap.local / readonly123</p>
      </form>
    </div>
  );
}
