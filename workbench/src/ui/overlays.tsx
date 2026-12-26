import React, { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { MEDIA_ITEMS, type MediaItem } from '../mediaManifest';
import { useLocale } from '../i18n';

/** 右键菜单 / 素材选择器：一个模块级 UI 层，任何面板都能调，
 *  由 App 里挂一次 <WorkbenchOverlays/> 负责渲染。 */

export type MenuEntry =
  | {
      id: string;
      label: string;
      hint?: string;
      disabled?: boolean;
      danger?: boolean;
    }
  | { id: string; sep: true };

export type MenuState = {
  x: number;
  y: number;
  openedAt: number;
  entries: MenuEntry[];
  onPick: (id: string) => void;
} | null;

type PickerKind = 'visual' | 'audio';

/** 最近一次自绘菜单打开的时刻：用来判断"这次右键有没有被某个面板接管" */
let lastMenuAt = 0;
/** 兜底菜单：右键落在没有任何自定义菜单的区域时，由 App 注册的这份菜单顶上，
 *  保证全窗口永远不会弹出浏览器原生菜单、也永远不会"什么都不发生"。 */
type FallbackMenu = () => { entries: MenuEntry[]; onPick: (id: string) => void };
let fallbackMenu: FallbackMenu | null = null;
export const setFallbackMenu = (f: FallbackMenu | null) => {
  fallbackMenu = f;
};

/** 输入类元素里保留原生右键（粘贴、拼写检查） */
const allowsNativeMenu = (el: EventTarget | null) =>
  !!el &&
  el instanceof HTMLElement &&
  (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);

export const useUI = create<{
  menu: MenuState;
  picker: { kind: PickerKind; current?: string; resolve: (file: string | null) => void } | null;
  openMenu: (x: number, y: number, entries: MenuEntry[], onPick: (id: string) => void) => void;
  closeMenu: () => void;
  openPicker: (kind: PickerKind, current?: string) => Promise<string | null>;
  closePicker: (file: string | null) => void;
}>((set, get) => ({
  menu: null,
  picker: null,
  openMenu: (x, y, entries, onPick) => {
    lastMenuAt = performance.now();
    set({ menu: { x, y, openedAt: lastMenuAt, entries, onPick } });
  },
  closeMenu: () => set({ menu: null }),
  openPicker: (kind, current) =>
    new Promise<string | null>((resolve) => {
      set({ picker: { kind, current, resolve } });
    }),
  closePicker: (file) => {
    const p = get().picker;
    set({ picker: null });
    p?.resolve(file);
  },
}));

/** 组件里用的双语短标签（不进 i18n 词典：这两块 UI 只有中英两版就够） */
export const useL = () => {
  const locale = useLocale((s) => s.locale);
  return (zh: string, en: string) => (locale === 'zh' ? zh : locale === 'ru' ? zh : en);
};

const MenuList: React.FC<{ menu: NonNullable<MenuState> }> = ({ menu }) => {
  const close = useUI((s) => s.closeMenu);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: menu.x, y: menu.y });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let x = menu.x;
    let y = menu.y;
    if (x + r.width > window.innerWidth - 8) x = Math.max(8, window.innerWidth - r.width - 8);
    if (y + r.height > window.innerHeight - 8) y = Math.max(8, window.innerHeight - r.height - 8);
    setPos({ x, y });
  }, [menu]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      // 关键：真正的右键会带来 follow-up mousedown（button=2）。
      // 如果把它当成"点了别处"，菜单就会在出现的同一瞬间被自己关掉——
      // Edge / Chrome 上"右键什么都看不到"就是这么来的。所以只认左键。
      if (e.button !== 0) return;
      if (performance.now() - menu.openedAt < 250) return;
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [close, menu.openedAt]);

  return (
    <div className="ctx-menu" ref={ref} style={{ left: pos.x, top: pos.y }} role="menu">
      {menu.entries.map((e) =>
        'sep' in e ? (
          <div key={e.id} className="ctx-sep" />
        ) : (
          <button
            key={e.id}
            role="menuitem"
            className={`ctx-item${e.danger ? ' danger' : ''}`}
            disabled={e.disabled}
            onClick={() => {
              if (e.disabled) return;
              close();
              menu.onPick(e.id);
            }}
          >
            <span className="ctx-label">{e.label}</span>
            {e.hint && <span className="ctx-hint">{e.hint}</span>}
          </button>
        ),
      )}
    </div>
  );
};

/** 本会话内从本机其他目录导入的素材：清单由构建期静态生成，导入的新文件先挂在这里，
 *  让当前会话再次打开选择窗口时也能看到（下次重新生成索引后归入正式清单）。 */
const extraImports: MediaItem[] = [];

const Picker: React.FC = () => {
  const picker = useUI((s) => s.picker);
  const closePicker = useUI((s) => s.closePicker);
  const L = useL();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'all' | 'image' | 'video' | 'audio'>('all');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (picker) {
      setQ('');
      setKind(picker.kind === 'audio' ? 'audio' : 'all');
      setBusy(false);
    }
  }, [picker]);

  const accept =
    picker?.kind === 'audio'
      ? '.wav,.mp3,.m4a,.aac,.ogg,.flac'
      : '.png,.jpg,.jpeg,.webp,.gif,.svg,.mp4,.webm,.mov';

  const onPickLocal = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = ''; // 清空 value，保证再次选同一文件也能触发 change
    if (!f) return;
    setBusy(true);
    try {
      const buf = await f.arrayBuffer();
      const r = await fetch('/api/asset/import', {
        method: 'POST',
        headers: {
          'x-filename': encodeURIComponent(f.name),
          'content-type': f.type || 'application/octet-stream',
        },
        body: buf,
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.file) throw new Error(data?.error ?? String(r.status));
      extraImports.push({
        file: data.file,
        dir: 'imported',
        name: data.name ?? f.name,
        kind: data.kind,
      });
      closePicker(data.file);
    } catch (err) {
      window.alert(L('导入失败：', 'Import failed: ') + (err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  };

  const items = useMemo(() => {
    if (!picker) return [];
    const pool = [...extraImports, ...MEDIA_ITEMS].filter((m) =>
      picker.kind === 'audio' ? m.kind === 'audio' : m.kind !== 'audio',
    );
    const k = q.trim().toLowerCase();
    return pool
      .filter((m) => (kind === 'all' ? true : m.kind === kind))
      .filter((m) => (k ? `${m.name} ${m.file}`.toLowerCase().includes(k) : true))
      .slice(0, 240);
  }, [picker, q, kind]);

  if (!picker) return null;
  const total = [...extraImports, ...MEDIA_ITEMS].filter((m) =>
    picker.kind === 'audio' ? m.kind === 'audio' : m.kind !== 'audio',
  ).length;

  return (
    <div className="picker-backdrop" onMouseDown={() => closePicker(null)}>
      <div className="picker" onMouseDown={(e) => e.stopPropagation()}>
        <div className="picker-head">
          <strong>{L('选择素材', 'Choose media')}</strong>
          <span className="dim">
            {L('工程 public/ 共', 'project public/')} {total}
          </span>
          <span style={{ flex: 1 }} />
          <button className="btn" onClick={() => closePicker(null)}>
            ✕
          </button>
        </div>
        <div className="picker-bar">
          <input
            autoFocus
            placeholder={L('搜索文件名…', 'Search file name…')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {(['all', 'image', 'video', 'audio'] as const)
            .filter((k) =>
              picker.kind === 'audio' ? k === 'all' || k === 'audio' : k !== 'audio',
            )
            .map((k) => (
              <button
                key={k}
                className={`mini${kind === k ? ' on' : ''}`}
                onClick={() => setKind(k)}
              >
                {k === 'all' ? L('全部', 'All') : k === 'image' ? L('图片', 'Image') : k === 'video' ? L('视频', 'Video') : L('音频', 'Audio')}
              </button>
            ))}
          <button
            className="btn"
            disabled={busy}
            title={L('从本机其他目录选择文件（自动导入工程素材库）', 'Pick a file from another local folder (imported into the project)')}
            onClick={() => fileRef.current?.click()}
          >
            {busy ? L('导入中…', 'Importing…') : L('📁 本机其他目录', '📁 From disk')}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept={accept}
            style={{ display: 'none' }}
            onChange={onPickLocal}
          />
        </div>
        <div className="picker-grid">
          {items.map((m) => (
            <button
              key={m.file}
              className={`picker-cell${picker.current && m.file === picker.current ? ' active' : ''}`}
              title={m.file}
              onClick={() => closePicker(m.file)}
            >
              {m.kind === 'image' && <img src={`/${m.file}`} loading="lazy" />}
              {m.kind === 'video' && <video src={`/${m.file}`} muted preload="metadata" />}
              {m.kind === 'audio' && <span className="picker-audio">♪</span>}
              <span className="picker-name">{m.name}</span>
            </button>
          ))}
          {items.length === 0 && <div className="dim" style={{ padding: 16 }}>{L('没有匹配的素材', 'No match')}</div>}
        </div>
        {items.length >= 240 && (
          <div className="dim" style={{ padding: '0 12px 10px' }}>
            {L('只显示前 240 个，用搜索缩小范围', 'Showing first 240 — refine with search')}
          </div>
        )}
      </div>
    </div>
  );
};

export const openContextMenu = (
  x: number,
  y: number,
  entries: MenuEntry[],
  onPick: (id: string) => void,
) => useUI.getState().openMenu(x, y, entries, onPick);

export const openAssetPicker = (kind: PickerKind, current?: string) =>
  useUI.getState().openPicker(kind, current || undefined);

/** 外层容器用来判断"内层刚开过菜单没有"（原生事件已被 capture 阶段 preventDefault，
 *  所以不能用 e.defaultPrevented 判断，只能看这个时间戳） */
export const menuJustOpened = (ms = 60) => performance.now() - lastMenuAt < ms;

export const WorkbenchOverlays: React.FC = () => {
  const menu = useUI((s) => s.menu);
  // 全窗口屏蔽浏览器原生右键菜单：capture 阶段先 preventDefault，
  // 再在 bubble 阶段检查"有没有自定义菜单接管"，没有就弹兜底菜单。
  useEffect(() => {
    const onCtxCapture = (e: MouseEvent) => {
      if (allowsNativeMenu(e.target)) return;
      e.preventDefault();
    };
    // 有些内嵌浏览器 / Electron 宿主会把真实右键吞掉，不向页面派发 contextmenu。
    // 所以右键按下（pointerdown button=2）时自己补发一个 contextmenu，走同一套面板菜单。
    const onRightDown = (e: PointerEvent) => {
      if (e.button !== 2) return;
      if (allowsNativeMenu(e.target)) return;
      e.preventDefault();
      const t = e.target as Element | null;
      if (!t) return;
      t.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: e.clientX,
          clientY: e.clientY,
          button: 2,
          buttons: 2,
        }),
      );
    };
    const onCtxBubble = (e: MouseEvent) => {
      if (allowsNativeMenu(e.target)) return;
      // 组件自己的 onContextMenu 刚刚开过菜单 → 不重复弹
      if (performance.now() - lastMenuAt < 200) return;
      const f = fallbackMenu?.();
      if (!f || f.entries.length === 0) return;
      useUI.getState().openMenu(e.clientX, e.clientY, f.entries, f.onPick);
    };
    // 键盘等价操作：Shift+F10 / 菜单键（选中片段或鼠标位置附近弹同一份兜底菜单）
    const onKey = (e: KeyboardEvent) => {
      if (allowsNativeMenu(e.target)) return;
      if (!(e.key === 'F10' && e.shiftKey)) return;
      e.preventDefault();
      const f = fallbackMenu?.();
      if (!f) return;
      const r = document.querySelector('.app')?.getBoundingClientRect();
      useUI
        .getState()
        .openMenu((r?.left ?? 0) + 260, (r?.top ?? 0) + 200, f.entries, f.onPick);
    };
    window.addEventListener('contextmenu', onCtxCapture, true);
    window.addEventListener('contextmenu', onCtxBubble, false);
    window.addEventListener('pointerdown', onRightDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('contextmenu', onCtxCapture, true);
      window.removeEventListener('contextmenu', onCtxBubble, false);
      window.removeEventListener('pointerdown', onRightDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, []);
  return (
    <>
      {menu && <MenuList menu={menu} />}
      <Picker />
    </>
  );
};
