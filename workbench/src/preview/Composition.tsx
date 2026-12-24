import React from "react";
import { AbsoluteFill, Freeze, Sequence, useCurrentFrame } from "remotion";
import type { ProjectData, TrackData } from "../types";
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

interface Cut {
  aId: string;
  bId: string;
  n: number;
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
    const n = Math.min(frames, A.duration, B.duration);
    if (n > 0) out.push({ aId: A.id, bId: B.id, n });
  }
  return out;
};

export const MainComposition: React.FC<{ project: ProjectData }> = ({ project }) => {
  const frame = useCurrentFrame();
  // UI 中 tracks[0] 是最上层轨 → 最后渲染（覆盖在上）
  const ordered = [...project.tracks].reverse();

  return (
    <AbsoluteFill style={{ background: themedBackground(project, MANIFEST) ?? "#0e0e10" }}>
      {ordered.map((track) => {
        if (track.hidden) return null;
        const cuts = buildCuts(track);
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
          // 成片组件按 `duration`/`dur` 算出场淡出：注入 clip 的源时长，拉长/裁短后淡出跟着挪
          if (card.durationProp)
            props[card.durationProp] = Math.max(1, Math.round(clip.inOffset + duration * clip.speed));

          // —— 跨片段交叉溶解：左邻（后一段）/ 右邻（前段）各留 n 帧重叠 ——
          const leftN = cuts.find((c) => c.bId === clip.id)?.n ?? 0;
          const rightN = cuts.find((c) => c.aId === clip.id)?.n ?? 0;
          const seqFrom = clip.start - leftN;
          const endFrame = clip.start + clip.duration;
          let opacity = 1;
          if (leftN > 0 && frame < clip.start) {
            // 开头重叠窗：本片段 0 → 1 淡入
            const t = clamp01((frame - (clip.start - leftN)) / leftN);
            opacity = easeInOut(t);
          }
          if (rightN > 0 && frame >= endFrame) {
            // 结尾重叠窗：本片段 1 → 0 淡出
            const t = clamp01((frame - endFrame) / rightN);
            opacity = Math.min(opacity, 1 - easeInOut(t));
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

          // 图层包裹：只在真的有位移/缩放/透明度时挂。恒等变换（1.0 / 0px / 100%）也挂的话会增加
          // 一个合成图层，文字抗锯齿与直接在根下渲染有 ≤10 级的差异，parity 会掉出 0 像素
          const flat =
            clip.opacity === 1 && clip.scale === 1 && clip.x === 0 && clip.y === 0 && opacity === 1;
          const body =
            card.kind === "video" ? (
              // 视频卡：同音频卡走原生播放通道，保留图层包裹
              <Comp {...props} inOffset={clip.inOffset} speed={clip.speed} />
            ) : (
              <TimeRemap inOffset={clip.inOffset} speed={clip.speed}>
                <Comp {...props} />
              </TimeRemap>
            );
          // 叠化占窗：后段前靠 leftN、前段尾延 rightN，Sequence 覆盖 [start-leftN, end+rightN)
          const seqDur = duration + leftN + rightN;
          return (
            <Sequence key={clip.id} from={seqFrom} durationInFrames={seqDur}>
              {flat ? (
                body
              ) : (
                <AbsoluteFill
                  style={{
                    opacity,
                    transform: `translate(${clip.x}px, ${clip.y}px) scale(${clip.scale})`,
                  }}
                >
                  {body}
                </AbsoluteFill>
              )}
            </Sequence>
          );
        });
      })}
    </AbsoluteFill>
  );
};
