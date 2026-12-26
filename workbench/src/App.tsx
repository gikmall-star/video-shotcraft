import React, { useEffect, useRef, useState } from "react";
import { LibraryPanel } from "./panels/LibraryPanel";
import { Inspector } from "./panels/Inspector";
import { PreviewPanel } from "./preview/PreviewPanel";
import { Timeline } from "./timeline/Timeline";
import { resetProject, useStore } from "./store";
import { seekTo, togglePlay } from "./playerRef";
import type { ProjectData } from "./types";
import { applyLocaleToDocument, LOCALES, useLocale, useT, type Locale } from "./i18n";
import type { ExportError } from "./export-errors";
import { setFallbackMenu, useL, WorkbenchOverlays } from "./ui/overlays";

const isEditable = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  (["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.isContentEditable);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 面板尺寸：可拖拽调整，落 localStorage */
const usePanelSize = (key: string, def: number) => {
  const [v, setV] = useState<number>(() => {
    const s = localStorage.getItem(key);
    return s ? Number(s) : def;
  });
  useEffect(() => {
    localStorage.setItem(key, String(v));
  }, [key, v]);
  return [v, setV] as const;
};

/** 拖拽分隔条：pointerdown 后跟踪位移，交给回调换算尺寸 */
const startSplit = (
  e: React.PointerEvent,
  onMove: (dx: number, dy: number) => void,
) => {
  e.preventDefault();
  const sx = e.clientX;
  const sy = e.clientY;
  const mm = (ev: PointerEvent) => onMove(ev.clientX - sx, ev.clientY - sy);
  const up = () => window.removeEventListener("pointermove", mm);
  window.addEventListener("pointermove", mm);
  window.addEventListener("pointerup", up, { once: true });
};

/** 导出成片：提交当前工程给 dev server 的 Remotion 渲染任务，轮询进度。
 *  所有反馈都落在界面上（不再用 alert——部分内嵌浏览器会把它吞掉，用户看到的就是"点了没反应"）。 */
const ExportButton: React.FC = () => {
  const t = useT();
  const [job, setJob] = useState<{
    id: string;
    status: "running" | "done" | "error";
    progress: number;
    phase?: "syncing" | "rendering";
    lastLine?: string;
    output?: string;
    error?: ExportError;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  const poll = (id: string) => {
    window.clearInterval(timer.current);
    timer.current = window.setInterval(async () => {
      try {
        const r = await fetch(`/api/export/${id}`);
        if (!r.ok) return;
        const j = await r.json();
        setJob({ id, ...j });
        if (j.status !== "running") window.clearInterval(timer.current);
      } catch {
        /* 单次轮询失败不打断：下一拍再来 */
      }
    }, 1000);
  };

  const start = async () => {
    setNotice(null);
    const project = useStore.getState().project;
    if (!project) {
      setNotice(t("export.noProject"));
      return;
    }
    setPending(true); // 立刻给反馈：提交 + 素材同步可能要等好几秒
    try {
      const r = await fetch("/api/export", { method: "POST", body: JSON.stringify({ project }) });
      const j = await r.json();
      if (!r.ok) {
        const error: ExportError | undefined = j.error;
        setNotice(
          (error ? t(`export.${error.code}`) : t("export.startFailed")) +
            (error?.details ? ` · ${error.details}` : ""),
        );
        // 已有任务在跑：把那个任务接过来显示进度，别让按钮停在原点
        if (j.id) poll(j.id as string);
        return;
      }
      setJob({ id: j.id, status: "running", progress: 0, output: j.output });
      poll(j.id);
    } catch (e) {
      setNotice(`${t("export.startFailed")} · ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setPending(false);
    }
  };

  const openFolder = async () => {
    try {
      const r = await fetch("/api/export/folder", { method: "POST" });
      const j = await r.json();
      setNotice(j?.dir ? `${t("export.folderIs")} ${j.dir}` : null);
    } catch {
      setNotice(t("export.startFailed"));
    }
  };

  const reveal = async () => {
    if (!job) return;
    try {
      const r = await fetch(`/api/export/${job.id}/reveal`, { method: "POST" });
      const j = await r.json();
      if (!j?.exists) setNotice(`${t("export.notReadyYet")} · ${j?.path ?? ""}`);
    } catch {
      setNotice(t("export.startFailed"));
    }
  };

  const cancel = async () => {
    if (!job) return;
    await fetch(`/api/export/${job.id}/cancel`, { method: "POST" });
    setJob(null);
    setNotice(t("export.cancelled"));
  };

  useEffect(() => () => window.clearInterval(timer.current), []);

  const folderBtn = (
    <button className="btn" title={t("export.folderTitle")} onClick={openFolder}>
      📁
    </button>
  );

  if (pending && !job)
    return (
      <>
        <button className="btn primary" disabled>
          {t("export.preparing")}
        </button>
        {folderBtn}
      </>
    );
  if (job?.status === "running")
    return (
      <>
        <button
          className="btn primary"
          disabled
          title={`${job.lastLine ?? ""}\n${job.output ?? ""}`}
        >
          {job.phase === "syncing"
            ? t("export.syncing")
            : t("export.running", { pct: Math.round(job.progress * 100) })}
        </button>
        {folderBtn}
        {/* 同步/渲染的实时行（Remotion 的 log 或素材计数），直接在工具栏里滚动显示 */}
        {job.lastLine && <span className="export-notice">{job.lastLine}</span>}
        <button className="btn" title={t("export.cancelTitle")} onClick={cancel}>
          ✕
        </button>
        {notice && <span className="export-notice">{notice}</span>}
      </>
    );
  if (job?.status === "done")
    return (
      <>
        <button className="btn" title={t("export.revealTitle")} onClick={reveal}>
          {t("export.done")}
        </button>
        <button className="btn primary" onClick={start}>
          {t("export.again")}
        </button>
        {folderBtn}
        {notice && <span className="export-notice">{notice}</span>}
      </>
    );
  const failed = job?.status === "error";
  const cancelled = failed && job?.error?.code === "cancelled";
  return (
    <>
      <button
        className={"btn" + (failed ? " danger" : " primary")}
        title={
          failed
            ? `${t(`export.${job!.error?.code ?? "renderFailed"}`)}${job!.error?.details ? ` · ${job!.error.details}` : ""}`
            : t("export.title")
        }
        onClick={start}
      >
        {cancelled ? t("export.cancelledRetry") : failed ? t("export.failedRetry") : t("export.film")}
      </button>
      {failed && !cancelled && (
        <button className="btn" title={t("export.revealTitle")} onClick={reveal}>
          {t("export.done")}
        </button>
      )}
      {folderBtn}
      {notice && <span className="export-notice">{notice}</span>}
    </>
  );
};

export const App: React.FC = () => {
  const t = useT();
  const locale = useLocale((s) => s.locale);
  const setLocale = useLocale((s) => s.setLocale);
  const L = useL();
  useEffect(() => applyLocaleToDocument(locale), [locale]);
  const project = useStore((s) => s.project);
  const undo = useStore((s) => s.undo);
  const redo = useStore((s) => s.redo);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const updateName = (name: string) =>
    useStore.setState((s) => ({ project: { ...s.project, name } }));
  const fileRef = useRef<HTMLInputElement>(null);
  const [libW, setLibW] = usePanelSize("wb-lib-w", 224);
  const [inspW, setInspW] = usePanelSize("wb-insp-w", 300);
  const [tlH, setTlH] = usePanelSize("wb-tl-h", 264);
  // 工程没有"另存为"菜单，改完自动落到浏览器本地存储；这里给一个可见的保存回执
  const [savedAt, setSavedAt] = useState<number | null>(null);
  useEffect(() => {
    let timer: number | undefined;
    const unsub = useStore.subscribe((s, prev) => {
      if (s.project === prev.project) return;
      window.clearTimeout(timer);
      // store 里是 800ms 防抖落盘，这里晚一点打勾
      timer = window.setTimeout(() => setSavedAt(Date.now()), 900);
    });
    return () => {
      window.clearTimeout(timer);
      unsub();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      const s = useStore.getState();
      if (e.key === " ") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "Backspace" || e.key === "Delete") {
        // 选中转场时删的是转场（设为硬切，两段直接切换），不是整段素材
        if (s.selectedTransition) {
          s.commit();
          s.updateClipProps(s.selectedTransition, { transFrames: "0" });
          // 硬切后该切点不再是可编辑转场：清掉选中态，避免残留一条高亮线、面板还停在转场
          s.selectTransition(null);
        } else if (s.selectedClipId) s.removeClip(s.selectedClipId);
      } else if (e.key.toLowerCase() === "s" && !e.metaKey && !e.ctrlKey) {
        if (s.selectedClipId) s.splitClip(s.selectedClipId, s.playhead);
      } else if (e.key.toLowerCase() === "d" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (s.selectedClipId) s.duplicateClip(s.selectedClipId);
      } else if (e.key.toLowerCase() === "z" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
      } else if (e.key.toLowerCase() === "c" && (e.metaKey || e.ctrlKey)) {
        if (s.selectedTransition) s.copyTransition(s.selectedTransition);
        else if (s.selectedClipId) s.copyClip(s.selectedClipId);
      } else if (e.key.toLowerCase() === "x" && (e.metaKey || e.ctrlKey)) {
        if (s.selectedClipId) s.copyClip(s.selectedClipId, true);
      } else if (e.key.toLowerCase() === "v" && (e.metaKey || e.ctrlKey)) {
        // 选中转场框：贴到这个切点；选中普通片段且剪贴板里是转场参数：贴到该片段入点转场；否则粘贴片段
        if (s.selectedTransition && s.transitionClipboard) s.pasteTransition(s.selectedTransition);
        else if (s.selectedClipId && s.transitionClipboard) {
          s.pasteTransition(s.selectedClipId);
          s.selectTransition(s.selectedClipId);
        } else s.pasteClipAt(null, s.playhead);
      } else if (e.key.toLowerCase() === "h" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        s.setTool(s.tool === "hand" ? "arrow" : "hand");
      } else if (e.key.toLowerCase() === "v" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        s.setTool("arrow");
      } else if (e.key === "Escape") {
        if (s.selectedTransition) s.selectTransition(null);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        const step = (e.shiftKey ? 10 : 1) * (e.key === "ArrowLeft" ? -1 : 1);
        const f = Math.max(0, s.playhead + step);
        seekTo(f);
        s.setPlayhead(f);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // 屏蔽浏览器自身的系统事件：整页缩放（Ctrl/⌘+滚轮、Ctrl +/-/0）、页面级右键菜单、
  // 拖拽图片/链接产生的浏览器拖影。时间线内部的滚轮/菜单由 Timeline 自己接管。
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) e.preventDefault();
    };
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      // 缩放手势 + 浏览器自带的“保存网页/打印”一律不给
      if (["+", "=", "-", "_", "0", "s", "p"].includes(e.key.toLowerCase())) e.preventDefault();
    };
    const onCtx = (e: MouseEvent) => {
      // 输入框里保留原生菜单（粘贴/全选），其余一律不给浏览器弹
      if (isEditable(e.target)) return;
      e.preventDefault();
    };
    const onDragStart = (e: DragEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && t.closest("img, a")) e.preventDefault();
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    window.addEventListener("contextmenu", onCtx);
    window.addEventListener("dragstart", onDragStart);
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("contextmenu", onCtx);
      window.removeEventListener("dragstart", onDragStart);
    };
  }, []);

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${project.name || "workbench-project"}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importJson = (file: File) => {
    file.text().then((text) => {
      try {
        const p = JSON.parse(text) as ProjectData;
        if (!p || !Array.isArray(p.tracks)) throw new Error("bad format");
        useStore.getState().setProject(p);
      } catch {
        window.alert(t("import.invalid"));
      }
    });
  };

  // 兜底右键菜单：任何没有自定义菜单的区域（预览、属性面板空白、时间尺、面板边缘…）
  // 右键都弹这一份，保证全窗口只有 ShotCraft 自己的菜单
  useEffect(() => {
    setFallbackMenu(() => {
      const s = useStore.getState();
      return {
        entries: [
          { id: "undo", label: L("撤销", "Undo"), hint: "⌘Z", disabled: s.past.length === 0 },
          { id: "redo", label: L("重做", "Redo"), hint: "⇧⌘Z", disabled: s.future.length === 0 },
          { id: "s1", sep: true },
          {
            id: "paste",
            label: L("粘贴到播放头", "Paste at playhead"),
            hint: `${(s.playhead / s.project.fps).toFixed(2)}s`,
            disabled: !s.clipboard,
          },
          { id: "addTrack", label: L("新建轨道", "New track") },
          { id: "s2", sep: true },
          {
            id: "split",
            label: L("在播放头分割选中片段", "Split selection at playhead"),
            hint: "S",
            disabled: !s.selectedClipId,
          },
          {
            id: "delete",
            label: L("删除选中片段", "Delete selected clip"),
            hint: "Del",
            danger: true,
            disabled: !s.selectedClipId,
          },
          { id: "s3", sep: true },
          { id: "exportJson", label: L("导出工程 JSON", "Export project JSON") },
        ],
        onPick: (id) => {
          const st = useStore.getState();
          if (id === "undo") st.undo();
          else if (id === "redo") st.redo();
          else if (id === "paste") st.pasteClipAt(null, st.playhead);
          else if (id === "addTrack") st.addTrack();
          else if (id === "split") {
            if (st.selectedClipId) st.splitClip(st.selectedClipId, st.playhead);
          } else if (id === "delete") {
            if (st.selectedClipId) st.removeClip(st.selectedClipId);
          } else if (id === "exportJson") exportJson();
        },
      };
    });
    return () => setFallbackMenu(null);
  }, [L]);

  return (
    <div className="app">
      <header className="topbar">
        <span className="logo">ShotCraft <b>Workbench</b></span>
        <input
          className="project-name"
          value={project.name}
          onChange={(e) => updateName(e.target.value)}
          spellCheck={false}
        />
        <span style={{ flex: 1 }} />
        <span className="autosave" title={t("autosave.title")}>
          {savedAt ? `✓ ${t("autosave.done")}` : t("autosave.hint")}
        </span>
        <button className="btn" disabled={!canUndo} onClick={undo} title={t("undo.title")}>
          {t("undo")}
        </button>
        <button className="btn" disabled={!canRedo} onClick={redo} title={t("redo.title")}>
          {t("redo")}
        </button>
        <span className="tl-sep" />
        <ExportButton />
        <button className="btn" onClick={exportJson}>{t("exportJson")}</button>
        <button className="btn" onClick={() => fileRef.current?.click()}>{t("import")}</button>
        <button
          className="btn"
          onClick={() => window.confirm(t("reset.confirm")) && resetProject()}
        >
          {t("reset")}
        </button>
        <span className="tl-sep" />
        <select
          className="btn"
          value={locale}
          onChange={(e) => setLocale(e.target.value as Locale)}
          title={t("lang.title")}
          aria-label={t("lang.title")}
        >
          {LOCALES.map((l) => (
            <option key={l.id} value={l.id}>{l.label}</option>
          ))}
        </select>
        <input
          ref={fileRef}
          type="file"
          accept="application/json"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) importJson(f);
            e.target.value = "";
          }}
        />
      </header>

      <main className="main">
        <div className="panel-wrap" style={{ width: libW }}>
          <LibraryPanel />
        </div>
        <div
          className="splitter v"
          title={t("split.library")}
          onPointerDown={(e) => {
            const start = libW;
            startSplit(e, (dx) => setLibW(clamp(start + dx, 160, 440)));
          }}
        />
        <PreviewPanel />
        <div
          className="splitter v"
          title={t("split.inspector")}
          onPointerDown={(e) => {
            const start = inspW;
            startSplit(e, (dx) => setInspW(clamp(start - dx, 220, 500)));
          }}
        />
        <div className="panel-wrap" style={{ width: inspW }}>
          <Inspector />
        </div>
      </main>

      <div
        className="splitter h"
        title={t("split.timeline")}
        onPointerDown={(e) => {
          const start = tlH;
          startSplit(e, (_dx, dy) => setTlH(clamp(start - dy, 150, 600)));
        }}
      />
      <div className="panel-wrap" style={{ height: tlH }}>
        <Timeline />
      </div>
      <WorkbenchOverlays />
    </div>
  );
};
