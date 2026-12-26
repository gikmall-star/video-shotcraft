import React from "react";
import { useStore } from "../store";
import { useL } from "../ui/overlays";
import {
  TRANS_MIME,
  applyTransitionTemplate,
  hasTransitionProps,
  transitionTemplates,
} from "../timeline/Transitions";

/** 素材库 → 转场：模板列表，可拖到时间线两段素材的交界（转场框）上，也可点一下应用到当前选中片段 */
export const TransitionPanel: React.FC = () => {
  const L = useL();
  const selectedClipId = useStore((s) => s.selectedClipId);
  const templates = transitionTemplates();

  const selClip = (() => {
    const s = useStore.getState();
    if (!s.selectedClipId) return null;
    for (const t of s.project.tracks) {
      const c = t.clips.find((x) => x.id === s.selectedClipId);
      if (c) return c;
    }
    return null;
  })();
  const canApply = !!selClip && hasTransitionProps(selClip);

  const items = [
    { value: "hardCut", label: L("硬切（无转场）", "Hard cut") },
    { value: "", label: L("恢复原片自动", "Restore auto") },
    ...templates,
  ];

  return (
    <div className="lib-cat" style={{ whiteSpace: "normal" }}>
      <div className="lib-cat" style={{ padding: 0 }}>
        {L("转场模板", "Transitions")}
      </div>
      <div className="dim" style={{ marginBottom: 8, lineHeight: 1.5 }}>
        {canApply
          ? L("拖到时间线上两段素材的交界处，点一下应用到选中片段", "Drag onto a cut, or click to apply to the selected clip")
          : L("拖到时间线上两段素材的交界处（先选中一段素材也可点击应用）", "Drag onto a cut in the timeline")}
      </div>
      <button
        className="btn"
        style={{ width: "100%", marginBottom: 10, whiteSpace: "normal" }}
        title={L("把所有还没挂转场（硬切/自动）的镜头段统一补成标准叠化；已挂转场的不动", "Add dissolve to every cut that has no transition yet; keep existing ones")}
        onClick={() => useStore.getState().fillMissingDissolve()}
      >
        {L("全部补齐标准叠化（已有转场不动）", "Fill all missing with dissolve")}
      </button>
      <div className="tr-lib">
        {items.map((it) => (
          <div
            key={it.value || "auto"}
            className="tr-lib-item"
            draggable
            title={L("拖到时间线交界处", "Drag onto a cut")}
            onDragStart={(e) => {
              e.dataTransfer.setData(TRANS_MIME, it.value);
              e.dataTransfer.effectAllowed = "copy";
            }}
            onClick={() => {
              if (!selectedClipId || !canApply || !selClip) return;
              applyTransitionTemplate(selClip, it.value);
            }}
          >
            <i className="tr-lib-chip" />
            <span>{it.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
