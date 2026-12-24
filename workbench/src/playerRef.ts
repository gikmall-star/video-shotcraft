import { createRef } from "react";
import type { PlayerRef } from "@remotion/player";
import { useStore } from "./store";

/** 全局共享的 Player 句柄：时间轴 seek / 快捷键播放控制都走这里 */
export const playerRef = createRef<PlayerRef>();

/** 跳帧并同步 store：暂停时 Player 不一定吐 frameupdate，时间码/进度条要靠这一步立刻对齐 */
export const seekTo = (frame: number) => {
  const f = Math.max(0, Math.round(frame));
  useStore.getState().setPlayhead(f);
  playerRef.current?.seekTo(f);
};

/** 播放/暂停：状态先按用户意图写进 store，再驱动实例。
 *  某些环境（自动播放被拦、标签页在后台、刚重挂的实例）不会回吐 play/pause 事件，
 *  只靠事件驱动的按钮就会一直停在 ▶。 */
export const togglePlay = () => {
  const store = useStore.getState();
  const next = !store.playing;
  store.setPlaying(next);
  const p = playerRef.current;
  if (!p) return;
  if (next) p.play();
  else p.pause();
};
