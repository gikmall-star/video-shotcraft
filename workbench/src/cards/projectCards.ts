import type React from "react";
import type { CardDef } from "./types";
import type { ManifestUnit, WorkbenchManifest } from "./manifest";
import { UNIT_KINDS, groupUnits, unitsOf } from "./manifest";
import { WORKBENCH as RAW } from "@proj/workbench";
import { EXTRA_MANIFESTS } from "./workbench-extras.generated";
export { unitsOf } from "./manifest";
export type { UnitKind } from "./manifest";

/** 已链接成片工程的清单（未链接 / 工程没写 workbench.ts 时为 null） */
export const MANIFEST: WorkbenchManifest | null = (RAW ?? null) as WorkbenchManifest | null;

/** 同一台机器上常常并行推进多集：工程目录里可以放 `workbench-<集>.ts(x)` 作为同构清单备份。
 *  这里把它们的卡也一起注册进卡表——无论 `src/workbench.ts` 当前写的是哪一集，
 *  另一集的存档 clip 仍然找得到自己的卡（否则整片变黑、属性面板显示「没有开放素材参数」）。
 *  导入表由 scripts/gen-workbench-extras.mjs 生成成普通静态 import：
 *  import.meta.glob 是 Vite 专有语法，Remotion 的 webpack 打包会直接抛 `{}.glob is not a function`，
 *  导出成片必挂。 */
const EXTRA: WorkbenchManifest[] = EXTRA_MANIFESTS.filter((m) => !!m && m !== MANIFEST);

const KIND_LABEL = { shot: "镜头", transition: "转场", caption: "字幕", overlay: "叠加层" } as const;
const KIND_ACCENT: Record<keyof typeof KIND_LABEL, string> = {
  shot: "#4c9aff",
  transition: "#f7c948",
  caption: "#34c759",
  overlay: "#8e8e93",
};

/** 成片单元卡 + 每个单元对应的卡 id（导入器用）。分组来自 manifest.groupUnits——
 *  与内容哈希同一份拓扑，保证「存档没过期」等价于「存档里的 cardId 仍指向同一组单元」 */
const build = (m: WorkbenchManifest | null) => {
  const cards: CardDef[] = [];
  const cardIdOfUnit = m ? groupUnits(m) : new Map<ManifestUnit, string>();
  if (!m) return { cards, cardIdOfUnit };
  for (const kind of UNIT_KINDS) {
    const byCard = new Map<string, ManifestUnit[]>();
    for (const u of unitsOf(m, kind)) {
      const id = cardIdOfUnit.get(u)!;
      const g = byCard.get(id);
      if (g) g.push(u);
      else byCard.set(id, [u]);
    }
    for (const [id, units] of byCard) {
      const first = units[0];
      const name =
        units.find((u) => u.cardName)?.cardName ??
        (units.length > 1 ? `${KIND_LABEL[kind]} · ${componentName(first.component)}` : (first.label ?? first.id));
      cards.push({
        id,
        name,
        category: "成片单元",
        durationInFrames: Math.max(2, first.duration),
        // 成片单元按成片自己的帧率编排（不是卡片库的 30fps）
        sourceFps: m.fps,
        width: m.width,
        height: m.height,
        component: first.component,
        themeKey: first.themeKey,
        schema: first.schema ?? [],
        durationProp: first.durationProp,
        accent: first.accent ?? KIND_ACCENT[kind],
      });
    }
  }
  return { cards, cardIdOfUnit };
};

const componentName = (c: React.ComponentType<Record<string, unknown>>) =>
  (c as { displayName?: string }).displayName ?? c.name ?? "组件";

const built = build(MANIFEST);
// 其它集的卡也进注册表（id 已带集数前缀，正常不会撞；撞了保留当前清单那一张）
for (const m of EXTRA) {
  for (const c of build(m).cards) if (!built.cards.some((x) => x.id === c.id)) built.cards.push(c);
}
export const PROJECT_CARDS: CardDef[] = built.cards;
export const cardIdOfUnit = (u: ManifestUnit) => built.cardIdOfUnit.get(u)!;

/** 原成片整条合成（清单可选提供），Studio 注册为 ProjOriginal 供逐帧对照 */
export const ORIGINAL = MANIFEST?.original ?? null;
