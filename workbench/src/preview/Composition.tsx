import React from "react";
import type { CSSProperties } from "react";
import { AbsoluteFill, Freeze, Sequence, useCurrentFrame } from "remotion";
import type { ProjectData, TrackData } from "../types";
import { computeSoloMuted } from "../types";
import { useStore } from "../store";
import { CARDS } from "../cards/registry";
import { MANIFEST } from "../cards/projectCards";
import { themedProps, themedBackground } from "../theme";
import { hasTransitionProps, transFramesOf } from "../timeline/Transitions";

/** 时间重映射：clip 本地帧 → 卡片源帧（inOffset + f × speed）。
 *  卡片全部是 frame 的纯函数（tween 均 clamp），因此变速/裁入/超时长定格都安全。
 *  不变速且不裁入时直通不包 Freeze——含 Audio/Video 的卡需要原生播放（Freeze 会掐掉声音）。 */
const TimeRemap: React.FC<{
  inOffset: number;
  speed: number;
  children: React.ReactNode;
}> = ({ inOffset, speed, children }) => {
  const frame = useCurrentFrame();
  if (speed === 1 && inOffset === 0) return <>{children}</>;
  // 跨片段叠化时后一段会被提前几帧，局部帧可能为负：源帧钳到 0，定格在首帧
  return <Freeze frame={Math.max(0, inOffset + frame * speed)}>{children}</Freeze>;
};

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
/** 三次缓入缓出（与成片 ShotTransition 同款曲线） */
const easeInOut = (t: number) =>
  t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
/** 缓出（原片 ShotTransition enter 曲线） */
const easeOut = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);

type TransitionPhase = "enter" | "exit";
type TransitionEase = "smooth" | "linear";

/**
 * 转场样式：逐类移植自成片 ShotTransition（VanGoghEp1V19）。
 *  - enter：后一段（B）在重叠窗内入场；exit：前一段（A）在重叠窗内离场；
 *  - 视频 B-roll 自带运镜，叠化只做透明度交叉，不缩放/模糊/裁切；
 *  - smooth 用缓出/缓入缓出曲线，linear 匀速。
 */
const transitionStyle = (
  kind: string,
  phase: TransitionPhase,
  progress: number,
  isVideo: boolean,
  ease: TransitionEase,
  startVisible = false,
): CSSProperties => {
  const p = clamp01(progress);
  const smooth = ease !== "linear";
  const enter = smooth ? easeOut(p) : p;
  const exit = smooth ? easeInOut(p) : p;
  const style: CSSProperties = { willChange: "transform,clip-path,filter,opacity" };

  if (isVideo) {
    style.opacity = phase === "enter" ? enter : 1 - exit;
    return style;
  }

  if (phase === "enter") {
    switch (kind) {
      case "wipeLeft":
        style.clipPath = `inset(0 ${(1 - enter) * 100}% 0 0)`;
        style.transform = `scale(${1.022 - 0.022 * enter})`;
        break;
      case "slideUp":
        style.transform = `translateY(${(1 - enter) * 4.5}%) scale(${1.02 - 0.02 * enter})`;
        break;
      case "slideRight":
        style.transform = `translateX(${(1 - enter) * 5}%) scale(${1.018 - 0.018 * enter})`;
        break;
      case "zoomBlur":
        style.transform = `scale(${1.045 - 0.045 * enter})`;
        style.filter = `blur(${7 * (1 - enter)}px)`;
        style.opacity = 0.45 + 0.55 * enter;
        break;
      case "maskReveal":
        style.clipPath = `circle(${enter * 126}% at 50% 50%)`;
        style.transform = `scale(${1.025 - 0.025 * enter})`;
        break;
      case "diagonalWipe":
        style.clipPath = `polygon(${(1 - enter) * 100}% 0,100% 0,100% 100%,${(1 - enter) * 100 - 10}% 100%)`;
        break;
      case "swirlBlur":
        style.transform = `scale(${1.09 - 0.09 * enter}) rotate(${(1 - enter) * -7}deg)`;
        style.filter = `blur(${11 * (1 - enter)}px)`;
        style.opacity = 0.32 + 0.68 * enter;
        break;
      case "dissolve":
        style.opacity = enter;
        break;
      case "wipeRight":
        style.clipPath = `inset(0 0 0 ${(1 - enter) * 100}%)`;
        style.transform = `scale(${1.022 - 0.022 * enter})`;
        break;
      case "wipeUp":
        style.clipPath = `inset(${(1 - enter) * 100}% 0 0 0)`;
        style.transform = `scale(${1.022 - 0.022 * enter})`;
        break;
      case "wipeDown":
        style.clipPath = `inset(0 0 ${(1 - enter) * 100}% 0)`;
        style.transform = `scale(${1.022 - 0.022 * enter})`;
        break;
      case "slideLeft":
        style.transform = `translateX(${-(1 - enter) * 5}%) scale(${1.018 - 0.018 * enter})`;
        break;
      case "slideDown":
        style.transform = `translateY(${-(1 - enter) * 4.5}%) scale(${1.02 - 0.02 * enter})`;
        break;
      case "zoomIn":
        style.transform = `scale(${0.9 + 0.1 * enter})`;
        style.opacity = enter;
        break;
      case "zoomOut":
        style.transform = `scale(${1.1 - 0.1 * enter})`;
        style.opacity = enter;
        break;
      case "blurFade":
        style.transform = `scale(${1.02 - 0.02 * enter})`;
        style.filter = `blur(${6 * (1 - enter)}px)`;
        style.opacity = 0.5 + 0.5 * enter;
        break;
      case "rotateIn":
        style.transform = `scale(${1.1 - 0.1 * enter}) rotate(${(1 - enter) * -20}deg)`;
        style.filter = `blur(${3 * (1 - enter)}px)`;
        style.opacity = enter;
        break;
      case "blinds":
        style.clipPath = `inset(0 ${(1 - enter) * 100}% 0 0)`;
        style.maskImage = "repeating-linear-gradient(to bottom, #000 0 9%, transparent 9% 18%)";
        style.WebkitMaskImage = style.maskImage;
        break;
      case "flipPage":
        style.transform = `perspective(900px) rotateY(${(1 - enter) * -90}deg)`;
        style.transformOrigin = "left center";
        style.clipPath = `inset(0 ${(1 - enter) * 100}% 0 0)`;
        style.opacity = enter;
        break;
      case "flashWhite":
        style.opacity = enter;
        style.filter = `brightness(${1.6 - 0.6 * enter})`;
        break;
      case "rectReveal": {
        const m = (1 - enter) * 50;
        style.clipPath = `inset(${m}% ${m}% ${m}% ${m}%)`;
        style.transform = `scale(${1.025 - 0.025 * enter})`;
        break;
      }
      case "softReveal":
      default:
        style.opacity = startVisible ? 1 : enter;
        style.transform = `translateY(${(1 - enter) * 9}px) scale(${1.014 - 0.014 * enter})`;
        break;
    }
  } else {
    // 退出侧统一渐隐：位移/擦除/遮罩/缩放类默认边退场边透明，避免旧镜在退出窗结束硬切跳出；
    // 下面已显式写 opacity 的类型（dissolve/softReveal/blurFade/zoomBlur 等）在 case 内覆盖此默认值。
    style.opacity = 1 - exit;
    switch (kind) {
      case "slideUp":
        style.transform = `translateY(${-exit * 2.2}%) scale(1.006)`;
        break;
      case "slideRight":
        style.transform = `translateX(${-exit * 2.5}%) scale(1.006)`;
        break;
      case "zoomBlur":
        style.transform = `scale(${1.008 + 0.012 * exit})`;
        style.filter = `blur(${2 * exit}px)`;
        style.opacity = 1 - exit;
        break;
      case "swirlBlur":
        style.transform = `scale(${1.01 + 0.05 * exit}) rotate(${exit * 5}deg)`;
        style.filter = `blur(${7 * exit}px)`;
        style.opacity = 1 - exit;
        break;
      case "dissolve":
        style.opacity = 1 - exit;
        break;
      case "slideLeft":
        style.transform = `translateX(${-exit * 2.5}%) scale(1.006)`;
        break;
      case "slideDown":
        style.transform = `translateY(${-exit * 2.2}%) scale(1.006)`;
        break;
      case "zoomIn":
        style.transform = `scale(${1.008 + 0.04 * exit})`;
        break;
      case "zoomOut":
        style.transform = `scale(${1.012 - 0.04 * exit})`;
        break;
      case "blurFade":
        style.filter = `blur(${2 * exit}px)`;
        style.opacity = 1 - exit;
        break;
      case "rotateIn":
        style.transform = `scale(${1.01 + 0.04 * exit}) rotate(${exit * 8}deg)`;
        style.opacity = 1 - exit;
        break;
      case "flashWhite":
        style.opacity = 1 - exit;
        style.filter = `brightness(${1 + 0.6 * exit})`;
        break;
      case "softReveal":
        style.opacity = 1 - exit;
        style.transform = `scale(${1 + 0.008 * exit})`;
        break;
      default:
        style.transform = `scale(${1.006 + 0.008 * exit})`;
        break;
    }
  }

  return style;
};

interface Cut {
  aId: string;
  bId: string;
  n: number;
  kind: string;
  ease: TransitionEase;
  isVideo: boolean;
}

/**
 * 计算同轨首尾相接、且后一段「显式」设置了转场帧数的相邻片段对。
 *  - transFrames 为空（原片自动）/ 0（硬切）→ 不叠化，保持原片硬切，parity 无损；
 *  - 只有用户显式落下转场帧数（拖模板/选类型）才参与交叉溶解。
 * 音频轨不参与画面叠化。
 */
const buildCuts = (track: TrackData): Cut[] => {
  const sorted = [...track.clips].sort((x, y) => x.start - y.start);
  const out: Cut[] = [];
  for (let i = 1; i < sorted.length; i += 1) {
    const A = sorted[i - 1];
    const B = sorted[i];
    if (Math.abs(B.start - (A.start + A.duration)) > 1) continue;
    if (!hasTransitionProps(B)) continue;
    const cardB = CARDS[B.cardId];
    if (cardB?.kind === "audio") continue;
    const { frames, explicit } = transFramesOf(B);
    if (!explicit || !frames || frames <= 0) continue;
    // 句内镜（shot>0）的退出/入场叠化由成片 ItemScene 内层退出层 + 进入层负责；
    // 外层再叠化会让前一镜被内外两层同时淡出、新图两层同时淡入，旧图残留成残影。
    // 只有句间切点（shot=0，句首镜内层已放开）才由本外层 buildCuts 叠化。
    const bShot = Number(B.props?.shot);
    if (Number.isFinite(bShot) && bShot > 0) continue;
    const n = Math.min(frames, A.duration, B.duration);
    if (n <= 0) continue;
    const kind =
      String(B.props?.transKind ?? "") || String(B.props?.autoKind ?? "") || "softReveal";
    const ease: TransitionEase = String(B.props?.transEase ?? "") === "linear" ? "linear" : "smooth";
    out.push({ aId: A.id, bId: B.id, n, kind, ease, isVideo: cardB?.kind === "video" });
  }
  return out;
};

export const MainComposition: React.FC<{ project: ProjectData }> = ({ project }) => {
  const frame = useCurrentFrame();
  // 独奏（solo）临时态：不进工程文件，成片导出时 store 初始为空、全部正常。
  const soloIds = useStore((s) => s.soloIds);
  const mutedSet = computeSoloMuted(project.tracks, soloIds);
  const mutedBySolo = (track: TrackData) => mutedSet.has(track.id);
  // UI 中 tracks[0] 是最上层轨 → 最后渲染（覆盖在上）
  const ordered = [...project.tracks].reverse();

  return (
    <AbsoluteFill style={{ background: themedBackground(project, MANIFEST) ?? "#0e0e10" }}>
      {ordered.map((track) => {
        if (track.hidden || mutedBySolo(track)) return null;
        const cuts = buildCuts(track);
        // 同句各镜的替换图：句号 index -> 句内镜号 shot -> 替换后的 src。
        // 拆轨后每个单镜头 clip 独立渲染，退出层要画「前一镜」时拿不到前一 clip 的替换图，
        // 这里先按句号/镜号汇总，渲染时把前一镜替换图一并传下去，避免转场残留原配旧图。
        const shotOverride = new Map<string, Map<number, string>>();
        for (const c of track.clips) {
          const idx = c.props?.index;
          const sh = c.props?.shot;
          const s = c.props?.src;
          if (idx == null || sh == null || !s) continue;
          const key = String(idx);
          if (!shotOverride.has(key)) shotOverride.set(key, new Map());
          shotOverride.get(key)!.set(Number(sh), String(s));
        }
        return track.clips.map((clip) => {
          const card = CARDS[clip.cardId];
          if (!card) return null;
          const Comp = card.component;
          const duration = Math.max(1, Math.round(clip.duration));
          const props: Record<string, unknown> = themedProps(
            MANIFEST,
            card,
            project.themeId,
            clip.props,
            project.themeColors,
          );
          // 前一镜若被替换：把它的新图注入退出层（prevOverride），其余镜头仍用配图表原片
          const curIdx = clip.props?.index;
          const curShot = clip.props?.shot;
          if (curIdx != null && curShot != null) {
            const prevSrc = shotOverride.get(String(curIdx))?.get(Number(curShot) - 1);
            if (prevSrc) props.prevOverride = prevSrc;
          }
          // 成片组件按 `duration`/`dur` 算出场淡出：注入 clip 的源时长，拉长/裁短后淡出跟着挪
          if (card.durationProp)
            props[card.durationProp] = Math.max(1, Math.round(clip.inOffset + duration * clip.speed));

          // —— 跨片段转场：左邻切点（后一段入场）/ 右邻切点（前段离场）各留 n 帧重叠 ——
          const cutIn = cuts.find((c) => c.bId === clip.id);
          const cutOut = cuts.find((c) => c.aId === clip.id);
          const leftN = cutIn?.n ?? 0;
          const rightN = cutOut?.n ?? 0;
          const seqFrom = clip.start - leftN;
          const endFrame = clip.start + clip.duration;
          // 入场（作为后一段 B）/ 离场（作为前一段 A）重叠窗内的转场样式；窗外保持恒等
          let transStyle: CSSProperties | null = null;
          if (leftN > 0 && frame < clip.start && cutIn) {
            const t = clamp01((frame - (clip.start - leftN)) / leftN);
            transStyle = transitionStyle(
              cutIn.kind,
              "enter",
              t,
              cutIn.isVideo,
              cutIn.ease,
              clip.start === 0,
            );
          } else if (rightN > 0 && frame >= endFrame && cutOut) {
            const t = clamp01((frame - endFrame) / rightN);
            transStyle = transitionStyle(cutOut.kind, "exit", t, cutOut.isVideo, cutOut.ease);
          }

          // 音频卡：裁入/变速交给卡内 <Audio trimBefore playbackRate>，不能包 Freeze（会掐死原生播放），
          // 也无需图层包裹
          if (card.kind === "audio") {
            return (
              <Sequence key={clip.id} from={clip.start} durationInFrames={duration}>
                <Comp
                  {...props}
                  inOffset={clip.inOffset}
                  speed={clip.speed}
                  volumeKeyframes={clip.volumeKeyframes}
                  clipDuration={duration}
                />
              </Sequence>
            );
          }

          // 图层包裹：只在真的有位移/缩放/透明度/转场时挂。恒等变换（1.0 / 0px / 100%）也挂的话会增加
          // 一个合成图层，文字抗锯齿与直接在根下渲染有 ≤10 级的差异，parity 会掉出 0 像素
          const ownFlat =
            clip.opacity === 1 && clip.scale === 1 && clip.x === 0 && clip.y === 0;
          const body =
            card.kind === "video" ? (
              // 视频卡：同音频卡走原生播放通道，保留图层包裹
              <Comp {...props} inOffset={clip.inOffset} speed={clip.speed} />
            ) : (
              <TimeRemap inOffset={clip.inOffset} speed={clip.speed}>
                <Comp {...props} />
              </TimeRemap>
            );
          let layer: React.ReactNode = body;
          if (transStyle) {
            layer = <AbsoluteFill style={transStyle}>{layer}</AbsoluteFill>;
          }
          if (!ownFlat || transStyle) {
            layer = (
              <AbsoluteFill
                style={{
                  opacity: clip.opacity,
                  transform: `translate(${clip.x}px, ${clip.y}px) scale(${clip.scale})`,
                }}
              >
                {layer}
              </AbsoluteFill>
            );
          }
          // 叠化占窗：后段前靠 leftN、前段尾延 rightN，Sequence 覆盖 [start-leftN, end+rightN)
          const seqDur = duration + leftN + rightN;
          return (
            <Sequence key={clip.id} from={seqFrom} durationInFrames={seqDur}>
              {layer}
            </Sequence>
          );
        });
      })}
      <AbsoluteFill
        style={{
          zIndex: 5,
          pointerEvents: 'none',
          background: 'radial-gradient(ellipse at center, rgba(0,0,0,0) 56%, rgba(0,0,0,.34) 100%)',
        }}
      />
    </AbsoluteFill>
  );
};
