import React, { useEffect, useRef, useState } from "react";
import type { PropField } from "../cards/types";
import { cardFps, inOffsetFps, sourceLength } from "../cards/types";
import { CARDS } from "../cards/registry";
import { findClip, useStore } from "../store";
import { MANIFEST } from '../cards/projectCards';
import { themedProps } from '../theme';
import { cardName, tx, useT, useTx } from "../i18n";
import { canReplaceAsset, isAssetKey, pickAndReplace } from "../ui/assetActions";
import { useL } from "../ui/overlays";
import { hasTransitionProps, transitionTemplates } from "../timeline/Transitions";
import { normalizeKeyframes, volumeAt, type VolumeKeyframe } from "../types";

/** 音量自动化曲线编辑器：一条 0–100% 的折线。
 *  空白处点一下 = 在该位置按当前曲线值加一个关键帧；拖圆点 = 改时间与音量；双击圆点删除。 */
const VolumeCurve: React.FC<{
  keyframes: VolumeKeyframe[];
  duration: number;
  base?: number;
  onChange: (kfs: VolumeKeyframe[]) => void;
  onBegin: () => void;
}> = ({ keyframes, duration, base = 1, onChange, onBegin }) => {
  const W = 236;
  const H = 72;
  const PAD = 7;
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = React.useState<number | null>(null);
  const dur = Math.max(1, Math.round(duration));
  const pts = keyframes;
  // 纵轴自适应：音频底鼓通常只有 0.1~0.3，若硬按 0–1 画，曲线会贴在底边看不出形。
  // 取「基准音量 / 现有最高点 / 0.2」三者最大值当顶，曲线就占满画布；实际音量仍看列表里的绝对值。
  const top = Math.max(
    0.2,
    Math.min(1, base),
    ...pts.map((p) => Math.min(1, Math.max(0, p.volume))),
  );
  const x = (f: number) => PAD + (f / dur) * (W - PAD * 2);
  const y = (v: number) => H - PAD - (Math.min(1, Math.max(0, v)) / top) * (H - PAD * 2);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(p.frame).toFixed(1)},${y(p.volume).toFixed(1)}`).join(" ");

  const toVal = (e: React.PointerEvent | PointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    const fx = ((e.clientX - r.left) / r.width) * W;
    const fy = ((e.clientY - r.top) / r.height) * H;
    const frame = Math.round(((fx - PAD) / (W - PAD * 2)) * dur);
    const volume = (1 - (fy - PAD) / (H - PAD * 2)) * top;
    return {
      frame: Math.min(dur, Math.max(0, frame)),
      volume: Math.min(1, Math.max(0, volume)),
    };
  };

  const move = (e: React.PointerEvent) => {
    if (drag === null) return;
    const v = toVal(e);
    onChange(normalizeKeyframes(pts.map((p, i) => (i === drag ? v : p)), dur));
  };

  return (
    <svg
      ref={svgRef}
      className="vol-curve"
      viewBox={`0 0 ${W} ${H}`}
      style={{ width: "100%", height: H, cursor: drag === null ? "crosshair" : "grabbing" }}
      onPointerDown={(e) => {
        if (drag !== null) return;
        const v = toVal(e);
        onBegin();
        // 点在空白处 = 加点（值取该处当前曲线值，按住即可拖动调整）
        const cur = volumeAt(pts, v.frame, base);
        const next = normalizeKeyframes([...pts, { frame: v.frame, volume: cur }], dur);
        onChange(next);
        setDrag(next.findIndex((p) => p.frame === v.frame));
      }}
      onPointerMove={move}
      onPointerUp={() => setDrag(null)}
      onPointerLeave={() => setDrag(null)}
    >
      <rect x="0" y="0" width={W} height={H} fill="rgba(255,255,255,0.03)" rx="4" />
      {[0.25, 0.5, 0.75].map((g) => (
        <line key={g} x1={PAD} x2={W - PAD} y1={y(g)} y2={y(g)} stroke="rgba(255,255,255,0.07)" />
      ))}
      <line x1={PAD} x2={W - PAD} y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,0.16)" />
      {/* 基准音量虚线：曲线在这条线上 = 该片段原本的音量 */}
      <line
        x1={PAD}
        x2={W - PAD}
        y1={y(Math.min(1, Math.max(0, base)))}
        y2={y(Math.min(1, Math.max(0, base)))}
        stroke="rgba(255,255,255,0.3)"
        strokeDasharray="3 3"
      />
      {pts.length > 0 && (
        <path d={`M${x(0)},${y(pts[0].volume)} ${line.replace(/^M/, "L")} L${x(dur)},${y(pts[pts.length - 1].volume)}`} fill="rgba(53,199,89,0.16)" stroke="none" />
      )}
      {pts.length > 1 && <path d={line} fill="none" stroke="#35c759" strokeWidth="2" />}
      {pts.map((p, i) => (
        <circle
          key={`${p.frame}-${i}`}
          cx={x(p.frame)}
          cy={y(p.volume)}
          r={drag === i ? 5.5 : 4}
          fill="#0e0e10"
          stroke="#5ce07a"
          strokeWidth="2"
          onPointerDown={(e) => {
            e.stopPropagation();
            onBegin();
            setDrag(i);
            (e.target as Element).setPointerCapture?.(e.pointerId);
          }}
          onPointerMove={move}
          onPointerUp={() => setDrag(null)}
          onDoubleClick={() => {
            onBegin();
            onChange(pts.filter((_, j) => j !== i));
          }}
        />
      ))}
    </svg>
  );
};

/** 自定义深色下拉：替代原生 <select>，菜单底色/文字/选中态全部可控，
 *  避免原生系统菜单在深色主题下用白底吞掉白字。 */
const CustomSelect: React.FC<{
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
  onBegin?: () => void;
}> = ({ value, options, onChange, onBegin }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.value === value);
  const label = current ? tx(current.label) : (options[0] ? tx(options[0].label) : "");

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDocDown);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("pointerdown", onDocDown);
      document.removeEventListener("keydown", onEsc);
    };
  }, [open]);

  return (
    <div className={`dd-root${open ? " open" : ""}`} ref={rootRef}>
      <button
        type="button"
        className="dd-trigger"
        onClick={() => {
          onBegin?.();
          setOpen((v) => !v);
        }}
      >
        <span className="dd-label">{label}</span>
        <span className="dd-caret">▾</span>
      </button>
      {open && (
        <div className="dd-menu" role="listbox">
          {options.map((o) => {
            const active = o.value === value;
            return (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={active}
                className={`dd-option${active ? " active" : ""}`}
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
              >
                <span className="dd-option-label">{tx(o.label)}</span>
                {active && <span className="dd-check">✓</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

/** 转场区块已专属接管的字段：通用属性区不再重复渲染，避免出现第二份只列旧选项的下拉 */
const TRANSITION_OWNED_KEYS = new Set(["transKind", "transFrames", "transEase", "motionContinuity"]);

/** 单个属性控件：按 schema 字段类型渲染 */
const PropControl: React.FC<{
  field: PropField;
  value: unknown;
  onChange: (v: unknown) => void;
  onBegin: () => void;
  onPickAsset?: () => void;
}> = ({ field, value, onChange, onBegin, onPickAsset }) => {
  const L = useL();
  switch (field.type) {
    case "text":
      // 素材路径字段：旁边加「选择…」按钮，弹窗从工程素材里挑，不用手填路径
      // 字段名走 assetKeyOf 识别（srcOverride / src / file），不再只认 srcOverride
      if (onPickAsset) {
        return (
          <span className="ctl-row asset-row">
            <input
              type="text"
              value={String(value ?? "")}
              placeholder={L("相对 public/，留空=原片", "relative to public/, empty = original")}
              onFocus={onBegin}
              onChange={(e) => onChange(e.target.value)}
            />
            <button type="button" className="mini asset-browse" onClick={onPickAsset}>
              {L("选择…", "Browse…")}
            </button>
          </span>
        );
      }
      return (
        <input
          type="text"
          value={String(value ?? "")}
          onFocus={onBegin}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case "textarea":
      return (
        <textarea
          rows={3}
          value={String(value ?? "")}
          onFocus={onBegin}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case "number":
      return (
        <span className="ctl-row">
          <input
            type="number"
            value={Number(value ?? 0)}
            min={field.min}
            max={field.max}
            step={field.step ?? 1}
            onFocus={onBegin}
            onChange={(e) => onChange(Number(e.target.value))}
          />
          {field.unit && <span className="unit">{field.unit}</span>}
        </span>
      );
    case "slider":
      return (
        <span className="ctl-row">
          <input
            type="range"
            value={Number(value ?? field.default)}
            min={field.min}
            max={field.max}
            step={field.step}
            onPointerDown={onBegin}
            onChange={(e) => onChange(Number(e.target.value))}
          />
          <span className="slider-val">
            {Number(value ?? field.default)}
            {field.unit ?? ""}
          </span>
        </span>
      );
    case "color":
      return (
        <span className="ctl-row">
          <input
            type="color"
            value={String(value ?? field.default)}
            onFocus={onBegin}
            onChange={(e) => onChange(e.target.value)}
          />
          <input
            type="text"
            className="color-text"
            value={String(value ?? field.default)}
            onFocus={onBegin}
            onChange={(e) => onChange(e.target.value)}
          />
        </span>
      );
    case "select":
      return (
        <CustomSelect
          value={String(value ?? field.default)}
          options={field.options}
          onBegin={onBegin}
          onChange={(v) => onChange(v)}
        />
      );
    case "boolean":
      return (
        <input
          type="checkbox"
          checked={Boolean(value ?? field.default)}
          onChange={(e) => {
            onBegin();
            onChange(e.target.checked);
          }}
        />
      );
  }
};

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="prop-row">
    <span className="prop-label">{label}</span>
    <span className="prop-ctl">{children}</span>
  </label>
);

/** 转场属性面板：选中时间线交界上的转场框时，这里只调这一段转场 */
const TransitionInspector: React.FC<{ clipId: string }> = ({ clipId }) => {
  const project = useStore((s) => s.project);
  const updateClipProps = useStore((s) => s.updateClipProps);
  const commit = useStore((s) => s.commit);
  const selectTransition = useStore((s) => s.selectTransition);
  const setAllMotionContinuity = useStore((s) => s.setAllMotionContinuity);
  const copyTransition = useStore((s) => s.copyTransition);
  const pasteTransition = useStore((s) => s.pasteTransition);
  const transitionClipboard = useStore((s) => s.transitionClipboard);
  const L = useL();
  const fps = project.fps;

  const track = project.tracks.find((t) => t.clips.some((c) => c.id === clipId));
  const hit = track ? findClip(project, clipId) : null;
  if (!track || !hit) return null;
  const cur = hit.clip;
  const sorted = [...track.clips].sort((a, b) => a.start - b.start);
  const curIdx = sorted.findIndex((c) => c.id === clipId);
  const prev = sorted[curIdx - 1];

  const raw = cur.props?.transFrames;
  const explicit = raw !== undefined && raw !== null && String(raw).trim() !== "";
  const frames = explicit ? Math.max(0, Number(raw)) : null;
  // 原片（AI 编排）在这个切点真正用的帧数，作为「自动」的显示值与对比基准
  const autoFrames = Number(cur.props?.autoFrames ?? 0) || 12;
  const eff = frames === null ? autoFrames : frames;
  const kind = String(cur.props?.transKind ?? "");
  const autoKind = String(cur.props?.autoKind ?? "softReveal");
  const ease = String(cur.props?.transEase ?? "");
  const templates = transitionTemplates();

  const set = (patch: Record<string, unknown>) => {
    commit();
    updateClipProps(clipId, patch);
  };

  return (
    <div className="inspector">
      <div className="panel-title">
        {L("转场", "Transition")}
        <span className="dim" style={{ marginLeft: 8, fontWeight: 400 }}>
          {(cur.start / fps).toFixed(2)}s
        </span>
      </div>

      <div className="inspector-scroll">
        <section>
          <div className="sec-title">{L("切点", "Cut")}</div>
          <Row label={L("前一段", "Outgoing")}>
            <span className="dim" style={{ fontSize: 11 }}>
              {prev ? tx(prev.label ?? prev.cardId) : "—"}
            </span>
          </Row>
          <Row label={L("后一段", "Incoming")}>
            <span className="dim" style={{ fontSize: 11 }}>{tx(cur.label ?? cur.cardId)}</span>
          </Row>
          <Row label={L("转场时间", "Cut at")}>
            <span className="dim" style={{ fontSize: 11, fontVariantNumeric: "tabular-nums" }}>
              {Math.floor(cur.start / fps / 60)}:{String(((cur.start / fps) % 60).toFixed(2)).padStart(5, "0")}
            </span>
          </Row>
        </section>

        <section>
          <div className="sec-title">{L("转场效果", "Transition effect")}</div>
          <Row label={L("类型", "Type")}>
            <CustomSelect
              value={kind}
              onBegin={() => {}}
              options={[
                { value: "", label: L(`原片自动（${autoKind === "softReveal" ? "软揭示" : autoKind}）`, `Auto (${autoKind})`) },
                ...templates.map((tpl) => ({ value: tpl.value, label: tpl.label })),
              ]}
              onChange={(v) => set({ transKind: v })}
            />
          </Row>
          <Row label={L("缓动", "Easing")}>
            <CustomSelect
              value={ease}
              onBegin={() => {}}
              options={[
                { value: "", label: L("原片（三次缓入缓出）", "Film (ease in-out)") },
                { value: "linear", label: L("匀速溶解", "Linear") },
              ]}
              onChange={(v) => set({ transEase: v })}
            />
          </Row>
          <Row label={L("时长", "Duration")}>
            <span className="ctl-row">
              <input
                type="range"
                min={0}
                max={48}
                step={1}
                value={eff}
                onChange={(e) => set({ transFrames: e.target.value })}
              />
              <span className="slider-val">{(eff / fps).toFixed(2)}s</span>
            </span>
          </Row>
          <Row label={L("帧数", "Frames")}>
            <span className="ctl-row">
              <input
                type="number"
                min={0}
                max={48}
                step={1}
                value={eff}
                placeholder={L("自动", "auto")}
                onChange={(e) => set({ transFrames: e.target.value })}
              />
              <span className="unit">f{explicit ? "" : L(" · 自动", " · auto")}</span>
            </span>
          </Row>
          <Row label="">
            <span className="ctl-row preset-row">
              {[0.2, 0.3, 0.4, 0.6, 0.8].map((sec) => (
                <button
                  key={sec}
                  className={`mini preset${explicit && Math.abs(eff / fps - sec) < 0.02 ? " on" : ""}`}
                  onClick={() => set({ transFrames: String(Math.round(sec * fps)) })}
                >
                  {sec}s
                </button>
              ))}
            </span>
          </Row>
          <div className="dim" style={{ fontSize: 11, lineHeight: 1.6, padding: "2px 0 6px" }}>
            {L(
              `原片（AI 编排）在这个切点用的是 ${autoFrames} 帧（${(autoFrames / fps).toFixed(2)}s）。`,
              `The film used ${autoFrames}f (${(autoFrames / fps).toFixed(2)}s) here.`,
            )}
            <br />
            {explicit && eff === 0
              ? L("当前是硬切：两段直接切换，没有过渡。", "Hard cut: no transition between the two shots.")
              : L(
                  `前一段末尾 ${eff} 帧淡出 + 后一段开头 ${eff} 帧淡入（共 ${(eff * 2 / fps).toFixed(2)}s）。拖动时间线上的框也能改。`,
                  `Outgoing fades out over ${eff}f, incoming fades in over ${eff}f.`,
                )}
          </div>
        </section>

        <section>
          <div className="sec-title">{L("操作", "Actions")}</div>
          <Row label="">
            <span className="ctl-row preset-row">
              <button
                className="mini"
                title={L("恢复清单里原片用的转场与帧数", "Restore the film's own setting")}
                onClick={() => set({ transKind: "", transFrames: "", transEase: "" })}
              >
                {L("恢复原片自动", "Restore auto")}
              </button>
              <button
                className="mini"
                title={L("两段直接切换，不要过渡", "Remove transition")}
                onClick={() => set({ transFrames: "0" })}
              >
                {L("设为硬切", "Hard cut")}
              </button>
            </span>
          </Row>
          <Row label="">
            <span className="ctl-row preset-row">
              <button
                className="mini"
                title={L("把这一段转场的类型/帧数/缓动复制走", "Copy this transition")}
                onClick={() => copyTransition(clipId)}
              >
                {L("复制参数", "Copy")}
              </button>
              <button
                className="mini"
                disabled={!transitionClipboard}
                title={L("把复制的转场贴到这个切点", "Paste transition here")}
                onClick={() => pasteTransition(clipId)}
              >
                {L("粘贴参数", "Paste")}
              </button>
            </span>
          </Row>
          <Row label="">
            <button
              className="mini"
              title={L("把当前类型与帧数应用到本轨所有切点", "Apply to every cut on this track")}
              onClick={() => {
                commit();
                const patch = {
                  transKind: kind,
                  transFrames: explicit ? String(eff) : "",
                  transEase: ease,
                };
                for (const c of sorted) if (hasTransitionProps(c)) updateClipProps(c.id, patch);
              }}
            >
              {L("应用到本轨全部切点", "Apply to all cuts")}
            </button>
          </Row>
          <Row label="">
            <button
              className="mini"
              title={L("包括片头、片尾与所有镜头轨：一条片子统一一种转场", "Every cut in the whole film")}
              onClick={() => {
                commit();
                const patch = {
                  transKind: kind,
                  transFrames: explicit ? String(eff) : "",
                  transEase: ease,
                };
                for (const tr of project.tracks)
                  for (const c of tr.clips) if (hasTransitionProps(c)) updateClipProps(c.id, patch);
              }}
            >
              {L("应用到全片所有切点", "Apply to whole film")}
            </button>
          </Row>
          <Row label={L("运镜接续", "Motion at cuts")}>
            <button
              className="mini"
              title={L(
                "全片切点：上一段越过切点继续推/移，直到下一段接管，同时做溶解（推荐）",
                "Every cut: outgoing keeps moving past the cut during the dissolve",
              )}
              onClick={() => setAllMotionContinuity("continuous")}
            >
              {L("全片：转场中继续运镜", "Whole film: keep moving")}
            </button>
            <button
              className="mini"
              title={L(
                "全片切点：上一段停在最后一帧淡出（不跳不缩，但运动在切点停止）",
                "Every cut: outgoing holds its last frame",
              )}
              onClick={() => setAllMotionContinuity("hold")}
            >
              {L("全片：切点定住", "Whole film: hold")}
            </button>
            <button
              className="mini"
              title={L(
                "全片切点：两边先回基准构图再溶解（旧版防叠影做法，会看到跳回原位）",
                "Every cut: reset both sides to base framing first (old anti-ghost)",
              )}
              onClick={() => setAllMotionContinuity("settle")}
            >
              {L("全片：过渡归位", "Whole film: settle")}
            </button>
          </Row>
          <Row label="">
            <button className="mini" onClick={() => selectTransition(null)}>
              {L("取消选中转场", "Deselect")}
            </button>
          </Row>
        </section>
      </div>
    </div>
  );
};

export const Inspector: React.FC = () => {
  const t = useT();
  const tx = useTx();
  const project = useStore((s) => s.project);
  const selectedClipId = useStore((s) => s.selectedClipId);
  const selectedTransition = useStore((s) => s.selectedTransition);
  const updateClip = useStore((s) => s.updateClip);
  const updateClipProps = useStore((s) => s.updateClipProps);
  const removeClip = useStore((s) => s.removeClip);
  const commit = useStore((s) => s.commit);
  const L = useL();

  const hit = selectedClipId ? findClip(project, selectedClipId) : null;
  // 连续编辑合并为一步撤销：间隔 >800ms 才压新快照
  const lastBeginRef = useRef(0);

  // 选中的是转场框 → 整块面板切到「转场」，只调这一段转场，不显示素材属性
  if (selectedTransition) return <TransitionInspector clipId={selectedTransition} />;

  if (!hit) {
    return (
      <div className="inspector">
        <div className="panel-title">{t("insp.title")}</div>
        <div className="inspector-empty dim">
          {t("insp.empty1")}
          <br />
          {t("insp.empty2")}
          <br />
          {t("insp.empty3")}
          <br />
          <br />
          {t("insp.shortcuts1")}
          <br />
          {t("insp.shortcuts2")}
        </div>
      </div>
    );
  }

  const { track, clip } = hit;
  const card = CARDS[clip.cardId];
  const fps = project.fps;
  // 卡片编排帧率 ≠ 工程帧率（只有逐帧编排的卡需要提示；媒体卡按墙钟走无此问题）
  const srcFps = card ? cardFps(card) : fps;
  const fpsMismatch = !!card && card.timing !== "realtime" && srcFps !== fps;
  // 裁入点按源帧计（见 inOffsetFps），秒数换算不能一律用工程 fps
  const inFps = inOffsetFps(card, fps);
  // 每次编辑手势开始压一次撤销快照；短时间内的连续输入合并为一步
  const begin = () => {
    const now = Date.now();
    if (now - lastBeginRef.current > 800) commit();
    lastBeginRef.current = now;
  };

  // 基准音量（不加关键帧时的音量）：音量曲线的虚线参考、预设的峰值都取它
  const baseVolume = Math.min(1, Math.max(0, Number(clip.props.volume ?? 1)));

  return (
    <div className="inspector">
      <div className="panel-title">
        {card ? cardName(card) : clip.cardId}
        <span className="dim" style={{ marginLeft: 8, fontWeight: 400 }}>
          {tx(track.name)}
        </span>
      </div>

      <div className="inspector-scroll">
        {card && card.schema.length > 0 && (
          <section>
            <div className="sec-title">{t("insp.contentStyle")}</div>
            {card.schema
              .filter((field) => !TRANSITION_OWNED_KEYS.has(field.key))
              .map((field) => (
              <Row key={field.key} label={tx(field.label)}>
                <PropControl
                  field={field}
                  value={themedProps(MANIFEST, card, project.themeId, clip.props, project.themeColors)[field.key] ?? field.default}
                  onChange={(v) => updateClipProps(clip.id, { [field.key]: v })}
                  onBegin={begin}
                  onPickAsset={isAssetKey(card, field.key) ? () => void pickAndReplace(clip.id) : undefined}
                />
              </Row>
            ))}
          </section>
        )}

        {card?.kind === "audio" && (
          <section>
            <div className="sec-title">{L("音量关键帧", "Volume keyframes")}</div>
            <VolumeCurve
              keyframes={clip.volumeKeyframes ?? []}
              duration={clip.duration}
              base={baseVolume}
              onBegin={begin}
              onChange={(kfs) =>
                updateClip(clip.id, { volumeKeyframes: kfs.length ? kfs : undefined })
              }
            />
            <div className="dim" style={{ fontSize: 11, lineHeight: 1.6, padding: "2px 0 6px" }}>
              {L(
                "点空白处加关键帧、拖圆点调节（横=时间，纵=音量），双击圆点删除。曲线值就是该时刻的绝对音量，虚线是不加关键帧时的音量；要整体更响，先把上面「音量」拉高。曲线在成片里逐帧生效。",
                "Click to add a keyframe, drag to adjust (X = time, Y = volume), double-click a dot to delete. Values are the absolute volume at that moment; the dashed line is the clip's plain volume. Raise 「Volume」 first for a louder overall level. The curve is baked per-frame on export.",
              )}
            </div>
            <Row label={L("预设", "Presets")}>
              <span className="ctl-row preset-row">
                <button
                  className="mini preset"
                  title={L("开头 1 秒从 0 推到当前音量", "Fade in over 1s")}
                  onClick={() => {
                    begin();
                    const v = volumeAt(clip.volumeKeyframes, clip.duration, baseVolume);
                    const n = Math.min(clip.duration, Math.round(fps));
                    updateClip(clip.id, {
                      volumeKeyframes: normalizeKeyframes(
                        [{ frame: 0, volume: 0 }, { frame: n, volume: v }],
                        clip.duration,
                      ),
                    });
                  }}
                >
                  {L("缓入", "Fade in")}
                </button>
                <button
                  className="mini preset"
                  title={L("结尾 1 秒推到 0", "Fade out over 1s")}
                  onClick={() => {
                    begin();
                    const v = volumeAt(clip.volumeKeyframes, 0, baseVolume);
                    const n = Math.min(clip.duration, Math.round(fps));
                    updateClip(clip.id, {
                      volumeKeyframes: normalizeKeyframes(
                        [{ frame: Math.max(0, clip.duration - n), volume: v }, { frame: clip.duration, volume: 0 }],
                        clip.duration,
                      ),
                    });
                  }}
                >
                  {L("缓出", "Fade out")}
                </button>
                <button
                  className="mini preset"
                  title={L("首尾各 1 秒缓入缓出", "Fade in and out")}
                  onClick={() => {
                    begin();
                    const n = Math.min(Math.round(fps), Math.floor(clip.duration / 3));
                    updateClip(clip.id, {
                      volumeKeyframes: normalizeKeyframes(
                        [
                          { frame: 0, volume: 0 },
                          { frame: n, volume: baseVolume },
                          { frame: Math.max(n, clip.duration - n), volume: baseVolume },
                          { frame: clip.duration, volume: 0 },
                        ],
                        clip.duration,
                      ),
                    });
                  }}
                >
                  {L("缓入缓出", "In + out")}
                </button>
              </span>
            </Row>
            <Row label="">
              <span className="ctl-row">
                <button
                  className="mini"
                  onClick={() => {
                    begin();
                    const local = Math.round(
                      Math.min(clip.duration, Math.max(0, useStore.getState().playhead - clip.start)),
                    );
                    const cur = volumeAt(clip.volumeKeyframes, local, baseVolume);
                    updateClip(clip.id, {
                      volumeKeyframes: normalizeKeyframes(
                        [...(clip.volumeKeyframes ?? []), { frame: local, volume: cur }],
                        clip.duration,
                      ),
                    });
                  }}
                >
                  {L("在播放头加关键帧", "Add keyframe at playhead")}
                </button>
                {!!clip.volumeKeyframes?.length && (
                  <button
                    className="mini"
                    onClick={() => {
                      begin();
                      updateClip(clip.id, { volumeKeyframes: undefined });
                    }}
                  >
                    {L("清除曲线", "Clear curve")}
                  </button>
                )}
              </span>
            </Row>
            {!!clip.volumeKeyframes?.length && (
              <div className="kf-list">
                {clip.volumeKeyframes.map((k, i) => (
                  <div className="kf-row" key={`${k.frame}-${i}`}>
                    <span className="kf-t" style={{ width: 64 }}>
                      +{(k.frame / fps).toFixed(2)}s
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={k.volume}
                      onPointerDown={begin}
                      onChange={(e) =>
                        updateClip(clip.id, {
                          volumeKeyframes: normalizeKeyframes(
                            clip.volumeKeyframes!.map((p, j) =>
                              j === i ? { ...p, volume: Number(e.target.value) } : p,
                            ),
                            clip.duration,
                          ),
                        })
                      }
                    />
                    <span className="kf-v" style={{ width: 42, textAlign: "right" }}>
                      {Math.round(k.volume * 100)}%
                    </span>
                    <button
                      className="mini"
                      title={L("删除这个关键帧", "Delete keyframe")}
                      onClick={() => {
                        begin();
                        const next = clip.volumeKeyframes!.filter((_, j) => j !== i);
                        updateClip(clip.id, { volumeKeyframes: next.length ? next : undefined });
                      }}
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        <section>
          <div className="sec-title">{t("insp.timing")}</div>
          <Row label={L("片段名称", "Clip name")}>
            <input
              type="text"
              value={clip.label ?? ""}
              placeholder={card ? cardName(card) : clip.cardId}
              onFocus={begin}
              onChange={(e) => updateClip(clip.id, { label: e.target.value || undefined })}
            />
          </Row>
          <Row label="">
            <button
              className="mini"
              disabled={!canReplaceAsset(clip.cardId)}
              title={
                canReplaceAsset(clip.cardId)
                  ? L("从工程素材里挑一张，替换这一段画面", "Pick project media to replace this clip")
                  : L("这个片段没有开放素材参数", "This clip exposes no media parameter")
              }
              onClick={() => void pickAndReplace(clip.id)}
            >
              {L("替换素材…", "Replace media…")}
            </button>
          </Row>
          <Row label={t("insp.start")}>
            <span className="ctl-row">
              <input
                type="number"
                value={Number((clip.start / fps).toFixed(2))}
                min={0}
                step={0.1}
                onFocus={begin}
                onChange={(e) =>
                  updateClip(clip.id, { start: Math.max(0, Math.round(Number(e.target.value) * fps)) })
                }
              />
              <span className="unit">s</span>
            </span>
          </Row>
          <Row label={t("insp.duration")}>
            <span className="ctl-row">
              <input
                type="number"
                value={Number((clip.duration / fps).toFixed(2))}
                min={2 / fps}
                step={0.1}
                onFocus={begin}
                onChange={(e) =>
                  updateClip(clip.id, {
                    duration: Math.max(2, Math.round(Number(e.target.value) * fps)),
                  })
                }
              />
              <span className="unit">s</span>
            </span>
          </Row>
          <Row label={t("insp.speed")}>
            <span className="ctl-row">
              <input
                type="range"
                min={0.25}
                max={4}
                step={0.05}
                value={clip.speed}
                onPointerDown={begin}
                onChange={(e) => updateClip(clip.id, { speed: Number(e.target.value) })}
              />
              <span className="slider-val">{clip.speed}×</span>
            </span>
          </Row>
          <Row label="">
            <span className="ctl-row preset-row">
              {[0.5, 1, 1.5, 2].map((v) => (
                <button
                  key={v}
                  className={`mini preset${clip.speed === v ? " on" : ""}`}
                  onClick={() => {
                    begin();
                    updateClip(clip.id, { speed: v });
                  }}
                >
                  {v}×
                </button>
              ))}
            </span>
          </Row>
          <Row label={t("insp.inPoint")}>
            <span className="ctl-row">
              <input
                type="number"
                value={Number((clip.inOffset / inFps).toFixed(2))}
                min={0}
                step={0.1}
                onFocus={begin}
                onChange={(e) =>
                  updateClip(clip.id, {
                    inOffset: Math.max(0, Math.round(Number(e.target.value) * inFps)),
                  })
                }
              />
              <span className="unit">s</span>
            </span>
          </Row>
          {card && (
            <Row label="">
              <button
                className="mini"
                title={t("insp.restore.title")}
                onClick={() => {
                  begin();
                  updateClip(clip.id, {
                    duration: Math.max(
                      2,
                      Math.round((sourceLength(card, fps) - clip.inOffset) / clip.speed),
                    ),
                  });
                }}
              >
                {t("insp.restore")}
              </button>
            </Row>
          )}
          {fpsMismatch && (
            <div className="dim" style={{ fontSize: 11, lineHeight: 1.5, padding: "4px 0 2px" }}>
              {t("insp.fpsMismatch", { src: srcFps, fps, ratio: (srcFps / fps).toFixed(2), inv: (fps / srcFps).toFixed(2) })}
            </div>
          )}
        </section>

        <section>
          <div className="sec-title">{t("insp.layer")}</div>
          <Row label={t("insp.opacity")}>
            <span className="ctl-row">
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={clip.opacity}
                onPointerDown={begin}
                onChange={(e) => updateClip(clip.id, { opacity: Number(e.target.value) })}
              />
              <span className="slider-val">{Math.round(clip.opacity * 100)}%</span>
            </span>
          </Row>
          <Row label={t("insp.scale")}>
            <span className="ctl-row">
              <input
                type="range"
                min={0.2}
                max={3}
                step={0.01}
                value={clip.scale}
                onPointerDown={begin}
                onChange={(e) => updateClip(clip.id, { scale: Number(e.target.value) })}
              />
              <span className="slider-val">{clip.scale.toFixed(2)}</span>
            </span>
          </Row>
          <Row label={t("insp.x")}>
            <span className="ctl-row">
              <input
                type="number"
                value={clip.x}
                step={2}
                onFocus={begin}
                onChange={(e) => updateClip(clip.id, { x: Number(e.target.value) })}
              />
              <span className="unit">px</span>
            </span>
          </Row>
          <Row label={t("insp.y")}>
            <span className="ctl-row">
              <input
                type="number"
                value={clip.y}
                step={2}
                onFocus={begin}
                onChange={(e) => updateClip(clip.id, { y: Number(e.target.value) })}
              />
              <span className="unit">px</span>
            </span>
          </Row>
        </section>

        <section>
          <button className="btn danger" onClick={() => removeClip(clip.id)}>
            {t("insp.deleteClip")}
          </button>
        </section>
      </div>
    </div>
  );
};
