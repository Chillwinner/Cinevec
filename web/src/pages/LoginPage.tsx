import { FormEvent, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../AuthContext";
import { Banner, Collapse, Md3Logo } from "../components/ui";
import { useI18n } from "../i18n";

export default function LoginPage() {
  const { login, auth } = useAuth();
  const { t } = useI18n();
  const [username, setUsername] = useState(auth?.username || "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!username.trim() || !password) {
      setError(t("Please enter username and password", "请输入用户名和密码"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await login(username, password);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from && from !== "/login" ? from : "/", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Sign-in failed", "登录失败"));
      setPassword("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-scene">
      <div className="login-ambient" aria-hidden="true">
        <span className="login-orb one" />
        <span className="login-orb two" />
      </div>

      <form className="rise glass login-panel" onSubmit={onSubmit}>
        <div
          className="login-brand"
          style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12, marginBottom: 8 }}
        >
          <Md3Logo size={24} />
          <span style={{ fontSize: 14, fontWeight: 600, letterSpacing: "0.34em", color: "var(--color-ink)" }}>
            CINEVEC
          </span>
        </div>

        <h1 className="login-title" style={{ marginTop: 10, marginBottom: 6 }}>
          {t("Find that exact second.", "找回记忆里的那一秒")}
        </h1>
        <p className="login-lede" style={{ marginBottom: 24 }}>
          {t("Self-hosted multimodal cinema archive", "本机部署 · 多模态影音语义检索")}
        </p>

        {auth?.enabled ? null : (
          <div style={{ marginBottom: 14 }}>
            <Banner kind="info" title={t("Authentication disabled", "登录验证已关闭")}>
              {t("No sign-in required right now. You can enable it anytime in Settings.", "当前不必登录即可使用。可在设置中手动开启。")}
            </Banner>
          </div>
        )}

        <div className="form" style={{ gap: 6 }}>
          <input
            className="input"
            autoComplete="username"
            aria-label={t("Username", "用户名")}
            placeholder={t("Username", "用户名")}
            value={username}
            onChange={(event) => {
              setUsername(event.target.value);
              setError(null);
            }}
            style={{ padding: "12px 2px" }}
          />
          <input
            className="input"
            type="password"
            autoFocus
            autoComplete="current-password"
            aria-label={t("Password", "密码")}
            placeholder={t("Password", "密码")}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setError(null);
            }}
            style={{ padding: "12px 2px" }}
          />

          <Collapse open={Boolean(error)}>
            <p style={{ margin: "8px 0 0", fontSize: 11, color: "#fca5a5" }}>{error}</p>
          </Collapse>

          <button
            type="submit"
            className="btn primary state login-submit"
            disabled={busy || !username || !password}
            style={{ marginTop: 22 }}
          >
            {busy ? t("Verifying…", "正在验证…") : t("Enter Cinema", "进入影院")}
          </button>

          <div className="login-flow-track" aria-hidden="true">
            {busy ? <div className="flow login-flow-bar" /> : null}
          </div>
        </div>
      </form>

      <p className="login-foot fade" style={{ ["--i" as string]: 4 }}>
        {t("Self-hosted · Private instance", "本机部署 · 不对外公开")}
      </p>
    </div>
  );
}
