/** 工程数据模型：Project → Track → Clip。所有时间量以时间轴帧为单位（默认 30fps）。 */

export interface ClipData {
  id: string;
  cardId: string;
  /** 时间轴上的起点（帧） */
  start: number;
  /** 时间轴上占据的长度（帧）——可短于/长于卡片原始时长（裁剪/定格延长） */
  duration: number;
  /** 裁入点：从卡片素材的第几帧开始播（源帧），控制动效的进场时机 */
  inOffset: number;
  /** 变速倍率：每走 1 时间轴帧，源时间前进 speed 帧 */
  speed: number;
  /** 图层不透明度 0–1 */
  opacity: number;
  /** 图层整体缩放 */
  scale: number;
  /** 图层位移（px，合成坐标系） */
  x: number;
  y: number;
  /** 卡片专属属性覆盖（缺省值来自卡片 schema） */
  props: Record<string, unknown>;
  /** 时间轨上显示的自定义标签（缺省显示卡片名）——导入成片时的镜头/音效用它标注 */
  label?: string;
  /** 链接组 id：字幕与它的解说音频共用同一个 id，移动/裁剪/删除一起走；
   *  右键「断开链接」清除（见 linking.ts） */
  linkId?: string;
  /** 音量关键帧（音频轨自动化）：frame 相对 clip.start，volume 0–1 的音量系数。
   *  为空表示不做自动化，直接用卡片自身的 volume。 */
  volumeKeyframes?: VolumeKeyframe[];
}

/** 一个音量关键帧：frame 是片段内相对帧，volume 是 0–1 的增益系数 */
export interface VolumeKeyframe {
  frame: number;
  volume: number;
}

/** 关键帧按帧排序并裁剪到片段范围内（去重：同一帧只留最后一个） */
export const normalizeKeyframes = (
  kfs: VolumeKeyframe[],
  duration: number,
): VolumeKeyframe[] => {
  const byFrame = new Map<number, number>();
  for (const k of kfs) {
    const f = Math.min(Math.max(0, Math.round(k.frame)), Math.max(0, Math.round(duration)));
    byFrame.set(f, Math.min(1, Math.max(0, k.volume)));
  }
  return [...byFrame.entries()].map(([frame, volume]) => ({ frame, volume })).sort((a, b) => a.frame - b.frame);
};

/** 把关键帧裁到 [from, to] 区间并平移到 0 起点（切开/裁剪片段时用） */
export const keepKeyframes = (
  kfs: VolumeKeyframe[],
  from: number,
  to: number,
): VolumeKeyframe[] =>
  kfs.filter((k) => k.frame >= from && k.frame <= to).map((k) => ({ frame: k.frame - from, volume: k.volume }));

/** 在 at（相对帧）处切开：右半段从切点开始，并在 0 处补一个「切点当时的音量」，
 *  保证切开前后音量曲线不跳变 */
export const splitKeyframes = (
  kfs: VolumeKeyframe[],
  at: number,
  duration: number,
): VolumeKeyframe[] => {
  const right = keepKeyframes(kfs, at, duration);
  const atValue = volumeAt(kfs, at, 1);
  if (right.length === 0 || right[0].frame !== 0) right.unshift({ frame: 0, volume: atValue });
  return right;
};

/** 取某帧的音量系数：关键帧之间线性插值，两端各自保持端点值。
 *  没有关键帧时返回 fallback（= 卡片静态音量）。 */
export const volumeAt = (
  kfs: VolumeKeyframe[] | undefined,
  frame: number,
  fallback = 1,
): number => {
  if (!kfs || kfs.length === 0) return fallback;
  const pts = kfs;
  if (frame <= pts[0].frame) return pts[0].volume;
  const last = pts[pts.length - 1];
  if (frame >= last.frame) return last.volume;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (frame >= a.frame && frame <= b.frame) {
      const t = b.frame === a.frame ? 0 : (frame - a.frame) / (b.frame - a.frame);
      return a.volume + (b.volume - a.volume) * t;
    }
  }
  return last.volume;
};

export interface TrackData {
  id: string;
  name: string;
  hidden?: boolean;
  clips: ClipData[];
}

/** 轨道按媒体归三组：visual 画面（镜头/叠加层）、caption 字幕、audio 声音（音乐/旁白/音效）。
 *  solo（独奏）按组隔离：audio 组被 solo 时，画面与字幕照常（用户指定例外），只静音其余声音轨。 */
export type TrackGroup = "visual" | "caption" | "audio";

export const trackGroupOf = (name: string, label = ""): TrackGroup => {
  const n = name ?? "";
  const l = label ?? "";
  if (/字幕|caption|subtitle/i.test(n)) return "caption";
  if (
    /音效|sfx|sound|旁白|解说|配音|voice|narration|音乐|配乐|音频|music/i.test(`${n} ${l}`)
  )
    return "audio";
  return "visual";
};

/** 计算 solo 状态下被屏蔽（不渲染/不发声）的轨道 id 集合。
 *  - 无 solo 轨：全不屏蔽。
 *  - 声音轨被 solo：画面/字幕照常，只屏蔽其余声音轨（例外）。
 *  - 画面/字幕轨被 solo：只留 solo 所在组，其余组屏蔽。 */
export const computeSoloMuted = (tracks: TrackData[], soloIds: string[]): Set<string> => {
  const muted = new Set<string>();
  if (soloIds.length === 0) return muted;
  const groupOf = (t: TrackData) => trackGroupOf(t.name, t.clips[0]?.label ?? "");
  const soloGroups = new Set(
    soloIds.map((id) => {
      const t = tracks.find((x) => x.id === id);
      return t ? groupOf(t) : ("visual" as TrackGroup);
    }),
  );
  const soloHasAudio = soloGroups.has("audio");
  for (const t of tracks) {
    if (soloIds.includes(t.id)) continue;
    const g = groupOf(t);
    if (soloHasAudio ? g === "audio" : !soloGroups.has(g)) muted.add(t.id);
  }
  return muted;
};

export interface ProjectData {
  /** Visual preset; absent means the manifest's default, preserving older JSON. */
  themeId?: string;
  themeColors?: Record<string, string>;
  name: string;
  fps: number;
  width: number;
  height: number;
  /** 舞台底色（成片工程 AbsoluteFill 的 background；缺省近黑） */
  background?: string;
  /** 由哪个成片清单导入（清单 name + total）——`?import=project` 用它判断是否需要重新导入 */
  source?: string;
  tracks: TrackData[];
}

let seq = 0;
export const uid = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}${(seq++).toString(36)}`;

/** 内容精确结束帧（最晚 clip 结束；导出成片用，不带余量） */
export const projectEndFrame = (project: ProjectData): number => {
  let end = 0;
  for (const t of project.tracks)
    for (const c of t.clips) end = Math.max(end, c.start + c.duration);
  return end;
};

/** 工程总时长（帧）：最晚 clip 结束 + 1s 余量，最短 5s（编辑预览用；按工程 fps 换算） */
export const projectDuration = (project: ProjectData): number =>
  Math.max(5 * project.fps, projectEndFrame(project) + project.fps);
