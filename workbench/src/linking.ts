/** 字幕 ↔ 解说音频 的链接（PR 里的「链接媒体」）：
 *  默认按时间重叠自动成组，成组后移动/裁剪/删除一起走；
 *  右键「断开链接」才解绑，之后可以「重新链接」找回。 */

import type { ClipData, ProjectData, TrackData } from "./types";
import { uid } from "./types";
import { CARDS } from "./cards/registry";

const isCaption = (clip: ClipData, track: TrackData) =>
  clip.cardId.includes(":caption:") || /字幕|caption|subtitle/i.test(track.name);

const isVoice = (clip: ClipData, track: TrackData) => {
  if (CARDS[clip.cardId]?.kind !== "audio") return false;
  const text = `${track.name} ${clip.label ?? ""}`;
  return /旁白|解说|配音|口播|voice|narration/i.test(text);
};

/** 找出与某个片段同一链接组的所有片段（不含自己） */
export const linkPartners = (project: ProjectData, clipId: string): ClipData[] => {
  let me: ClipData | null = null;
  for (const t of project.tracks) {
    const c = t.clips.find((c) => c.id === clipId);
    if (c) me = c;
  }
  if (!me || !me.linkId) return [];
  const out: ClipData[] = [];
  for (const t of project.tracks)
    for (const c of t.clips) if (c.id !== clipId && c.linkId === me.linkId) out.push(c);
  return out;
};

/** 一条字幕 / 一段解说各自的链接伙伴（用于「重新链接」与自动成组） */
const overlap = (a: ClipData, b: ClipData) => {
  const s = Math.max(a.start, b.start);
  const e = Math.min(a.start + a.duration, b.start + b.duration);
  return Math.max(0, e - s);
};

/** 默认成组：每句字幕配它时间上重叠最多的那段解说。已带 linkId 的不动（幂等，可反复调用） */
export const linkCaptionsToVoice = (project: ProjectData): ProjectData => {
  const caps: { clip: ClipData; track: TrackData }[] = [];
  const voices: ClipData[] = [];
  for (const t of project.tracks)
    for (const c of t.clips) {
      if (c.linkId) continue;
      if (isCaption(c, t)) caps.push({ clip: c, track: t });
      else if (isVoice(c, t)) voices.push(c);
    }
  if (!caps.length || !voices.length) return project;

  const pairs: [ClipData, ClipData][] = [];
  const taken = new Set<string>();
  for (const { clip: cap } of caps) {
    let best: ClipData | null = null;
    let bestScore = 0;
    for (const v of voices) {
      if (taken.has(v.id)) continue;
      const ov = overlap(cap, v);
      const score = ov / Math.max(1, Math.min(cap.duration, v.duration));
      if (ov > 0 && score > bestScore) {
        best = v;
        bestScore = score;
      }
    }
    if (best && bestScore >= 0.5) {
      taken.add(best.id);
      pairs.push([cap, best]);
    }
  }
  if (!pairs.length) return project;

  const linkOf = new Map<string, string>();
  for (const [cap, v] of pairs) {
    const id = uid("link");
    linkOf.set(cap.id, id);
    linkOf.set(v.id, id);
  }
  return {
    ...project,
    tracks: project.tracks.map((t) => ({
      ...t,
      clips: t.clips.map((c) => (linkOf.has(c.id) ? { ...c, linkId: linkOf.get(c.id) } : c)),
    })),
  };
};

/** 给单个片段找回来的链接对象：同一条字幕/解说另一侧、时间重叠最多的那段 */
export const findLinkCandidate = (project: ProjectData, clipId: string): ClipData | null => {
  let me: ClipData | null = null;
  let myTrack: TrackData | null = null;
  for (const t of project.tracks) {
    const c = t.clips.find((c) => c.id === clipId);
    if (c) {
      me = c;
      myTrack = t;
    }
  }
  if (!me || !myTrack) return null;
  const meIsCaption = isCaption(me, myTrack);
  let best: ClipData | null = null;
  let bestScore = 0;
  for (const t of project.tracks)
    for (const c of t.clips) {
      if (c.id === me.id) continue;
      const otherIsCaption = isCaption(c, t);
      if (meIsCaption === otherIsCaption) continue; // 只找另一侧
      if (meIsCaption ? !isVoice(c, t) : !isVoice(me, myTrack)) continue;
      const ov = overlap(me, c);
      const score = ov / Math.max(1, Math.min(me.duration, c.duration));
      if (ov > 0 && score > bestScore) {
        best = c;
        bestScore = score;
      }
    }
  return best && bestScore >= 0.3 ? best : null;
};
