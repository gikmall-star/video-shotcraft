import React from "react";
import type { ClipData, TrackData } from "../types";
import { CARDS } from "../cards/registry";
import { useStore } from "../store";
import { openContextMenu, useL } from "../ui/overlays";
/** 时间线转场框：两段素材交界处的半透明框（PR 式）。
 *
 * 数据模型：转场参数挂在**后一段素材的 props**（transKind / transFrames），
 * 因为成片渲染里「入场转场」本来就在后一个镜头内部展开；框只是它的可视化 + 可拖拽入口。
 * - transFrames = ''  → 原片自动（按镜头时长的 35% clamp 8..N），框画成虚线、标「自动」
 * - transFrames = 0   → 硬切，框不画
 * - transFrames = n   → 前一段尾 n 帧淡出 + 这一段头 n 帧淡入，框宽 = 2n 帧，跨在切点上
 */

export const TRANS_MIME = "application/x-shotcraft-transition";
/** 默认转场帧数（从模板拖进时间线时用） */
export const DEFAULT_TRANS_FRAMES = 12;
const MAX_TRANS_FRAMES = 60;

/** 转场模板清单（工作台内置，对标剪映常用转场）：渲染层 Composition.tsx 逐类实现。
 *  顺序即面板/右键菜单里的分组展示顺序：基础叠化 → 擦除 → 滑动 → 缩放模糊 → 创意。 */
const TRANSITION_TEMPLATES = [
  // 基础叠化
  { value: "dissolve", label: "标准叠化 Dissolve" },
  { value: "softReveal", label: "软揭示 SoftReveal" },
  { value: "flashWhite", label: "闪白 FlashWhite" },
  // 擦除
  { value: "wipeLeft", label: "左擦除 WipeLeft" },
  { value: "wipeRight", label: "右擦除 WipeRight" },
  { value: "wipeUp", label: "上擦除 WipeUp" },
  { value: "wipeDown", label: "下擦除 WipeDown" },
  { value: "diagonalWipe", label: "对角擦除 DiagonalWipe" },
  { value: "maskReveal", label: "圆形揭示 MaskReveal" },
  { value: "rectReveal", label: "矩形揭示 RectReveal" },
  // 滑动
  { value: "slideUp", label: "上滑 SlideUp" },
  { value: "slideDown", label: "下滑 SlideDown" },
  { value: "slideLeft", label: "左滑 SlideLeft" },
  { value: "slideRight", label: "右滑 SlideRight" },
  // 缩放 / 模糊
  { value: "zoomBlur", label: "推拉模糊 ZoomBlur" },
  { value: "zoomIn", label: "推近 ZoomIn" },
  { value: "zoomOut", label: "拉远 ZoomOut" },
  { value: "blurFade", label: "模糊叠化 BlurFade" },
  { value: "swirlBlur", label: "漩涡模糊 SwirlBlur" },
  { value: "rotateIn", label: "旋转入场 RotateIn" },
  // 创意
  { value: "blinds", label: "百叶窗 Blinds" },
  { value: "flipPage", label: "翻页 FlipPage" },
];

export const transitionTemplates = (): { value: string; label: string }[] =>
  TRANSITION_TEMPLATES;

/** 这一段素材能不能挂转场（清单里声明了 transFrames 属性） */
export const hasTransitionProps = (clip: ClipData): boolean => {
  const card = CARDS[clip.cardId];
  return !!card?.schema.some((f) => f.key === "transFrames");
};

export const transFramesOf = (clip: ClipData): { frames: number | null; explicit: boolean } => {
  const raw = clip.props?.transFrames;
  if (raw === undefined || raw === null || String(raw).trim() === "") return { frames: null, explicit: false };
  const n = Number(raw);
  return Number.isFinite(n) ? { frames: Math.max(0, n), explicit: true } : { frames: null, explicit: false };
};

export type TransitionBox = {
  /** 切点帧 */
  cut: number;
  prev: ClipData;
  cur: ClipData;
  /** 参与渲染的帧数（自动时按原片默认估一个 12 帧画） */
  frames: number;
  explicit: boolean;
  kind: string;
};

/** 一条轨道上所有可编辑的转场（相邻且首尾相接的片段交界） */
export const transitionBoxes = (track: TrackData): TransitionBox[] => {
  const sorted = [...track.clips].sort((a, b) => a.start - b.start);
  const out: TransitionBox[] = [];
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    if (Math.abs(cur.start - (prev.start + prev.duration)) > 1) continue;
    if (!hasTransitionProps(cur)) continue;
    const { frames, explicit } = transFramesOf(cur);
    const autoFrames = Number(cur.props?.autoFrames ?? 0);
    out.push({
      cut: cur.start,
      prev,
      cur,
      frames: explicit ? (frames as number) : autoFrames > 0 ? autoFrames : DEFAULT_TRANS_FRAMES,
      explicit,
      // 没手动改过时，显示原片（AI 编排）在那个切点真正用的转场
      kind: String(cur.props?.transKind ?? "") || String(cur.props?.autoKind ?? ""),
    });
  }
  return out;
};

/** 给某段素材设置转场（n 帧；kind 不给就只改帧数） */
export const applyTransition = (clipId: string, kind: string | null, frames?: number) => {
  const st = useStore.getState();
  st.commit();
  const patch: Record<string, unknown> = {};
  if (kind !== null) patch.transKind = kind;
  if (frames !== undefined) patch.transFrames = String(Math.max(0, Math.round(frames)));
  st.updateClipProps(clipId, patch);
};

/** 把模板拖/点到切点时该给多少帧：
 *  - 这一段已经手改过且 >0  → 保留它的长度
 *  - 否则用原片（AI 编排）在这个切点的真实帧数
 *  - 都没有才退回 DEFAULT_TRANS_FRAMES
 *  关键：绝不会落成 0 帧——0 帧在时间线上就是一条线，等于“白拖了”。 */
export const dropFramesFor = (clip: ClipData): number => {
  const { frames, explicit } = transFramesOf(clip);
  if (explicit && (frames as number) > 0) return frames as number;
  const auto = Number(clip.props?.autoFrames ?? 0);
  if (Number.isFinite(auto) && auto > 0) return auto;
  return DEFAULT_TRANS_FRAMES;
};

/** 拖一个转场模板到某个切点（kind = '' 表示恢复原片自动，'hardCut' 表示硬切） */
export const applyTransitionTemplate = (clip: ClipData, kind: string) => {
  if (kind === "hardCut") return applyTransition(clip.id, null, 0);
  if (kind === "") return applyTransition(clip.id, null, undefined);
  return applyTransition(clip.id, kind, dropFramesFor(clip));
};

const kindLabel = (value: string, L: (zh: string, en: string) => string): string => {
  if (!value) return L("原片自动", "Auto (film)");
  const hit = transitionTemplates().find((tpl) => tpl.value === value);
  return hit ? hit.label : value;
};

const BoxView: React.FC<{ box: TransitionBox; ppf: number }> = ({ box, ppf }) => {
  const L = useL();
  const fps = useStore((s) => s.project.fps);
  const selected = useStore((s) => s.selectedTransition === box.cur.id);
  const selectTransition = useStore((s) => s.selectTransition);
  const isCut = box.frames === 0;
  /** 真实像素宽度（帧数 × 2 × 缩放）；缩得很小时保底 30px，
   *  否则 12 帧在「适配全片」这种视角下只有 7px，看起来就是一条线——这正是“拖进来只出现一根线”的根因 */
  const realW = box.frames * 2 * ppf;
  const tiny = !isCut && realW < 26;
  // 缩到 compact（适配全片）时去掉 26px 保底宽，转场框按真实帧宽缩成细条
  const widthPx = isCut ? 0 : Math.max(ppf < 1 ? 7 : 26, realW);
  const leftPx = isCut ? box.cut * ppf : box.cut * ppf - widthPx / 2;

  const openMenu = (x: number, y: number) => {
    useStore.getState().selectTransition(box.cur.id);
    const templates = transitionTemplates();
    openContextMenu(
      x,
      y,
      [
        { id: "head", label: L("转场类型", "Transition"), disabled: true },
        ...templates.map((tpl) => ({
          id: `k:${tpl.value}`,
          label: `${box.kind === tpl.value ? "✓ " : "   "}${tpl.label}`,
        })),
        { id: "s0", sep: true },
        { id: "k:", label: L("恢复原片自动", "Restore auto") },
        { id: "d0", label: L("删除转场（硬切）", "Remove transition (hard cut)"), danger: true },
        { id: "s1", sep: true },
        { id: "copyT", label: L("复制这个转场的参数", "Copy transition params") },
        {
          id: "pasteT",
          label: L("把复制的转场贴到这里", "Paste transition here"),
          disabled: !useStore.getState().transitionClipboard,
        },
        { id: "s2", sep: true },
        { id: "longer", label: L("加长 4 帧", "Longer +4f") },
        { id: "shorter", label: L("缩短 4 帧", "Shorter −4f") },
        { id: "reset", label: L("转场时长复位 12 帧", "Reset to 12f") },
        { id: "s3", sep: true },
        { id: "hideMarks", label: L("隐藏时间线上所有硬切标记", "Hide all hard-cut marks") },
      ],
      (id) => {
        if (id.startsWith("k:")) applyTransition(box.cur.id, id.slice(2), box.frames);
        else if (id === "d0") {
          // 删除转场 = 两段直接硬切；清掉选中态，避免残留高亮线、面板停在转场
          applyTransition(box.cur.id, null, 0);
          useStore.getState().selectTransition(null);
        }
        else if (id === "hideMarks") useStore.getState().setShowCutMarks(false);
        else if (id === "copyT") useStore.getState().copyTransition(box.cur.id);
        else if (id === "pasteT") useStore.getState().pasteTransition(box.cur.id);
        else if (id === "longer") applyTransition(box.cur.id, null, Math.min(MAX_TRANS_FRAMES, box.frames + 4));
        else if (id === "shorter") applyTransition(box.cur.id, null, Math.max(0, box.frames - 4));
        else if (id === "reset") applyTransition(box.cur.id, null, DEFAULT_TRANS_FRAMES);
      },
    );
  };

  /** 拖框（左右都行）：按落点相对整框中心判侧，再换算帧数向两边对称张开。
   *  框以切点为中心：右半/右手柄向右拖 → 加宽；左半/左手柄向左拖 → 加宽（两侧符号相反）。
   *  判侧基准取父级 .tr-box 的整框中点，不能用 5px 窄手柄自身 rect 中点（手柄太窄，落点稍偏就误判）。 */
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    selectTransition(box.cur.id);
    useStore.getState().setPlayhead(box.cut);
    const boxEl = (e.currentTarget as HTMLElement).closest(".tr-box") as HTMLElement;
    const rect = boxEl.getBoundingClientRect();
    const side: "l" | "r" = e.clientX < rect.left + rect.width / 2 ? "l" : "r";
    const sign = side === "l" ? -1 : 1;
    const startX = e.clientX;
    const startFrames = box.frames;
    let moved = false;
    let committed = false;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      if (!moved) {
        if (Math.abs(dx) < 3) return; // 抖动阈值：点一下只是选中
        moved = true;
        if (!committed) {
          useStore.getState().commit();
          committed = true;
        }
      }
      const next = Math.max(
        0,
        Math.min(MAX_TRANS_FRAMES, Math.round(startFrames + sign * dx / (2 * ppf))),
      );
      useStore.getState().updateClipProps(box.cur.id, { transFrames: String(next) });
    };
    const onUp = () => window.removeEventListener("pointermove", onMove);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
  };

  return (
    <div
      className={`tr-box${selected ? " selected" : ""}${box.explicit ? "" : " auto"}${isCut ? " cut" : ""}${tiny ? " tiny" : ""}`}
      style={{ left: leftPx, width: widthPx }}
    >
      {isCut ? <i className="tr-cut-line" /> : <i className="tr-box-in" />}
      {/* 命中条：只有这条可交互，片段主体与两侧裁切把手照常能用 */}
      <div
        className="tr-hit"
        title={`${kindLabel(box.kind, L)} · ${(box.frames / fps).toFixed(2)}s (${box.frames}f)${box.explicit ? "" : " · 自动"}`}
        onPointerDown={onDown}
        onDoubleClick={(e) => {
          e.stopPropagation();
          openMenu(e.clientX, e.clientY);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          openMenu(e.clientX, e.clientY);
        }}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes(TRANS_MIME)) {
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
          }
        }}
        onDrop={(e) => {
          const kind = e.dataTransfer.getData(TRANS_MIME);
          if (!kind && !e.dataTransfer.types.includes(TRANS_MIME)) return;
          e.preventDefault();
          e.stopPropagation();
          useStore.getState().selectTransition(box.cur.id);
          applyTransitionTemplate(box.cur, kind);
        }}
      >
        <span className="tr-box-tag">
          {box.frames === 0
            ? L("✕ 硬切", "✕ Hard cut")
            : tiny
              ? `⇄ ${(box.frames / fps).toFixed(2)}s`
              : `⇄ ${kindLabel(box.kind, L)}${box.explicit ? ` ${(box.frames / fps).toFixed(2)}s` : " 自动"}`}
        </span>
      </div>
      <i className="tr-grip tr-grip-l" onPointerDown={onDown} />
      <i className="tr-grip tr-grip-r" onPointerDown={onDown} />
    </div>
  );
};

/** 一条轨道上的所有转场框（放在 lane 里，clips 之上） */
export const TransitionBoxes: React.FC<{ track: TrackData; ppf: number }> = ({ track, ppf }) => {
  const showCutMarks = useStore((s) => s.showCutMarks);
  const boxes = transitionBoxes(track).filter((b) => showCutMarks || b.frames !== 0);
  if (!boxes.length) return null;
  return (
    <>
      {boxes.map((b) => (
        <BoxView key={`${b.cur.id}-t`} box={b} ppf={ppf} />
      ))}
    </>
  );
};
