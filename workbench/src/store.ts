import { create } from "zustand";
import type { ClipData, ProjectData, TrackData } from "./types";
import { keepKeyframes, splitKeyframes, uid } from "./types";
import { CARDS } from "./cards/registry";
import { clipDefaultsFor } from "./cards/types";
import { demoProject } from "./demoProject";
import { MANIFEST } from "./cards/projectCards";
import { manifestKey } from "./cards/manifest";
import { buildProjectFromManifest } from "./projectImport";
import { upgradeLegacyTheme } from './theme';
import { t } from "./i18n";
import { findLinkCandidate, linkCaptionsToVoice, linkPartners } from "./linking";

export { projectDuration } from "./types";

const STORAGE_KEY = "shotcraft-workbench-project-v1";

const loadSaved = (): ProjectData | null => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as ProjectData;
      if (p && Array.isArray(p.tracks)) return p;
    }
  } catch {
    /* 损坏的存档直接回退 */
  }
  return null;
};

/** 初始工程：
 *  - URL 带 `?import=project`（scripts/open.mjs 交付后打开时加）且已链接成片：
 *    存档不是这一版成片（清单内容哈希不同，见 manifestKey）就按清单重新导入，
 *    旧存档压进撤销栈（⌘Z 可找回改动）；是这一版的保留用户改动
 *  - 否则读存档；没有存档时用演示工程 */
const loadInitial = (): { project: ProjectData; past: ProjectData[]; imported: boolean } => {
  const raw = loadSaved();
  const saved = raw ? upgradeLegacyTheme(raw, MANIFEST, CARDS) : null;
  const params = new URLSearchParams(window.location.search);
  if (params.get("import") === "project" && MANIFEST) {
    window.history.replaceState(null, "", window.location.pathname);
    if (saved?.source !== manifestKey(MANIFEST))
      return {
        project: linkCaptionsToVoice(buildProjectFromManifest(MANIFEST)),
        past: saved ? [saved] : [],
        imported: true,
      };
  }
  // 老存档里字幕 / 解说还是散的：补一次自动成组
  return { project: linkCaptionsToVoice(saved ?? demoProject()), past: [], imported: false };
};
const initial = loadInitial();

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

export const findClip = (
  project: ProjectData,
  clipId: string,
): { track: TrackData; clip: ClipData } | null => {
  for (const track of project.tracks) {
    const clip = track.clips.find((c) => c.id === clipId);
    if (clip) return { track, clip };
  }
  return null;
};

/** 素材库点击预览：卡片走 Player 实时预览，文件走原生 video/img/audio */
export type PreviewItem =
  | { kind: "card"; cardId: string }
  | { kind: "video" | "image" | "audio"; file: string; label: string }
  | null;

interface WorkbenchState {
  project: ProjectData;
  selectedClipId: string | null;
  /** 选中的「转场」：存的是后一段素材的 clip id（转场参数挂在它身上） */
  selectedTransition: string | null;
  playhead: number;
  playing: boolean;
  pxPerFrame: number;
  /** 轨道行高（px）：Alt+滚轮调整，像 PR 里拉高时间线 */
  laneHeight: number;
  previewItem: PreviewItem;
  past: ProjectData[];
  future: ProjectData[];
  /** 剪贴板（复制/剪切后的片段） */
  clipboard: ClipData | null;
  /** 转场参数剪贴板（类型/帧数/缓动） */
  transitionClipboard: { transKind: string; transFrames: string; transEase: string } | null;
  /** 时间线上是否显示「硬切」标记（=0 帧的那个细标记）。关掉后时间线只剩真正的转场框 */
  showCutMarks: boolean;

  /** 一次编辑手势开始前调用：压入撤销快照 */
  commit: () => void;
  undo: () => void;
  redo: () => void;

  setProject: (p: ProjectData) => void;
  /** Live palette edit; the caller commits once at the start of a gesture. */
  setThemeColors: (colors: ProjectData["themeColors"]) => void;
  select: (id: string | null) => void;
  /** 选中某个切点上的转场（clip id = 后一段素材） */
  selectTransition: (clipId: string | null) => void;
  setPlayhead: (f: number) => void;
  setPlaying: (b: boolean) => void;
  setZoom: (pxPerFrame: number) => void;
  setLaneHeight: (px: number) => void;
  setPreview: (p: PreviewItem) => void;

  addTrack: () => void;
  removeTrack: (trackId: string) => void;
  toggleTrackHidden: (trackId: string) => void;
  /** 拖拽排序：把轨道移到插入位 toIndex（按原数组下标：0 = 最上层，tracks.length = 最下层） */
  moveTrack: (trackId: string, toIndex: number) => void;

  addClip: (
    cardId: string,
    trackId?: string,
    at?: number,
    extra?: { props?: Record<string, unknown>; label?: string; duration?: number },
  ) => void;
  updateClip: (clipId: string, patch: Partial<ClipData>) => void;
  updateClipProps: (clipId: string, propPatch: Record<string, unknown>) => void;
  removeClip: (clipId: string) => void;
  /** 断开字幕 ↔ 解说的链接（整组解绑） */
  breakLink: (clipId: string) => void;
  /** 重新链接：按时间重叠找回另一半 */
  relinkClip: (clipId: string) => void;
  splitClip: (clipId: string, atFrame: number) => void;
  duplicateClip: (clipId: string) => void;
  moveClipToTrack: (clipId: string, trackId: string) => void;
  /** 复制（或剪切）到剪贴板 */
  copyClip: (clipId: string, cut?: boolean) => void;
  /** 把一个切点的转场参数（类型/帧数/缓动）复制到转场剪贴板 */
  copyTransition: (clipId: string) => void;
  /** 把转场剪贴板贴到另一个切点 */
  pasteTransition: (clipId: string) => void;
  /** 显示 / 隐藏时间线上的硬切标记 */
  setShowCutMarks: (v: boolean) => void;
  /** 全片切点统一运镜接续方式（'continuous' | 'settle'），只影响带 autoFrames 的镜头段 */
  setAllMotionContinuity: (v: string) => void;
  /** 粘贴到指定轨道的指定帧；缺省落到播放头 + 最下层轨道 */
  pasteClipAt: (trackId: string | null, at: number) => void;
  renameTrack: (trackId: string, name: string) => void;
}

const mutateProject = (
  project: ProjectData,
  fn: (draft: ProjectData) => void,
): ProjectData => {
  const draft = clone(project);
  fn(draft);
  return draft;
};

export const useStore = create<WorkbenchState>((set, get) => ({
  project: initial.project,
  selectedClipId: null,
  selectedTransition: null,
  playhead: 0,
  playing: false,
  pxPerFrame: 2,
  laneHeight: 56,
  previewItem: null,
  past: initial.past,
  future: [],
  clipboard: null,
  transitionClipboard: null,
  showCutMarks: true,

  commit: () =>
    set((s) => ({ past: [...s.past.slice(-49), clone(s.project)], future: [] })),

  undo: () =>
    set((s) => {
      if (!s.past.length) return s;
      const prev = s.past[s.past.length - 1];
      return {
        project: prev,
        past: s.past.slice(0, -1),
        future: [clone(s.project), ...s.future.slice(0, 49)],
        selectedClipId: null,
  selectedTransition: null,
      };
    }),

  redo: () =>
    set((s) => {
      if (!s.future.length) return s;
      const next = s.future[0];
      return {
        project: next,
        past: [...s.past.slice(-49), clone(s.project)],
        future: s.future.slice(1),
        selectedClipId: null,
  selectedTransition: null,
      };
    }),

  setProject: (p) => {
    get().commit();
    set({ project: upgradeLegacyTheme(p, MANIFEST, CARDS), selectedClipId: null });
  },
  setThemeColors: (themeColors) =>
    set((s) => ({ project: { ...s.project, themeColors }, previewItem: null })),
  select: (id) => set({ selectedClipId: id, selectedTransition: null }),

  selectTransition: (clipId) => set({ selectedTransition: clipId, selectedClipId: null }),
  setPlayhead: (f) => set({ playhead: Math.max(0, Math.round(f)) }),
  setPlaying: (b) => set({ playing: b }),
  setZoom: (pxPerFrame) =>
    set({ pxPerFrame: Math.min(10, Math.max(0.3, pxPerFrame)) }),
  setLaneHeight: (px) => set({ laneHeight: Math.min(160, Math.max(34, Math.round(px))) }),
  setPreview: (p) => set({ previewItem: p }),

  addTrack: () => {
    get().commit();
    set((s) => ({
      project: mutateProject(s.project, (d) => {
        d.tracks.unshift({ id: uid("track"), name: t("track.new", { n: d.tracks.length + 1 }), clips: [] });
      }),
    }));
  },

  removeTrack: (trackId) => {
    get().commit();
    set((s) => ({
      project: mutateProject(s.project, (d) => {
        d.tracks = d.tracks.filter((t) => t.id !== trackId);
      }),
      selectedClipId: null,
  selectedTransition: null,
    }));
  },

  toggleTrackHidden: (trackId) => {
    get().commit();
    set((s) => ({
      project: mutateProject(s.project, (d) => {
        const t = d.tracks.find((t) => t.id === trackId);
        if (t) t.hidden = !t.hidden;
      }),
    }));
  },

  moveTrack: (trackId, toIndex) => {
    const tracks = get().project.tracks;
    const from = tracks.findIndex((t) => t.id === trackId);
    const to = Math.max(0, Math.min(tracks.length, Math.round(toIndex)));
    // 插到自己前面或紧跟自己后面 = 原位，不记撤销
    if (from < 0 || to === from || to === from + 1) return;
    get().commit();
    set((s) => ({
      project: mutateProject(s.project, (d) => {
        const [t] = d.tracks.splice(from, 1);
        d.tracks.splice(to > from ? to - 1 : to, 0, t);
      }),
    }));
  },

  addClip: (cardId, trackId, at, extra) => {
    const card = CARDS[cardId];
    if (!card) return;
    get().commit();
    const newId = uid("clip");
    set((s) => ({
      project: mutateProject(s.project, (d) => {
        const track =
          d.tracks.find((t) => t.id === trackId) ?? d.tracks[d.tracks.length - 1];
        if (!track) return;
        // 卡片按自己的 sourceFps 编排（卡片库 30、成片单元 = 清单 fps）；工程 fps 不同时换算时长 +
        // 反向变速，播放速度不变；媒体卡（realtime）只换算时长、不变速。
        // 拖拽负载里的 duration（素材库给视频 / 音频的默认长度）与 durationInFrames 同口径，一并换算
        const { duration, speed } = clipDefaultsFor(card, d.fps, extra?.duration);
        track.clips.push({
          id: newId,
          cardId,
          start: Math.max(0, Math.round(at ?? s.playhead)),
          duration,
          inOffset: 0,
          speed,
          opacity: 1,
          scale: 1,
          x: 0,
          y: 0,
          props: extra?.props ?? {},
          label: extra?.label,
        });
      }),
      selectedClipId: newId,
    }));
  },

  updateClip: (clipId, patch) =>
    set((s) => ({
      project: mutateProject(s.project, (d) => {
        const hit = findClip(d, clipId);
        if (!hit) return;
        const before = { start: hit.clip.start, duration: hit.clip.duration, inOffset: hit.clip.inOffset };
        Object.assign(hit.clip, patch);
        // 字幕 ↔ 解说是链接的：时间上的改动同步到对方（按增量位移，长度差异保留）
        if (!hit.clip.linkId) return;
        const dStart = hit.clip.start - before.start;
        const dDur = hit.clip.duration - before.duration;
        const dIn = hit.clip.inOffset - before.inOffset;
        if (!dStart && !dDur && !dIn) return;
        for (const t of d.tracks)
          for (const c of t.clips) {
            if (c.id === clipId || c.linkId !== hit.clip.linkId) continue;
            c.start = Math.max(0, c.start + dStart);
            c.duration = Math.max(2, c.duration + dDur);
            c.inOffset = Math.max(0, c.inOffset + dIn);
          }
      }),
    })),

  updateClipProps: (clipId, propPatch) =>
    set((s) => ({
      project: mutateProject(s.project, (d) => {
        const hit = findClip(d, clipId);
        if (hit) hit.clip.props = { ...hit.clip.props, ...propPatch };
      }),
    })),

  removeClip: (clipId) => {
    get().commit();
    set((s) => {
      // 链接的字幕/解说要一起删（PR 的链接媒体行为）；只删一侧会留下孤立的另一半
      const partnerIds = new Set(linkPartners(s.project, clipId).map((c) => c.id));
      partnerIds.add(clipId);
      return {
        project: mutateProject(s.project, (d) => {
          for (const t of d.tracks) t.clips = t.clips.filter((c) => !partnerIds.has(c.id));
        }),
        selectedClipId: s.selectedClipId && partnerIds.has(s.selectedClipId) ? null : s.selectedClipId,
      };
    });
  },

  /** 断开链接：整组一起解绑（字幕与解说各自独立） */
  breakLink: (clipId) => {
    const s = get();
    const partners = linkPartners(s.project, clipId);
    const me = findClip(s.project, clipId);
    if (!me?.clip.linkId) return;
    s.commit();
    const ids = new Set([clipId, ...partners.map((c) => c.id)]);
    set((st) => ({
      project: mutateProject(st.project, (d) => {
        for (const t of d.tracks)
          for (const c of t.clips) if (ids.has(c.id)) delete c.linkId;
      }),
    }));
  },

  /** 重新链接：按时间重叠找回另一半，重新绑成一组 */
  relinkClip: (clipId) => {
    const s = get();
    const cand = findLinkCandidate(s.project, clipId);
    if (!cand) return;
    s.commit();
    const id = uid("link");
    const ids = new Set([clipId, cand.id]);
    set((st) => ({
      project: mutateProject(st.project, (d) => {
        for (const t of d.tracks)
          for (const c of t.clips) if (ids.has(c.id)) c.linkId = id;
      }),
    }));
  },

  splitClip: (clipId, atFrame) => {
    const hit = findClip(get().project, clipId);
    if (!hit) return;
    const { clip } = hit;
    const local = Math.round(atFrame - clip.start);
    if (local <= 0 || local >= clip.duration) return;
    get().commit();
    const rightId = uid("clip");
    const rightLinkId = uid("link");
    set((s) => ({
      project: mutateProject(s.project, (d) => {
        const h = findClip(d, clipId);
        if (!h) return;
        const left = h.clip;
        const right: ClipData = {
          ...clone(left),
          id: rightId,
          start: left.start + local,
          duration: left.duration - local,
          inOffset: left.inOffset + local * left.speed,
          linkId: left.linkId ? rightLinkId : undefined,
          // 音量自动化跟着切开：左半留 ≤切点 的关键帧，右半的帧号整体前移
          volumeKeyframes: left.volumeKeyframes
            ? splitKeyframes(left.volumeKeyframes, local, left.duration)
            : undefined,
        };
        left.duration = local;
        if (left.volumeKeyframes) left.volumeKeyframes = keepKeyframes(left.volumeKeyframes, 0, local);
        h.track.clips.push(right);
        // 链接的解说要跟着在同一帧切开，切完各自成组（左半归左半、右半归右半）
        if (left.linkId) {
          const adds: { track: (typeof d.tracks)[number]; clip: ClipData }[] = [];
          for (const t of d.tracks)
            for (const c of t.clips) {
              if (c.id === clipId || c.linkId !== left.linkId) continue;
              const lf = Math.round(atFrame - c.start);
              if (lf <= 0 || lf >= c.duration) continue;
              adds.push({
                track: t,
                clip: {
                  ...clone(c),
                  id: uid("clip"),
                  start: c.start + lf,
                  duration: c.duration - lf,
                  inOffset: c.inOffset + lf * c.speed,
                  linkId: rightLinkId,
                },
              });
              c.duration = lf;
            }
          for (const a of adds) a.track.clips.push(a.clip);
        }
      }),
      selectedClipId: rightId,
    }));
  },

  duplicateClip: (clipId) => {
    const hit = findClip(get().project, clipId);
    if (!hit) return;
    get().commit();
    const newId = uid("clip");
    set((s) => ({
      project: mutateProject(s.project, (d) => {
        const h = findClip(d, clipId);
        if (!h) return;
        const copy: ClipData = {
          ...clone(h.clip),
          id: newId,
          start: h.clip.start + h.clip.duration,
          // 副本不继承链接组：原件动的时候副本不该跟着跑
          linkId: undefined,
        };
        h.track.clips.push(copy);
      }),
      selectedClipId: newId,
    }));
  },

  moveClipToTrack: (clipId, trackId) =>
    set((s) => ({
      project: mutateProject(s.project, (d) => {
        const hit = findClip(d, clipId);
        const target = d.tracks.find((t) => t.id === trackId);
        if (!hit || !target || hit.track.id === trackId) return;
        hit.track.clips = hit.track.clips.filter((c) => c.id !== clipId);
        target.clips.push(hit.clip);
      }),
    })),

  copyClip: (clipId, cut) => {
    const hit = findClip(get().project, clipId);
    if (!hit) return;
    set({ clipboard: clone(hit.clip) });
    if (cut) get().removeClip(clipId);
  },

  copyTransition: (clipId) => {
    const hit = findClip(get().project, clipId);
    if (!hit) return;
    const p = hit.clip.props ?? {};
    set({
      transitionClipboard: {
        transKind: String(p.transKind ?? ""),
        transFrames: String(p.transFrames ?? ""),
        transEase: String(p.transEase ?? ""),
      },
    });
  },

  pasteTransition: (clipId) => {
    const cb = get().transitionClipboard;
    if (!cb) return;
    get().commit();
    set((s) => ({
      project: mutateProject(s.project, (d) => {
        const hit = findClip(d, clipId);
        if (hit) hit.clip.props = { ...hit.clip.props, ...cb };
      }),
    }));
  },

  setShowCutMarks: (v) => set({ showCutMarks: v }),

  setAllMotionContinuity: (v) => {
    get().commit();
    set((s) => ({
      project: mutateProject(s.project, (d) => {
        for (const track of d.tracks)
          for (const clip of track.clips)
            if (clip.props && "autoFrames" in clip.props) clip.props.motionContinuity = v;
      }),
    }));
  },

  pasteClipAt: (trackId, at) => {
    const cb = get().clipboard;
    if (!cb) return;
    get().commit();
    const newId = uid("clip");
    set((s) => ({
      project: mutateProject(s.project, (d) => {
        const track = d.tracks.find((t) => t.id === trackId) ?? d.tracks[d.tracks.length - 1];
        if (!track) return;
        // 粘贴出来的是一份独立片段：不能继承链接组，否则动一下会带着原件一起跑
        track.clips.push({ ...clone(cb), id: newId, start: Math.max(0, Math.round(at)), linkId: undefined });
      }),
      selectedClipId: newId,
    }));
  },

  renameTrack: (trackId, name) => {
    get().commit();
    set((s) => ({
      project: mutateProject(s.project, (d) => {
        const t = d.tracks.find((x) => x.id === trackId);
        if (t) t.name = name;
      }),
    }));
  },
}));

// —— 自动保存：每次改动 800ms 防抖落 localStorage；关页/切后台时立即落盘 ——
let saveTimer: ReturnType<typeof setTimeout> | undefined;
const flushSave = () => {
  clearTimeout(saveTimer);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(useStore.getState().project));
  } catch {
    /* 存储满/隐私模式：忽略 */
  }
};
useStore.subscribe((s, prev) => {
  if (s.project === prev.project) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 800);
});
window.addEventListener("beforeunload", flushSave);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushSave();
});
// 按清单重新导入的工程立即落盘：否则不改任何东西就刷新会退回旧存档
if (initial.imported) flushSave();

export const resetProject = () => {
  useStore.getState().setProject(demoProject());
};

/** 按已链接成片工程的清单重新导入（一步撤销） */
export const importProject = () => {
  if (!MANIFEST) return;
  useStore.getState().setProject(linkCaptionsToVoice(buildProjectFromManifest(MANIFEST)));
};
