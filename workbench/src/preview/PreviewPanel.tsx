import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Player } from "@remotion/player";
import { MainComposition } from "./Composition";
import { playerRef, seekTo } from "../playerRef";
import { projectDuration, useStore } from "../store";
import type { PreviewItem } from "../store";
import { fmtFrames } from "../time";
import { CARDS } from "../cards/registry";
import { cardFps, cardSize } from "../cards/types";
import { MANIFEST } from '../cards/projectCards';
import { themedProps } from '../theme';
import { cardName, t, useLocale, useT } from "../i18n";

/** 全屏按钮：把整块预览区（画面 + 走带条）切到全屏，Esc 或再点一次退出 */
const FullscreenButton: React.FC<{ full: boolean; onToggle: () => void }> = ({ full, onToggle }) => (
  <button
    className={"btn fs-btn" + (full ? " on" : "")}
    title={t("prev.fullscreen.title")}
    aria-pressed={full}
    onClick={onToggle}
  >
    <span className="fs-icon">{full ? "⤡" : "⛶"}</span>
    <span className="fs-label">{t("prev.fullscreen")}</span>
  </button>
);

/** 素材库点击预览：占据画面区，循环播放；主工程 Player 保持挂载（display:none） */
const ItemPreview: React.FC<{
  item: NonNullable<PreviewItem>;
  onClose: () => void;
  full: boolean;
  onToggleFull: () => void;
}> = ({ item, onClose, full, onToggleFull }) => {
  const themeId = useStore(s => s.project.themeId);
  const themeColors = useStore(s => s.project.themeColors);
  const t = useT();
  let body: React.ReactNode = null;
  let title = "";
  if (item.kind === "card") {
    const card = CARDS[item.cardId];
    title = card ? cardName(card) : item.cardId;
    if (card && card.kind !== "audio") {
      const { width, height } = cardSize(card);
      body = (
        <Player
          component={card.component}
          inputProps={themedProps(MANIFEST, card, themeId, {}, themeColors)}
          durationInFrames={Math.max(2, card.durationInFrames)}
          compositionWidth={width}
          compositionHeight={height}
          fps={cardFps(card)}
          autoPlay
          loop
          controls={false}
          clickToPlay
          numberOfSharedAudioTags={32}
          style={{ width: "100%", height: "100%" }}
          acknowledgeRemotionLicense
        />
      );
    } else {
      body = <div className="preview-audio">{t("prev.audioCard")}</div>;
    }
  } else {
    title = item.label;
    if (item.kind === "video")
      body = <video className="preview-media" src={`/${item.file}`} controls autoPlay loop />;
    else if (item.kind === "image")
      body = <img className="preview-media" src={`/${item.file}`} />;
    else
      body = (
        <div className="preview-audio">
          🔊 {item.label}
          <audio src={`/${item.file}`} controls autoPlay />
        </div>
      );
  }
  return (
    <>
      <div className="preview-stage">{body}</div>
      <div className="transport">
        <span className="preview-tag">{t("prev.tag")}</span>
        <b>{title}</b>
        <span className="dim" style={{ marginLeft: "auto" }}>{t("prev.dragHint")}</span>
        <FullscreenButton full={full} onToggle={onToggleFull} />
        <button className="btn" onClick={onClose}>
          {t("prev.back")}
        </button>
      </div>
    </>
  );
};

/** 走带条上的进度条：点击 / 拖动都能直接跳帧（拖动时只跟手，松开即停在该帧继续播） */
const Scrub: React.FC<{ duration: number; fps: number }> = ({ duration, fps }) => {
  const playhead = useStore((s) => s.playhead);
  const setPlayhead = useStore((s) => s.setPlayhead);
  const [drag, setDrag] = useState<number | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  /** 跳帧同时写回 store：暂停时 Player 不一定吐 frameupdate，时间码要靠这一步立刻对齐 */
  const goTo = (frame: number) => {
    setPlayhead(frame);
    seekTo(frame);
  };

  const frameAt = (clientX: number) => {
    const el = barRef.current;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    const t = Math.min(1, Math.max(0, (clientX - r.left) / Math.max(1, r.width)));
    return Math.round(t * Math.max(0, duration - 1));
  };
  const frame = drag ?? playhead;
  const pct = duration > 1 ? (frame / (duration - 1)) * 100 : 0;

  return (
    <div
      className={"scrub" + (drag !== null ? " dragging" : "")}
      ref={barRef}
      title={t("prev.scrub")}
      onPointerDown={(e) => {
        e.preventDefault();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* 合成事件/不支持指针捕获时忽略，靠 onPointerMove 跟手 */
        }
        const f = frameAt(e.clientX);
        setDrag(f);
        goTo(f);
      }}
      onPointerMove={(e) => {
        if (drag === null) return;
        const f = frameAt(e.clientX);
        setDrag(f);
        goTo(f);
      }}
      onPointerUp={() => setDrag(null)}
      onPointerCancel={() => setDrag(null)}
    >
      <div className="scrub-track">
        <div className="scrub-fill" style={{ width: `${pct}%` }} />
        <div className="scrub-knob" style={{ left: `${pct}%` }} />
      </div>
      <span className="scrub-tip">{fmtFrames(frame, fps)}</span>
    </div>
  );
};

/** 走带控制：唯一订阅 playhead 的预览端组件——播放中每帧只重渲染它，
 *  不能让 frameupdate 波及包含 <Player> 的父组件。 */
const Transport: React.FC<{
  duration: number;
  fps: number;
  loop: boolean;
  setLoop: (b: boolean) => void;
  sizeLabel: string;
  full: boolean;
  onToggleFull: () => void;
}> = ({ duration, fps, loop, setLoop, sizeLabel, full, onToggleFull }) => {
  const playhead = useStore((s) => s.playhead);
  const playing = useStore((s) => s.playing);
  const setPlayhead = useStore((s) => s.setPlayhead);
  const setPlaying = useStore((s) => s.setPlaying);

  /** 全屏进出会重挂 <Player>，playerRef 指向的是新实例：必须跟着 full 重新挂监听，
   *  否则播放/暂停事件还接在旧实例上，按钮永远停在 ▶、时间码也不再跟播。 */
  useEffect(() => {
    const p = playerRef.current;
    if (!p) return;
    const onFrame = (e: { detail: { frame: number } }) => setPlayhead(e.detail.frame);
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    p.addEventListener("frameupdate", onFrame);
    p.addEventListener("play", onPlay);
    p.addEventListener("pause", onPause);
    // 重挂后实例可能一开始就没有在播，先把状态对齐到真实播放器
    setPlaying(p.isPlaying());
    setPlayhead(p.getCurrentFrame());
    return () => {
      p.removeEventListener("frameupdate", onFrame);
      p.removeEventListener("play", onPlay);
      p.removeEventListener("pause", onPause);
    };
  }, [setPlayhead, setPlaying, full]);

  /** 按钮自己先切状态：部分环境（自动播放被拦、标签页在后台、刚重挂实例）player 不会回吐
   *  play/pause 事件，只靠事件驱动的图标就会一直停在 ▶。先按用户意图写真值，事件回来再校正。 */
  const onTogglePlay = () => {
    const next = !useStore.getState().playing;
    setPlaying(next);
    const p = playerRef.current;
    if (!p) return;
    if (next) p.play();
    else p.pause();
  };

  return (
    <div className="transport">
      <Scrub duration={duration} fps={fps} />
      <div className="transport-row">
        <button className="btn" title={t("prev.toStart")} onClick={() => seekTo(0)}>
          ⏮
        </button>
        <button className="btn btn-play" title={t("prev.playPause")} onClick={onTogglePlay}>
          {playing ? "⏸" : "▶"}
        </button>
        <span className="timecode">
          {fmtFrames(playhead, fps)} <span className="dim">/ {fmtFrames(duration, fps)}</span>
        </span>
        <label className="loop-toggle">
          <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} />
          {t("prev.loop")}
        </label>
        <span className="dim" style={{ marginLeft: "auto" }}>
          {sizeLabel}
        </span>
        <FullscreenButton full={full} onToggle={onToggleFull} />
      </div>
    </div>
  );
};

export const PreviewPanel: React.FC = () => {
  useLocale((s) => s.locale); // 语言切换时连带走带条一起重渲染
  const project = useStore((s) => s.project);
  const previewItem = useStore((s) => s.previewItem);
  const setPreview = useStore((s) => s.setPreview);
  const [loop, setLoop] = useState(true);

  const duration = projectDuration(project);
  const inputProps = useMemo(() => ({ project }), [project]);

  /** 全屏：切的是整块预览区（画面 + 走带条），Esc / 再点一次退出。
   *  优先用浏览器原生全屏；被拒（无用户手势、嵌入环境）时退化成铺满窗口的浮层。
   *  进出全屏要给 <Player> 换 key 重挂：Remotion Player 只在挂载时量一次容器尺寸，
   *  不重挂的话画面会停在原来的小尺寸（339×190）。重挂时用 fsFrame 接着播。 */
  const panelRef = useRef<HTMLDivElement>(null);
  const fsFrame = useRef(0);
  const [nativeFull, setNativeFull] = useState(false);
  const [cssFull, setCssFull] = useState(false);
  const full = nativeFull || cssFull;
  useEffect(() => {
    const onChange = () => {
      const entering = document.fullscreenElement === panelRef.current;
      if (!entering) {
        // 退出原生全屏（含按 Esc）：重挂窗口 Player 前把当前帧存进 fsFrame，
        // 否则新实例回到进入全屏前的旧帧，播放头停在原始位置。
        fsFrame.current = useStore.getState().playhead;
        useStore.getState().nudgeFollow();
      }
      setNativeFull(entering);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const toggleFull = useCallback(() => {
    fsFrame.current = useStore.getState().playhead;
    if (document.fullscreenElement) {
      useStore.getState().nudgeFollow();
      void document.exitFullscreen?.().catch(() => {});
      setCssFull(false);
      return;
    }
    if (cssFull) {
      useStore.getState().nudgeFollow();
      setCssFull(false);
      return;
    }
    // 先铺满窗口（同步生效，请求被拒 / 无用户手势时也成立），再顺带申请系统级全屏
    setCssFull(true);
    const el = panelRef.current;
    void el?.requestFullscreen?.({ navigationUI: "hide" })?.catch(() => {});
  }, [cssFull]);
  // F 进 / 出全屏，Esc 退出铺满浮层（输入框里不抢键）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ae = document.activeElement as HTMLElement | null;
      const tag = ae?.tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || ae?.isContentEditable;
      if (typing) return;
      if (e.key === "Escape" && cssFull) {
        fsFrame.current = useStore.getState().playhead;
        useStore.getState().nudgeFollow();
        setCssFull(false);
        return;
      }
      if (e.key !== "f" && e.key !== "F") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      toggleFull();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleFull, cssFull]);

  /** 全屏时走带条浮在画面上，鼠标静止 2.4s 自动淡出（鼠标一动就回来） */
  const [idle, setIdle] = useState(false);
  const idleTimer = useRef<number | undefined>(undefined);
  const poke = useCallback(() => {
    setIdle(false);
    window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => setIdle(true), 2400);
  }, []);
  useEffect(() => {
    if (!full) {
      setIdle(false);
      window.clearTimeout(idleTimer.current);
      return;
    }
    poke();
    return () => window.clearTimeout(idleTimer.current);
  }, [full, poke]);

  return (
    <div
      className={"preview-panel" + (full ? " is-full" : "") + (full && idle ? " ui-idle" : "")}
      ref={panelRef}
      onPointerMove={full ? poke : undefined}
      onPointerDown={full ? poke : undefined}
    >
      {previewItem && (
        <ItemPreview
          item={previewItem}
          onClose={() => setPreview(null)}
          full={full}
          onToggleFull={toggleFull}
        />
      )}
      <div className="preview-stage" style={previewItem ? { display: "none" } : undefined}>
        <Player
          key={full ? "player-full" : "player-window"}
          ref={playerRef}
          component={MainComposition}
          inputProps={inputProps}
          durationInFrames={duration}
          compositionWidth={project.width}
          compositionHeight={project.height}
          fps={project.fps}
          initialFrame={Math.min(fsFrame.current, Math.max(0, duration - 1))}
          loop={loop}
          controls={false}
          clickToPlay
          numberOfSharedAudioTags={32}
          style={{ width: "100%", height: "100%" }}
          acknowledgeRemotionLicense
        />
      </div>
      {!previewItem && (
        <Transport
          duration={duration}
          fps={project.fps}
          loop={loop}
          setLoop={setLoop}
          sizeLabel={`${project.width}×${project.height} · ${project.fps}fps`}
          full={full}
          onToggleFull={toggleFull}
        />
      )}
    </div>
  );
};
