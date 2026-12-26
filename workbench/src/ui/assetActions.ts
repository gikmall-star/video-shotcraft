import { CARDS } from '../cards/registry';
import type { CardDef } from '../cards/types';
import { useStore } from '../store';
import { useLocale } from '../i18n';
import { openAssetPicker } from './overlays';

const isZh = () => useLocale.getState().locale !== 'en';
const say = (zh: string, en: string) => (isZh() ? zh : en);

/** clip 上能承载"素材路径"的 schema 字段名（成片单元用 srcOverride/src，媒体卡用 file） */
export const assetKeyOf = (card: CardDef | undefined): string | null => {
  if (!card) return null;
  const keys = card.schema.map((f) => f.key);
  if (keys.includes('srcOverride')) return 'srcOverride';
  if (keys.includes('src')) return 'src';
  if (keys.includes('file')) return 'file';
  return null;
};

export const canReplaceAsset = (cardId: string) => assetKeyOf(CARDS[cardId]) !== null;

/** 某 schema 字段名是否为素材路径字段（srcOverride / src / file），供面板控件按名特判 */
export const isAssetKey = (card: CardDef | undefined, key: string) =>
  assetKeyOf(card) === key;

/** 右键「替换素材…」：选素材 → 写回 clip 的 src/file（一步撤销） */
export const pickAndReplace = async (clipId: string) => {
  const s = useStore.getState();
  let hit: { cardId: string; props?: Record<string, unknown> } | null = null;
  for (const tr of s.project.tracks) {
    const c = tr.clips.find((x) => x.id === clipId);
    if (c) hit = c;
  }
  if (!hit) return;
  const card = CARDS[hit.cardId];
  const key = assetKeyOf(card);
  if (!key) {
    window.alert(
      say(
        '这个片段的画面写在组件内部，没有开放素材参数。\n可以先用「素材」tab 里的图片上轨覆盖，或换一个开放了画面参数的片段。',
        'This clip draws its picture inside the component and exposes no asset parameter.',
      ),
    );
    return;
  }
  const kind = card?.kind === 'audio' ? 'audio' : 'visual';
  const file = await openAssetPicker(kind, String(hit.props?.[key] ?? ''));
  if (!file) return;
  useStore.getState().commit();
  useStore.getState().updateClipProps(clipId, { [key]: file });
};

/** 在系统文件管理器中定位素材（public/ 相对路径）；打开失败时把真实路径弹给用户手抄 */
export const revealAsset = async (file: string): Promise<string | undefined> => {
  if (!file) return undefined;
  try {
    const r = await fetch('/api/asset/reveal', { method: 'POST', body: JSON.stringify({ file }) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data?.error ?? String(r.status));
    return data?.path as string | undefined;
  } catch (e) {
    window.alert(
      say(
        `无法打开文件管理器：${e instanceof Error ? e.message : String(e)}\n素材：${file}`,
        `Failed to open file manager: ${e instanceof Error ? e.message : String(e)}\nAsset: ${file}`,
      ),
    );
    return undefined;
  }
};

/** 打开素材根目录（public/ 真实路径），方便直接把外部素材拷进来 */
export const openAssetRoot = async (): Promise<string | undefined> => {
  try {
    const r = await fetch('/api/asset/root', { method: 'POST' });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data?.error ?? String(r.status));
    return data?.path as string | undefined;
  } catch (e) {
    window.alert(
      say(
        `无法打开素材目录：${e instanceof Error ? e.message : String(e)}`,
        `Failed to open asset folder: ${e instanceof Error ? e.message : String(e)}`,
      ),
    );
    return undefined;
  }
};

export const renameClip = (clipId: string) => {
  const s = useStore.getState();
  let cur = '';
  for (const tr of s.project.tracks) {
    const c = tr.clips.find((x) => x.id === clipId);
    if (c) cur = c.label ?? '';
  }
  const next = window.prompt(say('片段名称（留空＝用卡片名）', 'Clip name (empty = card name)'), cur);
  if (next === null) return;
  s.commit();
  s.updateClip(clipId, { label: next.trim() || undefined });
};
