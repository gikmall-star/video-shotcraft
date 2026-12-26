import React from "react";
import { inOffsetFps, clipDefaultsFor } from "../cards/types";
import { normalizeKeyframes, volumeAt, type ClipData, type VolumeKeyframe } from "../types";
import { CARDS } from "../cards/registry";
import { useStore } from "../store";
import { cardName, tx } from "../i18n";
import { openContextMenu, useL, type MenuEntry } from "../ui/overlays";
import { canReplaceAsset, pickAndReplace, renameClip } from "../ui/assetActions";

const SNAP_PX = 6;

/** 片段类型 → 整块底色（PR 式：视频蓝 / 字幕紫 / 音频青绿 / 音效琥珀 / 叠加层灰） */
export type ClipKind = "shot" | "caption" | "audio" | "sfx" | "overlay";
export const clipKind = (
  cardId: string,
  cardKind: string | undefined,
  trackName: string,
  label?: string,
): ClipKind => {
  const lab = label ?? "";
  if (cardKind === "video" || cardKind === "visual") return "shot";
  if (cardKind === "audio") {
    // 片段标签优先：音效轨上的「旁白」按解说上色
    if (/音效|sfx|sound/i.test(lab)) return "sfx";
    if (lab.trim()) return "audio";
    return /音效|sfx|sound/i.test(trackName) ? "sfx" : "audio";
  }
  if (cardId.includes(":caption:")) return "caption";
  if (cardId.includes(":overlay:") || cardId.includes(":transition:")) return "overlay";
  if (/字幕|caption|subtitle/i.test(trackName)) return "caption";
  if (/音效|sfx/i.test(trackName)) return "sfx";
  if (/音乐|音频|解说|voice|music/i.test(trackName)) return "audio";
  return "shot";
};

/** 吸附候选：其他 clip 的首尾 + 播放头（帧） */
const collectSnaps = (excludeClipId: string): number[] => {
  const s = useStore.getState();
  const out: number[] = [s.playhead, 0];
  for (const t of s.project.tracks)
    for (const c of t.clips) {
      if (c.id === excludeClipId) continue;
      out.push(c.start, c.start + c.duration);
    }
  return out;
};

export const ClipView: React.FC<{
  clip: ClipData;
  trackId: string;
  trackIdAt: (clientY: number) => string | null;
}> = ({ clip, trackId, trackIdAt }) => {
  const ppf = useStore((s) => s.pxPerFrame);
  const selected = useStore((s) => s.selectedClipId === clip.id);
  const select = useStore((s) => s.select);
  const commit = useStore((s) => s.commit);
  const updateClip = useStore((s) => s.updateClip);
  const moveClipToTrack = useStore((s) => s.moveClipToTrack);
  const tool = useStore((s) => s.tool);

  const card = CARDS[clip.cardId];
  const L = useL();

  const openMenuAt = (x: number, y: number) => {
    select(clip.id);
    const s = useStore.getState();
    const at = s.playhead;
    const inside = at > clip.start && at < clip.start + clip.duration;
    openContextMenu(
      x,
      y,
      [
        { id: "split", label: L("在播放头分割", "Split at playhead"), hint: "S", disabled: !inside },
        { id: "dup", label: L("再复制一份", "Duplicate"), hint: "⌘D" },
        { id: "s1", sep: true },
        { id: "copy", label: L("复制", "Copy"), hint: "⌘C" },
        { id: "cut", label: L("剪切", "Cut"), hint: "⌘X" },
        { id: "paste", label: L("粘贴到播放头", "Paste at playhead"), hint: "⌘V", disabled: !s.clipboard },
        { id: "s2", sep: true },
        {
          id: "replace",
          label: L("替换素材…", "Replace media…"),
          disabled: !canReplaceAsset(clip.cardId),
        },
        { id: "rename", label: L("重命名片段…", "Rename clip…") },
        {
          id: "reset",
          label: L("复位时长 / 变速 / 位移", "Reset timing & transform"),
        },
        { id: "s3", sep: true },
        // 音频片段：音量关键帧直接从片段上管，不用绕去属性面板
        ...(card?.kind === "audio"
          ? ([
              {
                id: "addkf",
                label: L("在播放头加音量关键帧", "Add volume keyframe at playhead"),
                disabled: !inside,
              },
              {
                id: "clearkf",
                label: L("清除全部音量关键帧", "Clear volume keyframes"),
                disabled: !(clip.volumeKeyframes ?? []).length,
              },
              { id: "s3b", sep: true },
            ] as MenuEntry[])
          : []),
        {
          id: "unlink",
          label: L("断开链接（字幕 ↔ 解说）", "Unlink caption ↔ voice"),
          disabled: !clip.linkId,
        },
        {
          id: "relink",
          label: L("重新链接字幕 / 解说…", "Relink caption / voice…"),
          disabled: !!clip.linkId,
        },
        { id: "s4", sep: true },
        { id: "del", label: L("删除", "Delete"), hint: "⌫", danger: true },
      ],
      (id) => {
        const st = useStore.getState();
        if (id === "split") st.splitClip(clip.id, st.playhead);
        else if (id === "dup") st.duplicateClip(clip.id);
        else if (id === "copy") st.copyClip(clip.id);
        else if (id === "cut") st.copyClip(clip.id, true);
        else if (id === "paste") st.pasteClipAt(trackId, st.playhead);
        else if (id === "replace") void pickAndReplace(clip.id);
        else if (id === "rename") renameClip(clip.id);
        else if (id === "del") st.removeClip(clip.id);
        else if (id === "unlink") st.breakLink(clip.id);
        else if (id === "relink") st.relinkClip(clip.id);
        else if (id === "addkf") {
          st.commit();
          const cur = clip.volumeKeyframes ?? [];
          const local = Math.round(Math.min(clip.duration, Math.max(0, st.playhead - clip.start)));
          const volume = volumeAt(cur, local, Math.min(1, Math.max(0, Number((clip.props as Record<string, unknown>)?.volume ?? 1))));
          st.updateClip(clip.id, {
            volumeKeyframes: normalizeKeyframes([...cur, { frame: local, volume }], clip.duration),
          });
        } else if (id === "clearkf") {
          st.commit();
          st.updateClip(clip.id, { volumeKeyframes: undefined });
        }
        else if (id === "reset") {
          st.commit();
          const base = card ? clipDefaultsFor(card, st.project.fps).duration : clip.duration;
          st.updateClip(clip.id, {
            duration: base,
            inOffset: 0,
            speed: 1,
            opacity: 1,
            scale: 1,
            x: 0,
            y: 0,
          });
        }
      },
    );
  };

  // 右键（contextmenu）+ 片段右上角的 ⋮ 按钮，两条路都能调出同一份菜单
  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    // 右键先把目标片段选中再弹菜单：否则菜单动作（分割/复制/删除）会作用到上一次左键选中的片段
    select(clip.id);
    commit();
    openMenuAt(e.clientX, e.clientY);
  };
  const onMenuButton = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    select(clip.id);
    commit();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    openMenuAt(r.left, r.bottom + 4);
  };

  const applySnap = (frame: number, dur: number): number => {
    const tol = SNAP_PX / ppf;
    for (const snap of collectSnaps(clip.id)) {
      if (Math.abs(frame - snap) < tol) return Math.round(snap);
      if (Math.abs(frame + dur - snap) < tol) return Math.round(snap - dur);
    }
    return frame;
  };

  const onBodyDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    // 抓手工具下：片段也用于整体平移时间线，不启动片段拖拽，事件冒泡给滚动区平移手势
    if (tool === "hand") return;
    e.stopPropagation();
    select(clip.id);
    commit();
    const startX = e.clientX;
    const orig = { start: clip.start, duration: clip.duration };
    let curTrack = trackId;
    let moved = false;
    const onMove = (ev: PointerEvent) => {
      moved = true;
      const df = (ev.clientX - startX) / ppf;
      let ns = Math.max(0, Math.round(orig.start + df));
      ns = Math.max(0, applySnap(ns, orig.duration));
      updateClip(clip.id, { start: ns });
      const tid = trackIdAt(ev.clientY);
      if (tid && tid !== curTrack) {
        moveClipToTrack(clip.id, tid);
        curTrack = tid;
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      if (!moved) return;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
  };

  const onTrimDown = (side: "left" | "right") => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if (tool === "hand") return;
    e.stopPropagation();
    select(clip.id);
    commit();
    const startX = e.clientX;
    const orig = {
      start: clip.start,
      duration: clip.duration,
      inOffset: clip.inOffset,
      speed: clip.speed,
    };
    const onMove = (ev: PointerEvent) => {
      const df = Math.round((ev.clientX - startX) / ppf);
      if (side === "left") {
        let d = df;
        d = Math.max(d, -orig.start); // 不越过时间轴 0 点
        d = Math.max(d, Math.ceil(-orig.inOffset / orig.speed)); // 裁入点不为负
        d = Math.min(d, orig.duration - 2);
        updateClip(clip.id, {
          start: orig.start + d,
          duration: orig.duration - d,
          inOffset: Math.max(0, orig.inOffset + d * orig.speed),
        });
      } else {
        const d = Math.max(df, 2 - orig.duration);
        updateClip(clip.id, { duration: orig.duration + d });
      }
    };
    const onUp = () => window.removeEventListener("pointermove", onMove);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
  };

  const fps = useStore((s) => s.project.fps);
  const trackName = useStore((s) => s.project.tracks.find((t) => t.id === trackId)?.name ?? "");
  const durSec = (clip.duration / fps).toFixed(1);
  // 句内切点（AI 编排的多镜头转场）：清单里以 props.cuts = "212,300" 传入，只作图上的标记
  const cutFrames = String((clip.props as Record<string, unknown>)?.cuts ?? "")
    .split(",")
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v) && v > 0 && v < clip.duration);

  // 音量自动化折线（viewBox 0..100 × 0..40，纵向 40=静音、0=满音量）
  const vk = clip.volumeKeyframes;
  const isAudio = card?.kind === "audio";
  const baseVol = Math.min(1, Math.max(0, Number((clip.props as Record<string, unknown>)?.volume ?? 1)));
  const volTop = vk && vk.length > 0
    ? Math.max(0.2, baseVol, ...vk.map((k) => Math.min(1, Math.max(0, k.volume))))
    : 1;
  const volY = (v: number) => 40 - (Math.min(1, Math.max(0, v)) / volTop) * 40;
  const volPolyline = vk && vk.length > 0
    ? [
        `0,${volY(vk[0].volume)}`,
        ...vk.map((k) => `${((k.frame / Math.max(1, clip.duration)) * 100).toFixed(2)},${volY(k.volume)}`),
        `100,${volY(vk[vk.length - 1].volume)}`,
      ].join(" ")
    : null;

  /** 找这条片段在 store 里的最新状态（拖动时要连续读写，闭包里的 clip 是旧的） */
  const liveClip = (): ClipData | undefined => {
    for (const t of useStore.getState().project.tracks) {
      const c = t.clips.find((c) => c.id === clip.id);
      if (c) return c;
    }
    return undefined;
  };

  const writeKfs = (next: VolumeKeyframe[]) => {
    const st = useStore.getState();
    const clean = normalizeKeyframes(next, clip.duration);
    st.updateClip(clip.id, { volumeKeyframes: clean.length ? clean : undefined });
  };

  /** 拖片段上的关键帧圆点：横=时间、纵=音量（纵向按当前自适应刻度换算） */
  const onKfDown = (idx: number) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    select(clip.id);
    commit();
    const host = (e.currentTarget as HTMLElement).closest(".clip") as HTMLElement | null;
    const h = Math.max(10, host?.getBoundingClientRect().height ?? 40);
    const arr = liveClip()?.volumeKeyframes ?? [];
    const orig = arr[idx] ?? arr[arr.length - 1];
    if (!orig) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const scale = Math.max(0.05, volTop);
    let lastFrame = orig.frame;
    const onMove = (ev: PointerEvent) => {
      const live = liveClip();
      const cur = live?.volumeKeyframes ?? [];
      // 数组会被排序/去重，索引不可靠：按上一次写进去的帧号定位那个点
      let at = cur.findIndex((k) => k.frame === lastFrame);
      if (at < 0) {
        let best = Infinity;
        cur.forEach((k, j) => {
          const d = Math.abs(k.frame - lastFrame);
          if (d < best) {
            best = d;
            at = j;
          }
        });
      }
      if (at < 0) return;
      const frame = Math.round(Math.min(clip.duration, Math.max(0, orig.frame + (ev.clientX - startX) / ppf)));
      const volume = Math.min(1, Math.max(0, orig.volume + ((startY - ev.clientY) / h) * scale));
      lastFrame = frame;
      writeKfs(cur.map((k, j) => (j === at ? { frame, volume } : k)));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  /** 右键关键帧圆点：删这一个 / 删全部 */
  const onKfMenu = (idx: number) => (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    select(clip.id);
    openContextMenu(
      e.clientX,
      e.clientY,
      [
        { id: "delkf", label: L("删除这个音量关键帧", "Delete this volume keyframe"), danger: true },
        { id: "delallkf", label: L("删除全部音量关键帧", "Delete all volume keyframes"), danger: true },
      ],
      (id) => {
        const st = useStore.getState();
        const cur = liveClip()?.volumeKeyframes ?? [];
        st.commit();
        if (id === "delkf") {
          const next = cur.filter((_, j) => j !== idx);
          st.updateClip(clip.id, { volumeKeyframes: next.length ? next : undefined });
        } else {
          st.updateClip(clip.id, { volumeKeyframes: undefined });
        }
      },
    );
  };

  /** 双击音频片段空白处 = 在该位置按当前曲线值插一个关键帧 */
  const onDblClick = (e: React.MouseEvent) => {
    if (!isAudio) return;
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    if (r.width <= 0) return;
    const frame = Math.round(Math.min(clip.duration, Math.max(0, ((e.clientX - r.left) / r.width) * clip.duration)));
    const cur = liveClip()?.volumeKeyframes ?? [];
    const volume = volumeAt(cur, frame, baseVol);
    commit();
    writeKfs([...cur, { frame, volume }]);
  };

  return (
    <div
      className={`clip kind-${clipKind(clip.cardId, card?.kind, trackName, clip.label)}${selected ? " selected" : ""}`}
      style={{
        left: clip.start * ppf,
        width: Math.max(ppf < 1 ? 14 : 8, clip.duration * ppf),
      }}
      onPointerDown={onBodyDown}
      onContextMenu={onContextMenu}
      onDoubleClick={onDblClick}
    >
      <div className="clip-label">
        <span className="clip-name">{clip.label ? tx(clip.label) : card ? cardName(card) : clip.cardId}</span>
        <span className="clip-meta">
          {durSec}s
          {clip.linkId && (
            <em className="badge link" title={L("已链接字幕 / 解说（右键可断开）", "Linked caption / voice")}>
              🔗
            </em>
          )}
          {clip.speed !== 1 && <em className="badge">{clip.speed}×</em>}
          {clip.inOffset > 0 && <em className="badge">✂{(clip.inOffset / inOffsetFps(card, fps)).toFixed(1)}s</em>}
          {clip.opacity < 1 && <em className="badge">{Math.round(clip.opacity * 100)}%</em>}
        </span>
      </div>
      <div className="trim trim-l" onPointerDown={onTrimDown("left")} />
      <div className="trim trim-r" onPointerDown={onTrimDown("right")} />
      {/* 音量自动化：直接在片段上画出曲线，不打开属性面板也能看出哪里在推拉音量 */}
      {volPolyline && (
        <svg className="clip-vol" viewBox="0 0 100 40" preserveAspectRatio="none">
          <polyline
            points={volPolyline}
            fill="none"
            stroke="rgba(255,255,255,0.75)"
            strokeWidth="1.5"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )}
      {/* 关键帧圆点：拖 = 改时间/音量，右键 = 删除；双击片段空白处可加点 */}
      {isAudio &&
        (clip.volumeKeyframes ?? []).map((k, i) => (
          <button
            key={`${k.frame}-${i}`}
            type="button"
            className="vol-kf"
            style={{
              left: `${(Math.min(clip.duration, Math.max(0, k.frame)) / Math.max(1, clip.duration)) * 100}%`,
              top: `${(1 - Math.min(1, Math.max(0, k.volume)) / volTop) * 100}%`,
            }}
            title={`${(k.frame / fps).toFixed(2)}s · ${Math.round(k.volume * 100)}%（拖动改值，右键删除）`}
            onPointerDown={onKfDown(i)}
            onContextMenu={onKfMenu(i)}
            onClick={(e) => e.stopPropagation()}
          />
        ))}
      <button className="clip-menu" title="更多操作" onClick={onMenuButton}>
        ⋮
      </button>
      {cutFrames.map((f) => (
        <div
          key={f}
          className="cut-mark"
          style={{ left: f * ppf }}
          title={`切点 / 转场 @ ${((clip.start + f) / fps).toFixed(2)}s`}
          onPointerDown={(e) => {
            e.stopPropagation();
            select(clip.id);
            useStore.getState().setPlayhead(clip.start + f);
          }}
        >
          {/* 转场段宽度 = 原片该切点实际用掉的帧数（拿不到就画 8 帧宽的示意） */}
          <i className="cut-mark-beam" style={{ width: Math.max(6, 8 * ppf) }} />
        </div>
      ))}
    </div>
  );
};
