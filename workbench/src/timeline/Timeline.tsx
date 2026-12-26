import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { projectEndFrame, useStore } from "../store";
import { Ruler } from "./Ruler";
import { ClipView } from "./ClipView";
import { TRANS_MIME } from "./Transitions";
import {
  TransitionBoxes,
  applyTransitionTemplate,
  transitionBoxes,
} from "./Transitions";
import { DRAG_MIME, readDragPayload } from "../dnd";
import { computeSoloMuted } from "../types";
import { useT, useTx } from "../i18n";
import { menuJustOpened, openContextMenu, useL } from "../ui/overlays";

const HEADER_W = 140;
/** 内容右侧预留的小边距（不再留大块空白） */
const RIGHT_PAD = 16;

/** 轨道类型（轨道名 + 首个片段标签）——轨道头与片段同色，整条轨一眼分得清 */
const trackKindOf = (name: string, label = ""): string => {
  // 片段自己的标签优先：音效轨上放了「旁白」就按解说上色
  if (/音效|sfx|sound/i.test(label)) return "sfx";
  if (/旁白|解说|配音|voice|narration/i.test(label)) return "audio";
  if (/字幕|caption|subtitle/i.test(name)) return "caption";
  if (/叠加|overlay|进度/i.test(name)) return "overlay";
  if (/音效|sfx|sound/i.test(name)) return "sfx";
  if (/音乐|配乐|音频|解说|voice|music/i.test(name)) return "audio";
  return "shot";
};
/** 播放头竖线：唯一订阅 playhead 的时间轨组件——播放中每帧只动它 */
const PlayheadLine: React.FC = () => {
  const playhead = useStore((s) => s.playhead);
  const ppf = useStore((s) => s.pxPerFrame);
  return (
    <div className="playhead" style={{ left: HEADER_W + playhead * ppf }}>
      <div className="playhead-cap" />
    </div>
  );
};

/** 底部常驻横向滚动条（PR 式）：拖滑块、点轨道跳转、Shift+滚轮横移。
 *  `.tl-scroller` 自己的原生滚动条在轨道很多时要滚到最后才看得到，所以单独做一条常驻的。 */
const HScrollbar: React.FC<{ scroller: React.RefObject<HTMLDivElement | null>; ppf: number }> = ({
  scroller,
  ppf,
}) => {
  const [st, setSt] = useState({ left: 0, vw: 0, cw: 0 });

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const sync = () => setSt({ left: el.scrollLeft, vw: el.clientWidth, cw: el.scrollWidth });
    sync();
    el.addEventListener("scroll", sync, { passive: true });
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", sync);
      ro.disconnect();
    };
  }, [scroller, ppf]);

  const max = Math.max(1, st.cw - st.vw);
  const thumbW = Math.max(36, Math.round((st.vw / Math.max(1, st.cw)) * st.vw));
  const travel = Math.max(1, st.vw - thumbW);
  const thumbX = Math.round((st.left / max) * travel);
  const idle = st.cw <= st.vw + 1;

  const scrollTo = (left: number) => {
    const el = scroller.current;
    if (el) el.scrollLeft = Math.max(0, Math.min(max, left));
  };

  const onThumbDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startLeft = st.left;
    const onMove = (ev: PointerEvent) =>
      scrollTo(startLeft + ((ev.clientX - startX) / travel) * max);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", () => window.removeEventListener("pointermove", onMove), {
      once: true,
    });
  };

  const onTrackDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || idle) return;
    const rect = e.currentTarget.getBoundingClientRect();
    scrollTo((((e.clientX - rect.left) - thumbW / 2) / travel) * max);
  };

  return (
    <div className={`tl-hbar${idle ? " idle" : ""}`} onPointerDown={onTrackDown}>
      <div
        className="tl-hthumb"
        style={{ width: thumbW, transform: `translateX(${thumbX}px)` }}
        onPointerDown={onThumbDown}
      />
    </div>
  );
};

export const Timeline: React.FC = () => {
  const t = useT();
  const tx = useTx();
  const project = useStore((s) => s.project);
  const ppf = useStore((s) => s.pxPerFrame);
  const selectedClipId = useStore((s) => s.selectedClipId);
  const setZoom = useStore((s) => s.setZoom);
  const showCutMarks = useStore((s) => s.showCutMarks);
  const setShowCutMarks = useStore((s) => s.setShowCutMarks);
  const laneHeight = useStore((s) => s.laneHeight);
  const select = useStore((s) => s.select);
  const tool = useStore((s) => s.tool);
  const setTool = useStore((s) => s.setTool);
  const addTrack = useStore((s) => s.addTrack);
  const removeTrack = useStore((s) => s.removeTrack);
  const toggleTrackHidden = useStore((s) => s.toggleTrackHidden);
  const toggleSolo = useStore((s) => s.toggleSolo);
  const soloIds = useStore((s) => s.soloIds);
  const soloMuted = computeSoloMuted(project.tracks, soloIds);
  const moveTrack = useStore((s) => s.moveTrack);
  const splitClip = useStore((s) => s.splitClip);
  const duplicateClip = useStore((s) => s.duplicateClip);
  const removeClip = useStore((s) => s.removeClip);
  const addClip = useStore((s) => s.addClip);
  const clipboard = useStore((s) => s.clipboard);
  const renameTrack = useStore((s) => s.renameTrack);
  const L = useL();

  const openTrackMenu = (trackId: string, x: number, y: number) => {
    const s = useStore.getState();
    const idx = s.project.tracks.findIndex((x) => x.id === trackId);
    const track = s.project.tracks[idx];
    if (!track) return;
    openContextMenu(
      x,
      y,
      [
        { id: "rename", label: L("重命名轨道…", "Rename track…") },
        {
          id: "hide",
          label: track.hidden ? L("显示轨道", "Show track") : L("隐藏轨道", "Hide track"),
        },
        { id: "s1", sep: true },
        { id: "up", label: L("上移一层", "Move up"), disabled: idx === 0 },
        {
          id: "down",
          label: L("下移一层", "Move down"),
          disabled: idx === s.project.tracks.length - 1,
        },
        { id: "s2", sep: true },
        { id: "del", label: L("删除轨道", "Delete track"), danger: true },
      ],
      (id) => {
        const st = useStore.getState();
        if (id === "rename") {
          const name = window.prompt(L("轨道名称", "Track name"), track.name);
          if (name !== null && name.trim()) renameTrack(trackId, name.trim());
        } else if (id === "hide") toggleTrackHidden(trackId);
        else if (id === "up") moveTrack(trackId, idx - 1);
        else if (id === "down") moveTrack(trackId, idx + 2);
        else if (id === "del") {
          if (
            track.clips.length === 0 ||
            window.confirm(
              t("tl.deleteTrack.confirm", { name: tx(track.name), n: track.clips.length }),
            )
          )
            st.removeTrack(trackId);
        }
      },
    );
  };

  const endFrame = Math.max(1, projectEndFrame(project));
  const contentW = Math.ceil(endFrame * ppf) + RIGHT_PAD;
  /** 适配到当前视口宽度所需的缩放（也是缩放能到的最小值，再小只会留白） */
  const fitPpf = () => {
    const w = scrollerRef.current?.clientWidth;
    return w ? (w - HEADER_W - RIGHT_PAD) / endFrame : 0.05;
  };
  const laneRefs = useRef(new Map<string, HTMLDivElement>());
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  /** 缩放锚点：让指针下的那一帧在缩放后仍停在指针处（PR 手感） */
  const anchorRef = useRef<{ frame: number; clientX: number } | null>(null);
  /** 时间线整体横向拖拽平移中（空白轨面按住拖）；期间播放头不自动抢滚 */
  const [panning, setPanning] = useState(false);
  const panRef = useRef<{ startX: number; startLeft: number } | null>(null);
  useLayoutEffect(() => {
    const a = anchorRef.current;
    const el = scrollerRef.current;
    if (!a || !el) return;
    anchorRef.current = null;
    const box = el.getBoundingClientRect();
    const offset = a.clientX - box.left - HEADER_W;
    el.scrollLeft = Math.max(0, a.frame * ppf - offset);
  }, [ppf]);

  /** 把播放头保持在可视区：滚到左/右缘外时只平移到留一条边距纳入视野，不居中。
   *  退出全屏后播放头对应那一帧可能落在进入全屏前的视野外，这里自动滚到可见位置。 */
  const ensurePlayheadVisible = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const st = useStore.getState();
    const x = HEADER_W + st.playhead * st.pxPerFrame;
    const margin = 70;
    const left = el.scrollLeft;
    const vw = el.clientWidth;
    const max = Math.max(0, el.scrollWidth - vw);
    let target = left;
    if (x - margin < left) target = x - margin;
    else if (x + margin > left + vw) target = x - vw + margin;
    el.scrollLeft = Math.max(0, Math.min(max, target));
  }, []);

  // 播放头移动 / 跟随信号（退出全屏）时保持可见；手动平移期间不抢滚
  useEffect(() => {
    const un = useStore.subscribe((s, prev) => {
      if (panning) return;
      if (s.playhead === prev.playhead && s.followToken === prev.followToken) return;
      ensurePlayheadVisible();
    });
    return un;
  }, [ensurePlayheadVisible, panning]);

  // 时间线上的滚轮全部归软件管，浏览器一个都不许接：
  //  Ctrl/⌘ + 滚轮 = 横向缩放时间线（以指针所在帧为锚点，像 PR）
  //  Alt + 滚轮     = 缩放轨道行高
  //  其余滚轮（纯滚轮 / Shift + 滚轮 / 触控板双指）= 横向平移整条时间线（等价拖滚动条 / 抓手）
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const st = useStore.getState();
      if (e.ctrlKey || e.metaKey) {
        // 阻止浏览器整页缩放（Chrome 触控板捏合也会走到这里）
        e.preventDefault();
        const dir = Math.sign(e.deltaY || e.deltaX * -1) || 1;
        const next = Math.min(10, Math.max(fitPpf(), st.pxPerFrame * (dir < 0 ? 1.15 : 1 / 1.15)));
        if (next === st.pxPerFrame) return;
        const box = el.getBoundingClientRect();
        const frame = Math.max(0, (e.clientX - box.left - HEADER_W + el.scrollLeft) / st.pxPerFrame);
        anchorRef.current = { frame, clientX: e.clientX };
        st.setZoom(next);
        return;
      }
      if (e.altKey) {
        e.preventDefault();
        const step = e.deltaY > 0 ? -4 : 4;
        st.setLaneHeight(st.laneHeight + step);
        return;
      }
      // 横向平移：触控板双指优先用横向位移，鼠标滚轮用纵向位移；Shift+滚轮也并入这里
      e.preventDefault();
      const pan = Math.abs(e.deltaX) >= Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      el.scrollLeft += pan;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const trackIdAt = (clientY: number): string | null => {
    for (const [id, el] of laneRefs.current) {
      const r = el.getBoundingClientRect();
      if (clientY >= r.top && clientY <= r.bottom) return id;
    }
    return null;
  };

  const fit = () => {
    setZoom(fitPpf());
  };

  /** 鼠标横坐标 → 时间线帧号（扣掉左侧轨道头宽度与滚动偏移） */
  const frameAtX = (clientX: number) => {
    const content = scrollerRef.current?.querySelector(".tl-content") as HTMLElement | null;
    const rect = content?.getBoundingClientRect();
    if (!rect) return useStore.getState().playhead;
    return Math.max(0, Math.round((clientX - rect.left - HEADER_W) / ppf));
  };

  /** 时间线空白处 / 时间尺 / 工具栏「⋯ 菜单」共用的一份菜单 */
  const openTimeMenu = (x: number, y: number, frame: number) => {
    openContextMenu(
      x,
      y,
      [
        {
          id: "seek",
          label: L("把播放头放到此处", "Move playhead here"),
          hint: `${(frame / project.fps).toFixed(2)}s`,
        },
        {
          id: "paste",
          label: L("粘贴到此处", "Paste here"),
          hint: `${(frame / project.fps).toFixed(2)}s`,
          disabled: !clipboard,
        },
        { id: "s1", sep: true },
        { id: "addTrack", label: L("新建轨道", "New track") },
        { id: "fit", label: L("缩放到适配全部内容", "Zoom to fit") },
        { id: "s2", sep: true },
        { id: "splitAll", label: L("在播放头分割全部轨道", "Split all tracks at playhead") },
      ],
      (id) => {
        const st = useStore.getState();
        if (id === "seek") st.setPlayhead(frame);
        else if (id === "paste") st.pasteClipAt(null, frame);
        else if (id === "addTrack") st.addTrack();
        else if (id === "fit") fit();
        else if (id === "splitAll") {
          const at = st.playhead;
          for (const tr of st.project.tracks)
            for (const c of [...tr.clips])
              if (at > c.start && at < c.start + c.duration) st.splitClip(c.id, at);
        }
      },
    );
  };

  // —— 轨道拖拽排序：按住轨道头上下拖，蓝线标出插入位，松手落位（一步撤销）——
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  /** 拖动中：被拖轨道 id + 目标插入位（原数组下标，0..tracks.length） */
  const [trackDrag, setTrackDrag] = useState<{ id: string; to: number } | null>(null);

  // —— 时间线整体横向平移：在空白轨面/尺外留白处按住拖拽，等价拖底部横向滚动条 ——
  const onScrollerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const el = scrollerRef.current;
    if (!el) return;
    const t = e.target as HTMLElement;
    // 抓手工具：除按钮/控件/轨道头/裁边/转场框/标尺外，片段与空白轨面都用于平移；
    // 默认箭头：片段、裁边、转场框等各自接管拖拽，只在空白背景平移。
    const kept =
      tool === "hand"
        ? "button, input, select, a, .tl-track-head, .trim, .tr-box, .ruler, .tl-corner, .vol-kf, .clip-menu, .cut-mark"
        : "button, input, select, a, .clip, .trim, .tr-box, .tl-track-head, .ruler, .tl-corner, .vol-kf, .clip-menu, .cut-mark";
    if (t.closest(kept)) return;
    e.preventDefault();
    panRef.current = { startX: e.clientX, startLeft: el.scrollLeft };
    setPanning(true);
    const onMove = (ev: PointerEvent) => {
      if (!panRef.current) return;
      el.scrollLeft = Math.max(0, panRef.current.startLeft - (ev.clientX - panRef.current.startX));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      panRef.current = null;
      setPanning(false);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
  };

  const onTrackHeadDown = (trackId: string) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button")) return; // 👁 / ✕ 照常点击
    e.preventDefault();
    const startY = e.clientY;
    const from = useStore.getState().project.tracks.findIndex((t) => t.id === trackId);
    if (from < 0) return;
    let to = from;
    let dragging = false;
    const onMove = (ev: PointerEvent) => {
      if (!dragging) {
        if (Math.abs(ev.clientY - startY) < 4) return; // 抖动阈值：点一下不算拖
        dragging = true;
        setTrackDrag({ id: trackId, to });
      }
      // 插入位 = 中线在指针上方的轨道数
      let idx = 0;
      for (const t of useStore.getState().project.tracks) {
        const el = rowRefs.current.get(t.id);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (ev.clientY > r.top + r.height / 2) idx++;
      }
      // 指针贴近时间轨上下边时自动滚动，轨道多时能拖到看不见的位置
      const sc = scrollerRef.current;
      if (sc) {
        const r = sc.getBoundingClientRect();
        if (ev.clientY < r.top + 40) sc.scrollTop -= 10;
        else if (ev.clientY > r.bottom - 30) sc.scrollTop += 10;
      }
      if (idx !== to) {
        to = idx;
        setTrackDrag({ id: trackId, to: idx });
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      setTrackDrag(null);
      if (dragging) moveTrack(trackId, to); // 原位落下时 store 内部忽略
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
  };

  /** 插入线在 tl-content 内的 top；落回原位时不画 */
  const dropLineTop = (): number | null => {
    if (!trackDrag) return null;
    const tracks = project.tracks;
    const from = tracks.findIndex((t) => t.id === trackDrag.id);
    if (trackDrag.to === from || trackDrag.to === from + 1) return null;
    if (trackDrag.to < tracks.length) {
      const el = rowRefs.current.get(tracks[trackDrag.to].id);
      return el ? el.offsetTop : null;
    }
    const last = tracks.length ? rowRefs.current.get(tracks[tracks.length - 1].id) : null;
    return last ? last.offsetTop + last.offsetHeight : null;
  };
  const dropTop = dropLineTop();

  return (
    <div
      className={`timeline${trackDrag ? " track-dragging" : ""}${panning ? " panning" : ""}${tool === "hand" ? " tool-hand" : ""}${ppf <= 1 ? " compact" : ""}`}
      style={
        {
          ["--lane-h" as string]: `${laneHeight}px`,
          ["--clip-h" as string]: `${Math.max(18, laneHeight - 10)}px`,
        } as React.CSSProperties
      }
    >
      <div className="tl-toolbar">
        <button
          className="btn"
          disabled={!selectedClipId}
          title={t("tl.split.title")}
          onClick={() =>
            selectedClipId && splitClip(selectedClipId, useStore.getState().playhead)
          }
        >
          {t("tl.split")}
        </button>
        <button
          className="btn"
          disabled={!selectedClipId}
          title={t("tl.dup.title")}
          onClick={() => selectedClipId && duplicateClip(selectedClipId)}
        >
          {t("tl.dup")}
        </button>
        <button
          className="btn"
          disabled={!selectedClipId}
          title={t("tl.del.title")}
          onClick={() => selectedClipId && removeClip(selectedClipId)}
        >
          {t("tl.del")}
        </button>
        <button
          className={`btn${tool === "hand" ? " on" : ""}`}
          title={L(
            "抓手工具：按住拖拽平移时间线（H 切换，按 V 回到箭头）",
            "Hand tool: drag to pan the timeline (H toggles, V returns to arrow)",
          )}
          onClick={() => setTool(tool === "hand" ? "arrow" : "hand")}
        >
          ✋ {L("抓手", "Hand")}
        </button>
        <span className="tl-sep" />
        <button className="btn" onClick={addTrack} title={t("tl.addTrack.title")}>
          {t("tl.addTrack")}
        </button>
        <button
          className="btn"
          title={L("时间线菜单（和右键同一份）", "Timeline menu (same as right-click)")}
          onClick={(e) => {
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            openTimeMenu(r.left, r.bottom + 4, useStore.getState().playhead);
          }}
        >
          ⋯ {L("菜单", "Menu")}
        </button>
        <span style={{ marginLeft: "auto" }} />
        <button
          className={`btn${showCutMarks ? " on" : ""}`}
          title={L(
            "显示/隐藏时间线上的硬切（0 帧）标记；关掉后只留下真正的转场框",
            "Show/hide hard-cut (0f) marks; off = only real transitions remain",
          )}
          onClick={() => setShowCutMarks(!showCutMarks)}
        >
          {showCutMarks ? "✕ " : "· "}
          {L("硬切标记", "Cut marks")}
        </button>
        <button className="btn" onClick={fit} title={t("tl.fit.title")}>
          {t("tl.fit")}
        </button>
        <span className="dim">{t("tl.zoom")}</span>
        <input
          type="range"
          min={fitPpf()}
          max={8}
          step={0.05}
          value={ppf}
          title={L(
            "Ctrl/⌘ + 滚轮 = 以指针为锚点缩放时间线；Alt + 滚轮 = 缩放轨道行高",
            "Ctrl/Cmd+wheel = zoom timeline at cursor; Alt+wheel = track height",
          )}
          onChange={(e) => {
            const v = Number(e.target.value);
            setZoom(Math.min(10, Math.max(fitPpf(), v)));
          }}
          style={{ width: 120 }}
        />
      </div>

      <div
        className="tl-scroller"
        ref={scrollerRef}
        onPointerDown={onScrollerDown}
        onContextMenu={(e) => {
          // 片段 / 轨道 / 轨道头已各自接管（它们会 stopPropagation 或刚开过菜单），
          // 这里接管时间尺、空白区、轨道下方的留白——时间线上任何一处右键都有菜单
          if (menuJustOpened()) return;
          e.preventDefault();
          openTimeMenu(e.clientX, e.clientY, frameAtX(e.clientX));
        }}
      >
        <div className="tl-content" style={{ width: contentW + HEADER_W }}>
          <div className="tl-ruler-row">
            <div className="tl-corner" style={{ width: HEADER_W }} />
            <Ruler durationFrames={endFrame} contentW={contentW} />
          </div>

          {project.tracks.map((track) => (
            <div
              className={`tl-row${trackDrag?.id === track.id ? " dragging" : ""}`}
              key={track.id}
              ref={(el) => {
                if (el) rowRefs.current.set(track.id, el);
                else rowRefs.current.delete(track.id);
              }}
            >
              <div
                className={`tl-track-head kind-${trackKindOf(track.name, track.clips[0]?.label ?? "")}`}
                style={{ width: HEADER_W }}
                title={t("tl.reorder.title")}
                onPointerDown={onTrackHeadDown(track.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openTrackMenu(track.id, e.clientX, e.clientY);
                }}
              >
                <span className="track-grip" aria-hidden>
                  ⋮⋮
                </span>
                <span className="track-name" title={tx(track.name)}>
                  {tx(track.name)}
                </span>
                <span className="track-actions">
                  <button
                    className="mini"
                    title={L("轨道菜单", "Track menu")}
                    onClick={(e) => {
                      e.stopPropagation();
                      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                      openTrackMenu(track.id, r.left, r.bottom + 4);
                    }}
                  >
                    ⋮
                  </button>
                  <button
                    className={`mini solo-btn${soloIds.includes(track.id) ? " solo-on" : ""}`}
                    title={
                      soloIds.includes(track.id)
                        ? L("取消独奏", "Unsolo")
                        : L("独奏：只听/只看这一轨", "Solo")
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSolo(track.id);
                    }}
                  >
                    S
                  </button>
                  <button
                    className="mini"
                    title={track.hidden ? t("tl.showTrack") : t("tl.hideTrack")}
                    onClick={() => toggleTrackHidden(track.id)}
                  >
                    {track.hidden ? "🚫" : "👁"}
                  </button>
                  <button
                    className="mini"
                    title={t("tl.deleteTrack")}
                    onClick={() => {
                      if (
                        track.clips.length === 0 ||
                        window.confirm(t("tl.deleteTrack.confirm", { name: tx(track.name), n: track.clips.length }))
                      )
                        removeTrack(track.id);
                    }}
                  >
                    ✕
                  </button>
                </span>
              </div>
              <div
                className={`tl-lane${track.hidden ? " hidden-track" : ""}${soloMuted.has(track.id) ? " solo-muted" : ""}`}
                ref={(el) => {
                  if (el) laneRefs.current.set(track.id, el);
                  else laneRefs.current.delete(track.id);
                }}
                style={{ width: contentW }}
                onPointerDown={(e) => {
                  // 仅左键在空轨面取消选中；右键（button=2）是弹片段菜单，不能在这里清掉选中态
                  if (e.button === 0) select(null);
                }}
                onContextMenu={(e) => {
                  // 片段 / 轨道头已在子级接管并开过菜单 → 不覆盖它们的片段菜单
                  if (menuJustOpened()) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const frame = Math.max(0, Math.round((e.clientX - rect.left) / ppf));
                  openContextMenu(
                    e.clientX,
                    e.clientY,
                    [
                      {
                        id: "paste",
                        label: L("粘贴到此处", "Paste here"),
                        hint: `${(frame / project.fps).toFixed(2)}s`,
                        disabled: !clipboard,
                      },
                      { id: "s1", sep: true },
                      { id: "addTrack", label: L("新建轨道", "New track") },
                      { id: "splitAll", label: L("在播放头分割本轨全部片段", "Split all clips at playhead") },
                    ],
                    (id) => {
                      const st = useStore.getState();
                      if (id === "paste") st.pasteClipAt(track.id, frame);
                      else if (id === "addTrack") st.addTrack();
                      else if (id === "splitAll") {
                        const at = st.playhead;
                        for (const c of [...track.clips])
                          if (at > c.start && at < c.start + c.duration) st.splitClip(c.id, at);
                      }
                    },
                  );
                }}
                onDragOver={(e) => {
                  if (
                    e.dataTransfer.types.includes(DRAG_MIME) ||
                    e.dataTransfer.types.includes(TRANS_MIME)
                  ) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "copy";
                  }
                }}
                onDrop={(e) => {
                  // 转场模板拖进来：落到本轨最近的切点上
                  const kind = e.dataTransfer.getData(TRANS_MIME);
                  if (e.dataTransfer.types.includes(TRANS_MIME)) {
                    e.preventDefault();
                    const rect = e.currentTarget.getBoundingClientRect();
                    const frame = Math.max(0, Math.round((e.clientX - rect.left) / ppf));
                    const boxes = transitionBoxes(useStore.getState().project.tracks.find((t) => t.id === track.id) ?? track);
                    const near = boxes.sort(
                      (a, b) => Math.abs(a.cut - frame) - Math.abs(b.cut - frame),
                    )[0];
                    if (near) {
                      useStore.getState().selectTransition(near.cur.id);
                      applyTransitionTemplate(near.cur, kind);
                    }
                    return;
                  }
                  const payload = readDragPayload(e);
                  if (!payload) return;
                  e.preventDefault();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const frame = Math.max(0, Math.round((e.clientX - rect.left) / ppf));
                  addClip(payload.cardId, track.id, frame, {
                    props: payload.props,
                    label: payload.label,
                    duration: payload.duration,
                  });
                }}
              >
                {track.clips.map((clip) => (
                  <ClipView key={clip.id} clip={clip} trackId={track.id} trackIdAt={trackIdAt} />
                ))}
                <TransitionBoxes track={track} ppf={ppf} />
              </div>
            </div>
          ))}

          {dropTop !== null && <div className="track-drop-line" style={{ top: dropTop - 1 }} />}
          <PlayheadLine />
        </div>
      </div>
      <HScrollbar scroller={scrollerRef} ppf={ppf} />
    </div>
  );
};
