import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { motion } from "motion/react";
import {
  Check,
  CloudArrowDown,
  FilmStrip,
  FolderOpen,
  GearSix,
  ImageSquare,
  LinkSimple,
  MagnifyingGlass,
  Play,
  QrCode,
  Robot,
  SignOut,
  SpinnerGap,
  Stop,
  X,
} from "@phosphor-icons/react";
import { api } from "../api";
import { useI18n } from "../i18n";
import { usePrivacy } from "../PrivacyContext";
import CinemaSelect from "../components/CinemaSelect";
import { Banner, Empty, PageHead, Portal } from "../components/ui";
import { formatDuration } from "../utils/formatDuration";
import type { InstalledPlugin, PluginCandidate, PluginConfigField, PluginRun } from "../types";

type ChatEntry = {
  id: string;
  title: string;
  username?: string;
  kind?: string;
  unread?: number;
  platform?: string;
  media_count?: number;
  photo_count?: number;
  video_count?: number;
};

type AuthState = {
  authenticated: boolean;
  account?: string;
  qr_data_url?: string;
  need_code?: boolean;
  need_2fa?: boolean;
  phone_code_hash?: string;
  message?: string;
};

function fmtBytes(n?: number | null) {
  if (!n || n <= 0) return "";
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export default function PluginWorkspacePage() {
  const { pluginId = "" } = useParams();
  const { t } = useI18n();
  const { vaultUnlocked } = usePrivacy();

  const [plugin, setPlugin] = useState<InstalledPlugin | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Collector workspace state
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [qrRunId, setQrRunId] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<"qr" | "phone">("qr");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [password2fa, setPassword2fa] = useState("");
  const [proxyOpen, setProxyOpen] = useState(false);
  const [proxyDraft, setProxyDraft] = useState("");

  const [chats, setChats] = useState<ChatEntry[]>([]);
  const [chatsRefreshing, setChatsRefreshing] = useState(false);
  const [chatFilter, setChatFilter] = useState("");
  const [selectedChat, setSelectedChat] = useState<ChatEntry | null>(null);
  const [mediaFilter, setMediaFilter] = useState<"all" | "video" | "image">("all");
  const [syncDays, setSyncDays] = useState<number>(7);
  const [linksInput, setLinksInput] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [exportDir, setExportDir] = useState("");

  // Archive workspace state (offline WeChat & QQ plugins)
  const [archivePlatform, setArchivePlatform] = useState<"wechat" | "qq">("wechat");
  const [archiveDirs, setArchiveDirs] = useState<{ wechat: string; qq: string }>({ wechat: "", qq: "" });
  const [archiveSessionCache, setArchiveSessionCache] = useState<Record<"wechat" | "qq", ChatEntry[]>>({
    wechat: [],
    qq: [],
  });
  const [archiveLoadedPlatforms, setArchiveLoadedPlatforms] = useState<Record<"wechat" | "qq", boolean>>({
    wechat: false,
    qq: false,
  });
  const [archiveSwitching, setArchiveSwitching] = useState(false);
  const [archivePicking, setArchivePicking] = useState(false);
  const [archiveScanning, setArchiveScanning] = useState(false);
  const [archiveDays, setArchiveDays] = useState<number>(0);
  const currentArchiveDir = archiveDirs[archivePlatform] || "";

  // Pure in-memory per-chat preview cache (lives ONLY in React state; vanishes completely on page refresh!)
  const [chatCache, setChatCache] = useState<Record<string, { candidates: PluginCandidate[]; nextOffsetId: number }>>({});
  const [browseRun, setBrowseRun] = useState<{ id: string; chatId: string; append: boolean } | null>(null);
  const [pickedRefs, setPickedRefs] = useState<string[]>([]);

  const currentChatKey = selectedChat ? `${selectedChat.id}::${mediaFilter}` : "";
  const candidates = (currentChatKey && chatCache[currentChatKey]?.candidates) || [];
  const nextOffsetId = (currentChatKey && chatCache[currentChatKey]?.nextOffsetId) || 0;
  const candidatesLoading = Boolean(browseRun && browseRun.chatId === currentChatKey);

  const [activeRun, setActiveRun] = useState<PluginRun | null>(null);
  const [runs, setRuns] = useState<PluginRun[]>([]);
  const [daemonBusy, setDaemonBusy] = useState(false);

  // Advanced Settings drawer
  const [advOpen, setAdvOpen] = useState(false);
  const [cfgDraft, setCfgDraft] = useState<Record<string, unknown>>({});
  const [cfgBusy, setCfgBusy] = useState(false);

  const loadPlugin = useCallback(async () => {
    if (!pluginId) return;
    setLoading(true);
    setError(null);
    try {
      const p = await api.getInstalledPlugin(pluginId);
      setPlugin(p);
      setCfgDraft(p.config || {});
      setProxyDraft(String(p.config?.proxy_url || ""));
      const runList = await api.pluginRuns(pluginId, 10).catch(() => ({ items: [] }));
      setRuns(runList.items || []);
      const running = (runList.items || []).find((r) => r.status === "running");
      if (running) setActiveRun(running);

      if (p.workspace === "archive" && p.enabled) {
        try {
          const sc = await api.runPluginAction(pluginId, "scan_source", { platform: "wechat" }, false);
          const data = (sc.data || {}) as {
            root_dir?: string;
            saved_dirs?: { wechat?: string; qq?: string };
            sessions?: ChatEntry[];
          };
          const saved = {
            wechat: data.saved_dirs?.wechat || (data.root_dir || ""),
            qq: data.saved_dirs?.qq || "",
          };
          setArchiveDirs(saved);
          const list = data.sessions || [];
          setArchiveSessionCache((prev) => ({ ...prev, wechat: list }));
          setArchiveLoadedPlatforms((prev) => ({ ...prev, wechat: true }));
          setChats(list);
          if (list.length > 0) setSelectedChat((cur) => cur || list[0]);
        } catch {
          // First time opening before any directory is selected
        }
      }

      if (p.workspace === "collector" && p.enabled) {
        try {
          const st = await api.runPluginAction(pluginId, "auth_status", {}, false);
          const data = (st.data || {}) as AuthState;
          setAuth(data);
          if (data.authenticated) {
            try {
              const ch = await api.runPluginAction(pluginId, "list_chats", { force_refresh: false }, false);
              const list = ((ch.data as { chats?: ChatEntry[] })?.chats || []) as ChatEntry[];
              setChats(list);
              if (list.length > 0) setSelectedChat((cur) => cur || list[0]);
            } catch (chatErr) {
              const msg = chatErr instanceof Error ? chatErr.message : "";
              if (msg.includes("AUTH_KEY_UNREGISTERED")) {
                setAuth({ authenticated: false, message: t("Session expired, please scan QR again.", "登录态已失效，请重新扫码。") });
              } else {
                setError(msg || t("Failed to load chats, click Refresh to retry.", "拉取群列表失败，请点刷新重试。"));
              }
            }
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : t("Failed to check login status", "检查登录状态失败"));
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Plugin not found", "插件不存在或已卸载"));
      setPlugin(null);
    } finally {
      setLoading(false);
    }
  }, [pluginId, t]);

  useEffect(() => {
    void loadPlugin();
  }, [loadPlugin]);

  // Poll active background run
  useEffect(() => {
    if (!activeRun || activeRun.status !== "running") return;
    const timer = window.setInterval(() => {
      void api
        .pluginRun(activeRun.id)
        .then((r) => {
          setActiveRun(r);
          if (r.status !== "running") {
            void api.pluginRuns(pluginId, 10).then((res) => setRuns(res.items || [])).catch(() => undefined);
          }
        })
        .catch(() => undefined);
    }, 1200);
    return () => window.clearInterval(timer);
  }, [activeRun, pluginId]);

  const filteredChats = useMemo(() => {
    const q = chatFilter.trim().toLowerCase();
    if (!q) return chats;
    return chats.filter(
      (c) => c.title.toLowerCase().includes(q) || (c.username || "").toLowerCase().includes(q),
    );
  }, [chats, chatFilter]);

  async function saveProxyIfChanged() {
    if (!plugin) return;
    const trimmed = proxyDraft.trim();
    if (trimmed !== String(plugin.config?.proxy_url || "")) {
      const updated = await api.patchPlugin(plugin.id, { config: { proxy_url: trimmed } });
      setPlugin(updated);
      setCfgDraft(updated.config || {});
    }
  }

  // Poll live QR login background run (keeps MTProto connection alive + handles DC migration automatically)
  useEffect(() => {
    if (!qrRunId) return;
    const timer = window.setInterval(() => {
      void api
        .pluginRun(qrRunId)
        .then((r) => {
          if (r.result) {
            const data = r.result as unknown as AuthState;
            setAuth(data);
            if (data.authenticated) {
              setQrRunId(null);
              setAuthBusy(false);
              setNotice(t("Account connected!", "账号已连接！"));
              void loadPlugin();
              return;
            }
            if (data.need_2fa) {
              setQrRunId(null);
              setAuthBusy(false);
              return;
            }
          }
          if (r.status === "failed") {
            setQrRunId(null);
            setAuthBusy(false);
            setError(r.step || t("QR login failed", "扫码登录失败"));
          } else if (r.status === "completed") {
            setQrRunId(null);
            setAuthBusy(false);
          }
        })
        .catch(() => undefined);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [qrRunId, loadPlugin, t]);

  async function handleStartQrLogin() {
    if (!plugin || authBusy) return;
    setAuthBusy(true);
    setError(null);
    setAuth({ authenticated: false, message: t("Connecting to Telegram...", "正在连接 Telegram 生成二维码...") });
    try {
      await saveProxyIfChanged();
      const run = (await api.runPluginAction(plugin.id, "auth_qr_login", {}, true)) as unknown as PluginRun;
      setQrRunId(run.id);
    } catch (err) {
      setAuthBusy(false);
      setError(err instanceof Error ? err.message : t("Failed to start QR login", "生成二维码失败"));
    }
  }

  async function handleSubmitQr2FA(e: FormEvent) {
    e.preventDefault();
    if (!plugin || !password2fa || authBusy) return;
    setAuthBusy(true);
    setError(null);
    try {
      const res = await api.runPluginAction(plugin.id, "auth_2fa_verify", { password: password2fa }, false);
      const data = (res.data || {}) as AuthState;
      setAuth(data);
      setPassword2fa("");
      if (data.authenticated) {
        setNotice(t("Account connected!", "账号已连接！"));
        void loadPlugin();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("2FA verification failed", "两步验证失败"));
    } finally {
      setAuthBusy(false);
    }
  }

  async function handlePhoneLogin(e: FormEvent) {
    e.preventDefault();
    if (!plugin || authBusy) return;
    setAuthBusy(true);
    setError(null);
    try {
      await saveProxyIfChanged();
      if (!auth?.need_code && !auth?.need_2fa) {
        const res = await api.runPluginAction(plugin.id, "auth_phone_send", { phone: phone.trim() }, false);
        setAuth((res.data || { authenticated: false, need_code: true }) as AuthState);
      } else {
        const res = await api.runPluginAction(
          plugin.id,
          "auth_phone_verify",
          {
            phone: phone.trim(),
            code: code.trim(),
            password: password2fa,
            phone_code_hash: auth?.phone_code_hash || "",
          },
          false,
        );
        const data = (res.data || {}) as AuthState;
        setAuth(data);
        if (data.authenticated) {
          setNotice(t("Account connected!", "账号已连接！"));
          void loadPlugin();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Login failed", "登录失败"));
    } finally {
      setAuthBusy(false);
    }
  }

  // Poll streaming candidate list run every 350ms, writing strictly into browseRun.chatId cache so switching chats NEVER leaks!
  useEffect(() => {
    if (!browseRun) return;
    const { id: runId, chatId: targetKey, append } = browseRun;
    const timer = window.setInterval(() => {
      void api
        .pluginRun(runId)
        .then((r) => {
          if (r.result) {
            const data = r.result as unknown as {
              candidates?: PluginCandidate[];
              next_offset_id?: number;
              next_offset?: number;
            };
            const list = data.candidates || [];
            const nextOff = Number(data.next_offset_id ?? data.next_offset ?? 0);
            setChatCache((prev) => {
              const existing = prev[targetKey]?.candidates || [];
              let merged = list;
              if (append) {
                const byRef = new Map(existing.map((c) => [c.ref_id, c]));
                for (const item of list) byRef.set(item.ref_id, item);
                merged = Array.from(byRef.values());
              }
              return { ...prev, [targetKey]: { candidates: merged, nextOffsetId: nextOff } };
            });
          }
          if (r.status === "completed" || r.status === "failed") {
            setBrowseRun((cur) => (cur && cur.id === runId ? null : cur));
            if (r.status === "failed") {
              const msg = r.step || t("Failed to list media", "拉取媒体列表失败");
              if (msg.includes("AUTH_KEY_UNREGISTERED")) {
                setAuth({ authenticated: false, message: t("Session expired, please scan QR again.", "登录态已失效，请重新扫码。") });
              } else {
                setError(msg);
              }
            } else if (!append && (!r.result || !((r.result as { candidates?: unknown[] }).candidates?.length))) {
              setNotice(t("No photos or videos found in recent 500 messages of this chat.", "该群最近 500 条消息中未发现图片或视频。"));
            }
          }
        })
        .catch(() => undefined);
    }, 350);
    return () => window.clearInterval(timer);
  }, [browseRun, t]);

  async function handleRefreshChats() {
    if (!plugin || chatsRefreshing) return;
    setChatsRefreshing(true);
    setError(null);
    try {
      const ch = await api.runPluginAction(plugin.id, "list_chats", { force_refresh: true }, false);
      const list = ((ch.data as { chats?: ChatEntry[] })?.chats || []) as ChatEntry[];
      setChats(list);
      if (list.length > 0 && !selectedChat) setSelectedChat(list[0]);
      setNotice(t(`Refreshed ${list.length} chats.`, `已刷新 ${list.length} 个群组/频道。`));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to refresh chats", "刷新群组失败"));
    } finally {
      setChatsRefreshing(false);
    }
  }

  async function scanArchiveDir(platform: "wechat" | "qq", dirPath: string) {
    if (!plugin || !dirPath.trim() || archiveScanning) return;
    setArchiveScanning(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.runPluginAction(
        plugin.id,
        "scan_source",
        { root_dir: dirPath.trim(), platform, source_mode: platform },
        false,
      );
      const data = (res.data || {}) as {
        root_dir?: string;
        saved_dirs?: { wechat?: string; qq?: string };
        sessions?: ChatEntry[];
      };
      if (data.saved_dirs) {
        setArchiveDirs({
          wechat: data.saved_dirs.wechat || "",
          qq: data.saved_dirs.qq || "",
        });
      } else if (data.root_dir) {
        setArchiveDirs((prev) => ({ ...prev, [platform]: data.root_dir || prev[platform] }));
      }
      const list = data.sessions || [];
      setArchiveSessionCache((prev) => ({ ...prev, [platform]: list }));
      setArchiveLoadedPlatforms((prev) => ({ ...prev, [platform]: true }));
      setChats(list);
      setChatCache({});
      setPickedRefs([]);
      setSelectedChat(list[0] || null);
      setNotice(
        list.length > 0
          ? t(`Found ${list.length} chat session(s) with media.`, `扫描完成，发现 ${list.length} 个包含媒体的会话/目录。`)
          : t("No photos or videos found in this directory.", "该目录下未发现可导入的图片或视频。"),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to scan directory", "扫描目录失败"));
    } finally {
      setArchiveScanning(false);
    }
  }

  async function handleSwitchArchivePlatform(nextPlatform: "wechat" | "qq") {
    if (!plugin || nextPlatform === archivePlatform) return;
    const prevPlatform = archivePlatform;
    setArchiveSessionCache((prev) => ({ ...prev, [prevPlatform]: chats }));
    setArchivePlatform(nextPlatform);
    setError(null);
    setNotice(null);
    setPickedRefs([]);

    const hasCached = archiveLoadedPlatforms[nextPlatform];
    if (hasCached) {
      const cached = archiveSessionCache[nextPlatform] || [];
      setChats(cached);
      setSelectedChat(cached[0] || null);
    } else {
      setArchiveSwitching(true);
    }

    try {
      const sc = await api.runPluginAction(plugin.id, "scan_source", { platform: nextPlatform }, false);
      const data = (sc.data || {}) as {
        root_dir?: string;
        saved_dirs?: { wechat?: string; qq?: string };
        sessions?: ChatEntry[];
      };
      if (data.saved_dirs) {
        setArchiveDirs({
          wechat: data.saved_dirs.wechat || "",
          qq: data.saved_dirs.qq || "",
        });
      }
      const list = data.sessions || [];
      setArchiveSessionCache((prev) => ({ ...prev, [nextPlatform]: list }));
      setArchiveLoadedPlatforms((prev) => ({ ...prev, [nextPlatform]: true }));
      setChats(list);
      setSelectedChat((cur) => {
        if (cur && list.some((c) => c.id === cur.id)) return cur;
        return list[0] || null;
      });
    } catch {
      if (!hasCached) {
        setArchiveSessionCache((prev) => ({ ...prev, [nextPlatform]: [] }));
        setArchiveLoadedPlatforms((prev) => ({ ...prev, [nextPlatform]: true }));
        setChats([]);
        setSelectedChat(null);
      }
    } finally {
      setArchiveSwitching(false);
    }
  }

  async function handlePickArchiveDirectory() {
    if (!plugin || archivePicking || archiveScanning) return;
    setArchivePicking(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.runPluginAction(
        plugin.id,
        "pick_directory",
        { platform: archivePlatform, initial_dir: currentArchiveDir },
        false,
      );
      const data = (res.data || {}) as {
        picked?: boolean;
        path?: string;
        saved_dirs?: { wechat?: string; qq?: string };
      };
      if (data.saved_dirs) {
        setArchiveDirs({
          wechat: data.saved_dirs.wechat || "",
          qq: data.saved_dirs.qq || "",
        });
      }
      if (data.picked && data.path) {
        setArchiveDirs((prev) => ({ ...prev, [archivePlatform]: data.path! }));
        setArchivePicking(false);
        await scanArchiveDir(archivePlatform, data.path);
        return;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to open folder picker", "打开系统文件夹选择器失败"));
    } finally {
      setArchivePicking(false);
    }
  }

  async function handleBrowseArchiveCandidates(append = false) {
    if (!plugin || !selectedChat || candidatesLoading) return;
    const targetKey = `${selectedChat.id}::${mediaFilter}`;
    setError(null);
    if (!append) {
      setPickedRefs([]);
      setChatCache((prev) => ({ ...prev, [targetKey]: { candidates: [], nextOffsetId: 0 } }));
    }
    try {
      const run = (await api.runPluginAction(
        plugin.id,
        "list_media",
        {
          platform: archivePlatform,
          session_id: selectedChat.id,
          media_type: mediaFilter,
          limit: 36,
          offset: append ? nextOffsetId : 0,
        },
        true,
      )) as unknown as PluginRun;
      setBrowseRun({ id: run.id, chatId: targetKey, append });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to list media", "拉取媒体列表失败"));
    }
  }

  async function handleImportArchive(pickedOnly: boolean) {
    if (!plugin || !selectedChat) return;
    if (pickedOnly && pickedRefs.length === 0) return;
    setError(null);
    try {
      const payload = pickedOnly
        ? { platform: archivePlatform, session_id: selectedChat.id, ref_ids: pickedRefs, media_type: mediaFilter }
        : { platform: archivePlatform, session_id: selectedChat.id, recent_days: archiveDays, media_type: mediaFilter };
      const run = (await api.runPluginAction(plugin.id, "import_media", payload, true)) as unknown as PluginRun;
      setActiveRun(run);
      if (pickedOnly) setPickedRefs([]);
      setNotice(
        pickedOnly
          ? t(`Importing ${pickedRefs.length} selected item(s)...`, `正在导入已勾选的 ${pickedRefs.length} 条媒体...`)
          : t(`Importing media from ${selectedChat.title}...`, `正在导入「${selectedChat.title}」中的媒体...`),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to start import", "启动导入失败"));
    }
  }

  async function handleBrowseCandidates(append = false) {
    if (!plugin || !selectedChat || candidatesLoading) return;
    const targetKey = `${selectedChat.id}::${mediaFilter}`;
    setError(null);
    if (!append) {
      setPickedRefs([]);
      setChatCache((prev) => ({ ...prev, [targetKey]: { candidates: [], nextOffsetId: 0 } }));
    }
    try {
      const run = (await api.runPluginAction(
        plugin.id,
        "list_media",
        {
          chat_id: selectedChat.id,
          media_type: mediaFilter,
          limit: 24,
          offset_id: append ? nextOffsetId : 0,
        },
        true,
      )) as unknown as PluginRun;
      setBrowseRun({ id: run.id, chatId: targetKey, append });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to list media", "拉取媒体列表失败"));
    }
  }

  async function handleImportExport(e: FormEvent) {
    e.preventDefault();
    if (!plugin || !exportDir.trim()) return;
    setError(null);
    try {
      const run = (await api.runPluginAction(
        plugin.id,
        "import_export",
        { export_dir: exportDir.trim(), media_type: mediaFilter },
        true,
      )) as unknown as PluginRun;
      setActiveRun(run);
      setExportOpen(false);
      setNotice(t("Importing Telegram Desktop export folder...", "已开始导入手动导出的 Telegram 聊天记录..."));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Export import failed", "导出目录导入失败"));
    }
  }

  async function handleImportPicked() {
    if (!plugin || !selectedChat || pickedRefs.length === 0) return;
    setError(null);
    try {
      const selectedItems = candidates.filter((c) => pickedRefs.includes(c.ref_id));
      const run = (await api.runPluginAction(
        plugin.id,
        "download_import",
        {
          chat_id: selectedChat.id,
          items: selectedItems.map((c) => ({ ref_id: c.ref_id, message_id: c.message_id })),
          media_type: mediaFilter,
        },
        true,
      )) as unknown as PluginRun;
      setActiveRun(run);
      setPickedRefs([]);
      setNotice(t("Multi-threaded download & import started.", "已启动多线程高速下载并流式导入本体。"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to start import", "启动导入失败"));
    }
  }

  async function handleSyncRecent(days = syncDays) {
    if (!plugin || !selectedChat) return;
    setError(null);
    try {
      const run = (await api.runPluginAction(
        plugin.id,
        "download_import",
        { chat_id: selectedChat.id, recent_days: days, media_type: mediaFilter },
        true,
      )) as unknown as PluginRun;
      setActiveRun(run);
      setNotice(
        days > 0
          ? t(`Syncing last ${days} days from ${selectedChat.title}...`, `正在高速拉取「${selectedChat.title}」最近 ${days} 天媒体...`)
          : t(`Syncing ALL history from ${selectedChat.title}...`, `正在高速拉取「${selectedChat.title}」全部历史媒体...`),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to start sync", "启动同步失败"));
    }
  }

  async function handleDirectLinks(e: FormEvent) {
    e.preventDefault();
    if (!plugin) return;
    const links = linksInput
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (links.length === 0) return;
    setError(null);
    try {
      const run = (await api.runPluginAction(plugin.id, "download_links", { links }, true)) as unknown as PluginRun;
      setActiveRun(run);
      setLinksInput("");
      setNotice(t(`Downloading ${links.length} link(s)...`, `正在高速抓取 ${links.length} 条链接...`));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Link download failed", "链接抓取失败"));
    }
  }

  async function handleLogout() {
    if (!plugin || authBusy) return;
    setAuthBusy(true);
    setError(null);
    try {
      await api.runPluginAction(plugin.id, "auth_logout", {}, false);
      setAuth({ authenticated: false });
      setChats([]);
      setSelectedChat(null);
      setChatCache({});
      setPickedRefs([]);
      setBrowseRun(null);
      setNotice(t("Signed out of Telegram account.", "已退出 Telegram 账号。"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Logout failed", "退出账号失败"));
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleToggleDaemon() {
    if (!plugin || daemonBusy) return;
    setDaemonBusy(true);
    setError(null);
    try {
      const st = plugin.daemon.running
        ? await api.stopPluginDaemon(plugin.id)
        : await api.startPluginDaemon(plugin.id);
      setPlugin((cur) => (cur ? { ...cur, daemon: st } : cur));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Bot toggle failed", "切换后台 Bot 状态失败"));
    } finally {
      setDaemonBusy(false);
    }
  }

  async function handleToggleStoreOriginal(next: boolean) {
    if (!plugin || cfgBusy) return;
    setCfgBusy(true);
    setError(null);
    try {
      const updated = await api.patchPlugin(plugin.id, { config: { store_original: next } });
      setPlugin(updated);
      setCfgDraft(updated.config || {});
      setNotice(
        next
          ? t(
              "Store Originals enabled: full photos & videos will be saved to CineVec library.",
              "已开启「保留原文件到库」：导入时将完整保存原图与原视频到本体库中。",
            )
          : t(
              "Zero-retention mode: only covers, keyframe embeddings & source links are saved.",
              "已切换为「仅存切片与链接」：仅保存封面、关键帧向量与原链接以节省空间。",
            ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to update storage mode", "切换保存模式失败"));
    } finally {
      setCfgBusy(false);
    }
  }

  async function handleSaveConfig(e: FormEvent) {
    e.preventDefault();
    if (!plugin || cfgBusy) return;
    setCfgBusy(true);
    setError(null);
    try {
      const updated = await api.patchPlugin(plugin.id, { config: cfgDraft });
      setPlugin(updated);
      setCfgDraft(updated.config || {});
      setNotice(t("Plugin settings saved.", "插件设置已保存。"));
      setAdvOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to save settings", "保存设置失败"));
    } finally {
      setCfgBusy(false);
    }
  }

  function renderSchemaField(f: PluginConfigField) {
    if (f.key === "default_private" && !vaultUnlocked) return null;
    const val = cfgDraft[f.key] ?? f.default ?? "";
    if (f.type === "boolean") {
      return (
        <label className="check-row" key={f.key} style={{ marginBottom: 10 }}>
          <input
            type="checkbox"
            checked={Boolean(val)}
            onChange={(e) => setCfgDraft((prev) => ({ ...prev, [f.key]: e.target.checked }))}
          />
          <span>
            <strong>{f.label}</strong>
            {f.help ? <small style={{ display: "block", opacity: 0.65 }}>{f.help}</small> : null}
          </span>
        </label>
      );
    }
    return (
      <div className="field" key={f.key} style={{ marginBottom: 12 }}>
        <label>{f.label}</label>
        {f.type === "select" && f.options ? (
          <CinemaSelect
            variant="field"
            ariaLabel={f.label}
            value={String(val)}
            options={f.options.map((opt) => ({ value: opt.value, label: opt.label }))}
            onChange={(nextVal) => setCfgDraft((prev) => ({ ...prev, [f.key]: nextVal }))}
          />
        ) : f.type === "textarea" ? (
          <textarea
            className="input"
            rows={3}
            value={String(val)}
            placeholder={f.placeholder}
            onChange={(e) => setCfgDraft((prev) => ({ ...prev, [f.key]: e.target.value }))}
          />
        ) : (
          <input
            className="input"
            type={f.type === "password" ? "password" : f.type === "number" ? "number" : "text"}
            value={String(val)}
            placeholder={f.placeholder}
            onChange={(e) =>
              setCfgDraft((prev) => ({
                ...prev,
                [f.key]: f.type === "number" ? Number(e.target.value) : e.target.value,
              }))
            }
          />
        )}
        {f.help ? <p className="hint">{f.help}</p> : null}
      </div>
    );
  }

  if (loading && !plugin) {
    return (
      <div className="lib-loading">
        <SpinnerGap size={26} className="spin" />
        <span>{t("Loading plugin workspace...", "正在载入插件工作台...")}</span>
      </div>
    );
  }

  if (!plugin || !plugin.enabled) {
    return (
      <Empty
        title={t("Plugin unavailable", "该插件未安装或已停用")}
        action={
          <Link className="btn primary" to="/settings">
            {t("Open Plugin Center", "前往插件中心")}
          </Link>
        }
      >
        {error || t("Enable or reinstall this plugin in Settings → Plugin Center.", "请前往「设置 → 插件中心」启用或重新安装该插件。")}
      </Empty>
    );
  }

  const isCollector = plugin.workspace === "collector";
  const isArchive = plugin.workspace === "archive";
  const hasDaemon = plugin.capabilities.includes("daemon");
  const schemaFields = plugin.manifest.config_schema || [];
  const hasStoreOriginalOption = schemaFields.some((f) => f.key === "store_original");
  const storeOriginalEnabled = Boolean(cfgDraft.store_original ?? plugin.config?.store_original ?? false);

  return (
    <div className="plugin-workspace-page">
      <PageHead
        eyebrow={`PLUGIN · v${plugin.version}`}
        title={plugin.name}
        desc={plugin.description || t("Integrated CineVec plugin workspace", "已集成至 CineVec 本体的动态插件工作台")}
        actions={
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {isCollector && auth?.authenticated ? (
              <>
                <span className="plugin-status-pill online">
                  ● {auth.account || t("Connected", "已连接")}
                </span>
                <button
                  type="button"
                  className="btn danger"
                  disabled={authBusy}
                  onClick={() => void handleLogout()}
                  title={t("Sign out and clear local Telegram session", "退出当前 Telegram 账号并清除本地登录态")}
                >
                  <SignOut size={14} />
                  <span>{t("Sign Out", "退出账号")}</span>
                </button>
              </>
            ) : null}
            {hasDaemon ? (
              <button
                type="button"
                className={`btn${plugin.daemon.running ? " primary" : ""}`}
                disabled={daemonBusy}
                onClick={() => void handleToggleDaemon()}
                title={t("Start / stop lightweight Bot search daemon (/s /f /m)", "启停轻量 TG Bot 搜库服务（/s /f /m）")}
              >
                {plugin.daemon.running ? <Stop size={14} /> : <Robot size={14} />}
                <span>
                  {plugin.daemon.running ? t("Bot Running", "Bot 搜库运行中") : t("Start Bot Search", "开启 Bot 搜库")}
                </span>
              </button>
            ) : null}
            {isCollector ? (
              <button type="button" className="btn" onClick={() => setExportOpen(true)}>
                <CloudArrowDown size={14} />
                <span>{t("Import Export Folder", "手动导入导出记录")}</span>
              </button>
            ) : null}
            <button type="button" className="btn" onClick={() => setAdvOpen(true)}>
              <GearSix size={14} />
              <span>{t("Advanced", "高级设置")}</span>
            </button>
          </div>
        }
      />

      {error ? <Banner kind="danger" title={t("Notice", "提示")}>{error}</Banner> : null}
      {notice ? <Banner kind="info" title={t("Status", "状态")}>{notice}</Banner> : null}

      {/* Collector Workspace: Step 1 Login Wizard OR Daily 3-Block Main UI */}
      {isCollector && !auth?.authenticated ? (
        <div className="plugin-login-card">
          <div className="plugin-login-head">
            <QrCode size={22} />
            <div>
              <strong>{t("One-Time Account Sign-In", "一步登录账号（全链路复用，仅需登录一次）")}</strong>
              <p className="hint">
                {t("Sign in once to browse chats, preview thumbnails, and run built-in multi-threaded downloads.", "只需登录这一次，即可同时拉取群列表、浏览缩略图并跑满内置多线程下载。")}
              </p>
            </div>
          </div>

          <div className="plugin-login-tabs">
            <button
              type="button"
              className={`btn${authMode === "qr" ? " primary" : " ghost"}`}
              onClick={() => setAuthMode("qr")}
            >
              {t("QR Code (Recommended)", "扫码登录（推荐）")}
            </button>
            <button
              type="button"
              className={`btn${authMode === "phone" ? " primary" : " ghost"}`}
              onClick={() => setAuthMode("phone")}
            >
              {t("Phone + Code", "手机号 + 验证码")}
            </button>
          </div>

          {authMode === "qr" ? (
            <div className="plugin-qr-box">
              {auth?.need_2fa ? (
                <form className="plugin-phone-form" style={{ width: "100%" }} onSubmit={(e) => void handleSubmitQr2FA(e)}>
                  <p className="hint">{auth.message || t("Enter your Telegram 2FA password:", "请输入 Telegram 两步验证密码：")}</p>
                  <input
                    className="input"
                    type="password"
                    value={password2fa}
                    onChange={(e) => setPassword2fa(e.target.value)}
                    placeholder={t("Two-Step Verification password...", "输入两步验证密码...")}
                    required
                  />
                  <button type="submit" className="btn primary" disabled={authBusy}>
                    {authBusy ? <SpinnerGap size={14} className="spin" /> : <Check size={14} />}
                    {t("Confirm 2FA & Connect", "验证 2FA 并登录")}
                  </button>
                </form>
              ) : auth?.qr_data_url ? (
                <>
                  <div className="plugin-qr-frame">
                    <img src={auth.qr_data_url} alt="Login QR" />
                  </div>
                  <p className="hint">
                    <SpinnerGap size={13} className="spin" style={{ marginRight: 6, verticalAlign: "-2px" }} />
                    {t("Scan with Telegram → Settings → Devices → Link Desktop Device (auto-connects once scanned)", "手机打开 Telegram → 设置 → 设备 → 关联桌面设备扫码（扫完自动登录，二维码会自动刷新防过期）")}
                  </p>
                </>
              ) : (
                <button type="button" className="btn primary" disabled={authBusy} onClick={() => void handleStartQrLogin()}>
                  {authBusy ? <SpinnerGap size={14} className="spin" /> : <QrCode size={15} />}
                  {authBusy ? t("Generating QR...", "正在生成二维码...") : t("Generate Login QR Code", "生成登录二维码")}
                </button>
              )}
            </div>
          ) : (
            <form className="plugin-phone-form" onSubmit={(e) => void handlePhoneLogin(e)}>
              <input
                className="input"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={t("Phone number with country code, e.g. +86...", "带区号手机号，如 +86138...")}
                required
              />
              {auth?.need_code ? (
                <input
                  className="input"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder={t("Login verification code...", "输入 Telegram 收到的验证码...")}
                  required
                />
              ) : null}
              {auth?.need_2fa ? (
                <input
                  className="input"
                  type="password"
                  value={password2fa}
                  onChange={(e) => setPassword2fa(e.target.value)}
                  placeholder={t("Two-Step Verification password...", "输入两步验证密码...")}
                  required
                />
              ) : null}
              <button type="submit" className="btn primary" disabled={authBusy}>
                {authBusy ? <SpinnerGap size={14} className="spin" /> : null}
                {auth?.need_code || auth?.need_2fa ? t("Verify & Connect", "验证并连接") : t("Send Code", "发送验证码")}
              </button>
            </form>
          )}

          <div style={{ marginTop: 14, borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: 12 }}>
            <button
              type="button"
              className="btn ghost"
              style={{ fontSize: 12 }}
              onClick={() => setProxyOpen((v) => !v)}
            >
              {proxyOpen ? t("Hide Proxy", "收起代理设置") : t("Need a proxy? (SOCKS5 / HTTP)", "需要网络代理？(如 socks5://127.0.0.1:7890)")}
            </button>
            {proxyOpen ? (
              <div style={{ marginTop: 8 }}>
                <input
                  className="input"
                  value={proxyDraft}
                  onChange={(e) => setProxyDraft(e.target.value)}
                  placeholder="socks5://127.0.0.1:7890"
                />
              </div>
            ) : null}
          </div>
        </div>
      ) : isCollector ? (
        <div className="plugin-collector-layout">
          {/* Top direct link grabber */}
          <form className="plugin-link-bar" onSubmit={(e) => void handleDirectLinks(e)}>
            <LinkSimple size={16} />
            <input
              value={linksInput}
              onChange={(e) => setLinksInput(e.target.value)}
              placeholder={t("Paste t.me/... message links to download & import directly...", "粘贴一条或多条 t.me/... 消息链接，立即多线程下载并导入本体...")}
            />
            <button type="submit" className="btn primary" disabled={!linksInput.trim()}>
              <CloudArrowDown size={14} />
              <span>{t("Grab", "直抓")}</span>
            </button>
          </form>

          {/* Split workspace: Left Chat List + Right Media Stage */}
          <div className="plugin-collector-split">
            <aside className="plugin-chat-sidebar">
              <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
                <div className="lib-search-box" style={{ flex: 1, minWidth: 0 }}>
                  <MagnifyingGlass size={14} />
                  <input
                    value={chatFilter}
                    onChange={(e) => setChatFilter(e.target.value)}
                    placeholder={t("Search joined chats...", "搜索已加入的群组 / 频道...")}
                  />
                </div>
                <button
                  type="button"
                  className="btn ghost"
                  style={{ padding: "0 10px", fontSize: 12 }}
                  disabled={chatsRefreshing}
                  onClick={() => void handleRefreshChats()}
                  title={t("Refresh chat list from Telegram", "从 Telegram 刷新群组列表")}
                >
                  {chatsRefreshing ? <SpinnerGap size={13} className="spin" /> : t("Sync", "刷新")}
                </button>
              </div>
              <div className="plugin-chat-list">
                {filteredChats.length === 0 ? (
                  <p className="hint" style={{ padding: 12 }}>{t("No chats loaded yet.", "暂无群组列表。")}</p>
                ) : (
                  filteredChats.map((c) => (
                    <button
                      type="button"
                      key={c.id}
                      className={`plugin-chat-item${selectedChat?.id === c.id ? " active" : ""}`}
                      onClick={() => {
                        setSelectedChat(c);
                        setPickedRefs([]);
                      }}
                    >
                      <strong>{c.title}</strong>
                      {c.username ? <span>@{c.username}</span> : null}
                    </button>
                  ))
                )}
              </div>
            </aside>

            <section className="plugin-stage-main">
              {selectedChat ? (
                <>
                  <div className="plugin-stage-toolbar">
                    <div>
                      <strong style={{ fontSize: 16 }}>{selectedChat.title}</strong>
                      {selectedChat.username ? <span className="hint" style={{ marginLeft: 8 }}>@{selectedChat.username}</span> : null}
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      {(["all", "video", "image"] as const).map((k) => (
                        <button
                          key={k}
                          type="button"
                          className={`cinema-about-btn${mediaFilter === k ? " active" : ""}`}
                          onClick={() => setMediaFilter(k)}
                        >
                          {k === "all" ? t("All", "全部") : k === "video" ? t("Videos", "仅视频") : t("Images", "仅图片")}
                        </button>
                      ))}
                      <button type="button" className="btn" disabled={candidatesLoading} onClick={() => void handleBrowseCandidates(false)}>
                        {candidatesLoading ? <SpinnerGap size={14} className="spin" /> : <MagnifyingGlass size={14} />}
                        <span>{t("Browse & Pick", "浏览缩略图勾选")}</span>
                      </button>
                      <CinemaSelect
                        value={String(syncDays)}
                        options={[
                          { value: "7", label: t("Last 7 Days", "最近 7 天") },
                          { value: "30", label: t("Last 30 Days", "最近 30 天") },
                          { value: "90", label: t("Last 90 Days", "最近 90 天") },
                          { value: "0", label: t("All History", "全部历史") },
                        ]}
                        onChange={(val) => setSyncDays(Number(val))}
                        ariaLabel={t("History range", "拉取时间范围")}
                      />
                      <button type="button" className="btn primary" onClick={() => void handleSyncRecent(syncDays)}>
                        <CloudArrowDown size={14} />
                        <span>{syncDays > 0 ? t(`Sync ${syncDays}d`, `拉取最近 ${syncDays} 天`) : t("Sync All", "拉取全部历史")}</span>
                      </button>
                      {hasStoreOriginalOption ? (
                        <label
                          className={`check-row plugin-save-orig-pill${storeOriginalEnabled ? " active" : ""}`}
                          style={{ cursor: cfgBusy ? "wait" : "pointer" }}
                          title={t(
                            "When checked, full original photos and videos are stored in CineVec storage; when unchecked, only covers, keyframes and source links are saved.",
                            "勾选后将把完整原图/原视频保存到本体库中；不勾选则仅保存封面、关键帧切片与来源链接以节省空间。",
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={storeOriginalEnabled}
                            disabled={cfgBusy}
                            onChange={(e) => void handleToggleStoreOriginal(e.target.checked)}
                          />
                          <span>{t("Save Originals", "保留原文件到库")}</span>
                        </label>
                      ) : null}
                    </div>
                  </div>

                  {/* Active run progress bar */}
                  {activeRun ? (
                    <div className="plugin-run-card">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                        <strong>
                          {activeRun.status === "running" ? <SpinnerGap size={13} className="spin" style={{ marginRight: 6 }} /> : null}
                          {activeRun.step || activeRun.action_id}
                        </strong>
                        <span className="mono" style={{ fontSize: 12 }}>
                          {Math.round((activeRun.progress || 0) * 100)}%
                        </span>
                      </div>
                      <div className="plugin-progress-track">
                        <div className="plugin-progress-fill" style={{ width: `${Math.max(4, Math.min(100, (activeRun.progress || 0) * 100))}%` }} />
                      </div>
                      {activeRun.logs.length > 0 ? (
                        <pre className="plugin-log-box">{activeRun.logs.slice(-12).join("\n")}</pre>
                      ) : null}
                    </div>
                  ) : null}

                  {/* Candidate Picker 4-col grid */}
                  {candidates.length > 0 ? (
                    <>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                        <span className="hint">
                          {t(`${candidates.length} media items · ${pickedRefs.length} selected`, `共 ${candidates.length} 条媒体 · 已选 ${pickedRefs.length} 条`)}
                        </span>
                        <div style={{ display: "flex", gap: 8 }}>
                          <button
                            type="button"
                            className="btn ghost"
                            onClick={() => {
                              const fresh = candidates.filter((c) => !c.already_imported).map((c) => c.ref_id);
                              setPickedRefs(pickedRefs.length === fresh.length ? [] : fresh);
                            }}
                          >
                            {t("Select Unimported", "全选未入库")}
                          </button>
                          <button
                            type="button"
                            className="btn primary"
                            disabled={pickedRefs.length === 0}
                            onClick={() => void handleImportPicked()}
                          >
                            <CloudArrowDown size={14} />
                            <span>{t(`Import Selected (${pickedRefs.length})`, `高速导入所选 (${pickedRefs.length})`)}</span>
                          </button>
                        </div>
                      </div>
                      <div className="hit-grid">
                        {candidates.map((c) => {
                          const picked = pickedRefs.includes(c.ref_id);
                          const dur = c.kind === "video" ? formatDuration(c.duration_seconds) : null;
                          return (
                            <article
                              key={c.ref_id}
                              className={`lib-tile${picked ? " is-checked checked" : ""}${c.already_imported ? " is-imported" : ""}`}
                              onClick={() =>
                                setPickedRefs((prev) =>
                                  prev.includes(c.ref_id) ? prev.filter((x) => x !== c.ref_id) : [...prev, c.ref_id],
                                )
                              }
                            >
                              <div className="lib-thumb-wrap">
                                {c.thumb_data_url ? (
                                  <img className="lib-thumb" src={c.thumb_data_url} alt={c.title} loading="lazy" />
                                ) : (
                                  <div className="lib-thumb lib-thumb-empty">
                                    {c.kind === "video" ? <FilmStrip size={26} /> : <ImageSquare size={26} />}
                                  </div>
                                )}
                                <span className={`lib-check${picked ? " on" : ""}`}>
                                  {picked ? <Check size={12} weight="bold" /> : null}
                                </span>
                                {dur ? <span className="duration-badge">{dur}</span> : null}
                                {c.already_imported ? (
                                  <span className="plugin-imported-tag">{t("Imported", "已入库")}</span>
                                ) : null}
                                <div className="lib-cap">
                                  <span className="lib-cap-name" title={c.title}>
                                    {c.title} {fmtBytes(c.size_bytes) ? `· ${fmtBytes(c.size_bytes)}` : ""}
                                  </span>
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                      {nextOffsetId > 0 ? (
                        <div style={{ display: "flex", justifyContent: "center", marginTop: 14 }}>
                          <button
                            type="button"
                            className="btn"
                            disabled={candidatesLoading}
                            onClick={() => void handleBrowseCandidates(true)}
                          >
                            {candidatesLoading ? <SpinnerGap size={14} className="spin" /> : null}
                            <span>{t("Load Earlier Messages", "加载更早的聊天记录")}</span>
                          </button>
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <Empty title={t("Ready to collect", "选好群组，随时开抓")}>
                      {t("Click 'Browse & Pick' to preview thumbnails, or 'Sync Last 7 Days' for instant multi-threaded import.", "点「浏览缩略图勾选」精挑细选，或直接点「拉取最近 7 天」全速多线程导入。")}
                    </Empty>
                  )}
                </>
              ) : (
                <Empty title={t("Select a chat", "请先从左侧选择一个群组")}>
                  {t("Pick any joined group or channel on the left to browse or sync media.", "在左侧点击任意已加入的群组或频道，即可浏览缩略图或一键高速拉取。")}
                </Empty>
              )}
            </section>
          </div>
        </div>
      ) : isArchive ? (
        <div className="plugin-collector-layout">
          {/* Top Local Export / Cache Folder Scanner */}
          {/* Top platform tabs (WeChat / QQ) + native folder picker bar */}
          <div
            className="plugin-link-bar"
            style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "10px 14px" }}
          >
            <div className="archive-platform-switch" role="tablist" aria-label={t("Chat platform", "聊天平台")}>
              {(
                [
                  { id: "wechat", label: t("WeChat", "微信") },
                  { id: "qq", label: "QQ" },
                ] as const
              ).map((tab) => {
                const isActive = archivePlatform === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`archive-platform-btn${isActive ? " active" : ""}`}
                    onClick={() => void handleSwitchArchivePlatform(tab.id)}
                    disabled={archivePicking || archiveScanning}
                  >
                    {isActive ? (
                      <motion.span
                        layoutId="archive-platform-pill"
                        className="archive-platform-pill"
                        transition={{ type: "spring", stiffness: 420, damping: 32 }}
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="archive-platform-label">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div
              style={{
                flex: 1,
                minWidth: 220,
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "7px 12px",
                borderRadius: 8,
                background: "rgba(255,255,255,0.03)",
                border: "1px solid rgba(255,255,255,0.08)",
                overflow: "hidden",
              }}
              title={currentArchiveDir || ""}
            >
              <FolderOpen size={15} style={{ flexShrink: 0, opacity: 0.7 }} />
              <span
                style={{
                  fontSize: 13,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  opacity: currentArchiveDir ? 0.92 : 0.5,
                }}
              >
                {currentArchiveDir ||
                  (archivePlatform === "wechat"
                    ? t("No WeChat folder selected yet — click Choose Folder", "尚未选择微信目录，请点击右侧「选择目录」")
                    : t("No QQ folder selected yet — click Choose Folder", "尚未选择 QQ 目录，请点击右侧「选择目录」"))}
              </span>
            </div>

            <button
              type="button"
              className="btn primary"
              disabled={archivePicking || archiveScanning}
              onClick={() => void handlePickArchiveDirectory()}
            >
              {archivePicking ? <SpinnerGap size={14} className="spin" /> : <FolderOpen size={14} />}
              <span>
                {archivePicking
                  ? t("Choosing...", "选择中...")
                  : currentArchiveDir
                    ? t("Change Folder", "更改目录")
                    : t("Choose Folder", "选择目录")}
              </span>
            </button>

            {currentArchiveDir ? (
              <button
                type="button"
                className="btn"
                disabled={archivePicking || archiveScanning}
                onClick={() => void scanArchiveDir(archivePlatform, currentArchiveDir)}
              >
                {archiveScanning ? <SpinnerGap size={14} className="spin" /> : <MagnifyingGlass size={14} />}
                <span>{archiveScanning ? t("Scanning...", "扫描中...") : t("Rescan", "重新扫描")}</span>
              </button>
            ) : null}
          </div>

          {/* Split workspace: Left Session List + Right Media Stage */}
          <div className={`plugin-collector-split archive-split${archiveSwitching ? " is-switching" : ""}`}>
            <aside className="plugin-chat-sidebar">
              <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
                <div className="lib-search-box" style={{ flex: 1, minWidth: 0 }}>
                  <MagnifyingGlass size={14} />
                  <input
                    value={chatFilter}
                    onChange={(e) => setChatFilter(e.target.value)}
                    placeholder={t("Search sessions...", "搜索群聊 / 好友会话...")}
                  />
                </div>
              </div>
              <div className="plugin-chat-list">
                {filteredChats.length === 0 ? (
                  <p className="hint" style={{ padding: 12 }}>
                    {t("Click Choose Folder above to select your WeChat or QQ directory.", "请先点击上方「选择目录」选择微信或 QQ 文件夹。")}
                  </p>
                ) : (
                  filteredChats.map((c) => (
                    <button
                      type="button"
                      key={c.id}
                      className={`plugin-chat-item${selectedChat?.id === c.id ? " active" : ""}`}
                      onClick={() => {
                        setSelectedChat(c);
                        setPickedRefs([]);
                      }}
                    >
                      <strong>{c.title}</strong>
                      <span>
                        {(c.platform || "archive").toUpperCase()} · {c.media_count ?? 0}{" "}
                        {t("items", "项")}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </aside>

            <section className="plugin-stage-main">
              {selectedChat ? (
                <>
                  <div className="plugin-stage-toolbar">
                    <div>
                      <strong style={{ fontSize: 16 }}>{selectedChat.title}</strong>
                      <span className="hint" style={{ marginLeft: 8 }}>
                        {(selectedChat.platform || "").toUpperCase()} ·{" "}
                        {t(
                          `${selectedChat.photo_count ?? 0} photos · ${selectedChat.video_count ?? 0} videos`,
                          `${selectedChat.photo_count ?? 0} 张图片 · ${selectedChat.video_count ?? 0} 个视频`,
                        )}
                      </span>
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      {(["all", "video", "image"] as const).map((k) => (
                        <button
                          key={k}
                          type="button"
                          className={`cinema-about-btn${mediaFilter === k ? " active" : ""}`}
                          onClick={() => setMediaFilter(k)}
                        >
                          {k === "all" ? t("All", "全部") : k === "video" ? t("Videos", "仅视频") : t("Images", "仅图片")}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="btn"
                        disabled={candidatesLoading}
                        onClick={() => void handleBrowseArchiveCandidates(false)}
                      >
                        {candidatesLoading ? <SpinnerGap size={14} className="spin" /> : <MagnifyingGlass size={14} />}
                        <span>{t("Browse & Pick", "浏览缩略图勾选")}</span>
                      </button>
                      <CinemaSelect
                        value={String(archiveDays)}
                        options={[
                          { value: "0", label: t("All History", "全部历史") },
                          { value: "7", label: t("Last 7 Days", "最近 7 天") },
                          { value: "30", label: t("Last 30 Days", "最近 30 天") },
                          { value: "90", label: t("Last 90 Days", "最近 90 天") },
                        ]}
                        onChange={(val) => setArchiveDays(Number(val))}
                        ariaLabel={t("History range", "时间范围")}
                      />
                      <button type="button" className="btn primary" onClick={() => void handleImportArchive(false)}>
                        <CloudArrowDown size={14} />
                        <span>{archiveDays > 0 ? t(`Import ${archiveDays}d`, `导入最近 ${archiveDays} 天`) : t("Import All", "导入全部")}</span>
                      </button>
                      {hasStoreOriginalOption ? (
                        <label
                          className={`check-row plugin-save-orig-pill${storeOriginalEnabled ? " active" : ""}`}
                          style={{ cursor: cfgBusy ? "wait" : "pointer" }}
                          title={t(
                            "When checked, full original photos and videos are stored in CineVec storage; when unchecked, only covers and keyframe embeddings are saved.",
                            "勾选后将把完整原图/原视频保存到本体库中（推荐，避免删掉导出目录后无法播放）；不勾选则仅保存封面与关键帧切片。",
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={storeOriginalEnabled}
                            disabled={cfgBusy}
                            onChange={(e) => void handleToggleStoreOriginal(e.target.checked)}
                          />
                          <span>{t("Save Originals", "保留原文件到库")}</span>
                        </label>
                      ) : null}
                    </div>
                  </div>

                  {activeRun ? (
                    <div className="plugin-run-card">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                        <strong>
                          {activeRun.status === "running" ? <SpinnerGap size={13} className="spin" style={{ marginRight: 6 }} /> : null}
                          {activeRun.step || activeRun.action_id}
                        </strong>
                        <span className="mono" style={{ fontSize: 12 }}>
                          {Math.round((activeRun.progress || 0) * 100)}%
                        </span>
                      </div>
                      <div className="plugin-progress-track">
                        <div className="plugin-progress-fill" style={{ width: `${Math.max(4, Math.min(100, (activeRun.progress || 0) * 100))}%` }} />
                      </div>
                      {activeRun.logs.length > 0 ? (
                        <pre className="plugin-log-box">{activeRun.logs.slice(-12).join("\n")}</pre>
                      ) : null}
                    </div>
                  ) : null}

                  {candidates.length > 0 ? (
                    <>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                        <span className="hint">
                          {t(`${candidates.length} media items · ${pickedRefs.length} selected`, `共 ${candidates.length} 条媒体 · 已选 ${pickedRefs.length} 条`)}
                        </span>
                        <div style={{ display: "flex", gap: 8 }}>
                          <button
                            type="button"
                            className="btn ghost"
                            onClick={() => {
                              const fresh = candidates.filter((c) => !c.already_imported).map((c) => c.ref_id);
                              setPickedRefs(pickedRefs.length === fresh.length ? [] : fresh);
                            }}
                          >
                            {t("Select Unimported", "全选未入库")}
                          </button>
                          <button
                            type="button"
                            className="btn primary"
                            disabled={pickedRefs.length === 0}
                            onClick={() => void handleImportArchive(true)}
                          >
                            <CloudArrowDown size={14} />
                            <span>{t(`Import Selected (${pickedRefs.length})`, `导入所选 (${pickedRefs.length})`)}</span>
                          </button>
                        </div>
                      </div>
                      <div className="hit-grid">
                        {candidates.map((c) => {
                          const picked = pickedRefs.includes(c.ref_id);
                          const ctxHint = (c as PluginCandidate & { context?: string }).context;
                          return (
                            <article
                              key={c.ref_id}
                              className={`lib-tile${picked ? " is-checked checked" : ""}${c.already_imported ? " is-imported" : ""}`}
                              title={ctxHint || c.title}
                              onClick={() =>
                                setPickedRefs((prev) =>
                                  prev.includes(c.ref_id) ? prev.filter((x) => x !== c.ref_id) : [...prev, c.ref_id],
                                )
                              }
                            >
                              <div className="lib-thumb-wrap">
                                {c.thumb_data_url ? (
                                  <img className="lib-thumb" src={c.thumb_data_url} alt={c.title} loading="lazy" />
                                ) : (
                                  <div className="lib-thumb lib-thumb-empty">
                                    {c.kind === "video" ? <FilmStrip size={26} /> : <ImageSquare size={26} />}
                                  </div>
                                )}
                                <span className={`lib-check${picked ? " on" : ""}`}>
                                  {picked ? <Check size={12} weight="bold" /> : null}
                                </span>
                                {c.already_imported ? (
                                  <span className="plugin-imported-tag">{t("Imported", "已入库")}</span>
                                ) : null}
                                <div className="lib-cap">
                                  <span className="lib-cap-name" title={ctxHint || c.title}>
                                    {c.title} {fmtBytes(c.size_bytes) ? `· ${fmtBytes(c.size_bytes)}` : ""}
                                  </span>
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                      {nextOffsetId > 0 ? (
                        <div style={{ display: "flex", justifyContent: "center", marginTop: 14 }}>
                          <button
                            type="button"
                            className="btn"
                            disabled={candidatesLoading}
                            onClick={() => void handleBrowseArchiveCandidates(true)}
                          >
                            {candidatesLoading ? <SpinnerGap size={14} className="spin" /> : null}
                            <span>{t("Load More Media", "加载更多媒体")}</span>
                          </button>
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <Empty title={t("Ready to import", "选好会话，随时导入")}>
                      {t(
                        "Click 'Browse & Pick' to preview thumbnails and select items, or click 'Import All' to batch import this session.",
                        "点「浏览缩略图勾选」精挑细选，或直接点「导入全部」批量导入该会话中的图片与视频。",
                      )}
                    </Empty>
                  )}
                </>
              ) : (
                <Empty title={t("Scan a chat export folder", "请先扫描聊天记录目录")}>
                  {t(
                    "Paste a local WeChat (MemoTrace/WeFlow) or QQ (QCE/QQExporter) export folder path above, or any local media cache directory.",
                    "在上方填入微信（MemoTrace / WeFlow）或 QQ（QCE / QQExporter）导出的聊天记录文件夹路径，或本地缓存目录后点击「扫描目录」。",
                  )}
                </Empty>
              )}
            </section>
          </div>
        </div>
      ) : (
        /* Generic Schema-Driven Plugin Workspace */
        <div className="plugin-generic-layout">
          <div className="plugin-actions-row">
            {(plugin.manifest.actions || []).map((act) => (
              <button
                key={act.id}
                type="button"
                className="btn primary"
                onClick={() => {
                  void api
                    .runPluginAction(plugin.id, act.id, {}, Boolean(act.async))
                    .then((res) => {
                      if (act.async) setActiveRun(res as unknown as PluginRun);
                      else setNotice(t(`Action ${act.label} completed.`, `动作「${act.label}」执行完成。`));
                    })
                    .catch((err) => setError(err instanceof Error ? err.message : "Action failed"));
                }}
              >
                <Play size={13} weight="fill" />
                <span>{act.label}</span>
              </button>
            ))}
          </div>
          {runs.length > 0 ? (
            <div className="plugin-run-card" style={{ marginTop: 14 }}>
              <strong>{t("Recent Runs", "最近运行记录")}</strong>
              {runs.slice(0, 5).map((r) => (
                <div key={r.id} style={{ fontSize: 12, marginTop: 6, opacity: 0.8 }}>
                  <code>{r.action_id}</code> · {r.status} · {r.step}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      )}

      {/* Manual Telegram Desktop Export (result.json) Import Modal */}
      {exportOpen ? (
        <Portal>
          <div className="modal-backdrop" onClick={() => setExportOpen(false)}>
            <form
              role="dialog"
              aria-modal="true"
              aria-label={t("Import Telegram Desktop Export", "手动导入 Telegram 导出聊天记录")}
              className="modal-card plugin-adv-modal"
              onClick={(e) => e.stopPropagation()}
              onSubmit={(e) => void handleImportExport(e)}
            >
              <header className="modal-head">
                <strong>{t("Import Telegram Desktop Export", "手动导入 Telegram 导出聊天记录")}</strong>
                <button type="button" className="dock-icon-btn" onClick={() => setExportOpen(false)} aria-label="Close">
                  <X size={14} />
                </button>
              </header>
              <div className="plugin-adv-body">
                <p className="hint" style={{ marginBottom: 14 }}>
                  {t(
                    "Enter the local folder path exported from Telegram Desktop (containing result.json + photos/video_files). Duplicate items are skipped automatically.",
                    "填入 Telegram Desktop 导出的本地文件夹路径（包含 result.json 与 photos/video_files 目录），支持自动去重与保留文案标签。",
                  )}
                </p>
                <input
                  className="input"
                  autoFocus
                  value={exportDir}
                  onChange={(e) => setExportDir(e.target.value)}
                  placeholder="D:\tg_export\ChatExport_2026-12-12"
                  required
                />
                {hasStoreOriginalOption ? (
                  <label className="check-row" style={{ marginTop: 14 }}>
                    <input
                      type="checkbox"
                      checked={storeOriginalEnabled}
                      disabled={cfgBusy}
                      onChange={(e) => void handleToggleStoreOriginal(e.target.checked)}
                    />
                    <span>
                      <strong>{t("Save original photos & videos to library", "保留原图与原视频到本体库")}</strong>
                      <small style={{ display: "block", opacity: 0.65 }}>
                        {t(
                          "Unchecked = save only covers, keyframe embeddings & source links (zero-retention mode).",
                          "不勾选则仅保存封面、关键帧向量与原链接（零保留省空间模式）。",
                        )}
                      </small>
                    </span>
                  </label>
                ) : null}
              </div>
              <div className="panel-actions plugin-adv-foot">
                <button type="button" className="btn ghost" onClick={() => setExportOpen(false)}>
                  {t("Cancel", "取消")}
                </button>
                <button type="submit" className="btn primary" disabled={!exportDir.trim()}>
                  <CloudArrowDown size={14} />
                  <span>{t("Start Import", "开始导入")}</span>
                </button>
              </div>
            </form>
          </div>
        </Portal>
      ) : null}

      {/* Collapsible Advanced Settings Drawer */}
      {advOpen ? (
        <Portal>
          <div className="modal-backdrop" onClick={() => setAdvOpen(false)}>
            <form
              role="dialog"
              aria-modal="true"
              aria-label={t(`${plugin.name} · Advanced Settings`, `${plugin.name} · 高级设置`)}
              className="modal-card plugin-adv-modal"
              onClick={(e) => e.stopPropagation()}
              onSubmit={(e) => void handleSaveConfig(e)}
            >
              <header className="modal-head">
                <strong>{t(`${plugin.name} · Advanced Settings`, `${plugin.name} · 高级设置`)}</strong>
                <button type="button" className="dock-icon-btn" onClick={() => setAdvOpen(false)} aria-label="Close">
                  <X size={14} />
                </button>
              </header>
              <div className="plugin-adv-body">
                {schemaFields.length === 0 ? (
                  <p className="hint">{t("No configurable options declared.", "该插件未声明额外配置项。")}</p>
                ) : (
                  schemaFields.map(renderSchemaField)
                )}
              </div>
              <div className="panel-actions plugin-adv-foot">
                <button type="button" className="btn ghost" onClick={() => setAdvOpen(false)}>
                  {t("Cancel", "取消")}
                </button>
                <button type="submit" className="btn primary" disabled={cfgBusy}>
                  {cfgBusy ? t("Saving...", "保存中...") : t("Save Settings", "保存设置")}
                </button>
              </div>
            </form>
          </div>
        </Portal>
      ) : null}
    </div>
  );
}
