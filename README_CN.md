<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/brand/logo-mark-reverse.svg">
  <source media="(prefers-color-scheme: light)" srcset="./assets/brand/logo-mark.svg">
  <img alt="video-shotcraft logo" src="./assets/brand/logo-mark.svg" width="96" height="96">
</picture>

# video-shotcraft

[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![Claude Code](https://img.shields.io/badge/Claude%20Code-skill-d97757)](SKILL.md)
[![Codex](https://img.shields.io/badge/Codex-skill-10a37f)](SKILL.md)

</div>

## 本仓库升级了什么 · What this fork adds

> 本 fork 在 video-shotcraft 的**动效工作台**（浏览器内后期控制台）上做了一轮交互与素材编辑增强；下列改动都在控制台内直接完成。
> This fork enhances the **Motion Workbench** (browser-based post-production console) on top of video-shotcraft. All changes below are done directly in the console.

| 模块 · Module | 中文说明 | English |
|---|---|---|
| 界面与菜单 · UI & menus | 默认中文深色界面；属性面板里的原生系统下拉全部替换为自定义深色菜单，修复深色背景下文字被底色吞掉、看不清的问题。 | Chinese dark-themed UI by default; every native system dropdown in the inspector was replaced with a custom dark menu, fixing text swallowed by the background in dark mode. |
| 片段素材与文案 · Clip assets & copy | 属性面板可直接修改画面图片/素材路径、取景与运镜、标题、副标题；素材路径通过弹窗选择，并自动回填当前使用的素材。 | The inspector edits the picture/asset path, camera framing & move, title and subtitle; the asset path is picked through a dialog pre-filled with the current asset. |
| 多样转场 · Transitions | 提供软揭示、左右擦除、上下滑动、推拉/漩涡模糊、遮罩揭示、对角擦除等多种样式；可拖到切点或点选应用，调节缓动与时长，并支持复制/粘贴转场参数。 | Soft reveal, side wipes, slides, zoom/swirl blur, mask reveal, diagonal wipe and more; drag onto a cut or click to apply; tune easing and duration, and copy/paste transition params. |
| 右键与替换素材 · Context menu & asset swap | 右键片段时保持选中状态；合成片段的「替换素材」直接写入开放的图片覆写字段（`srcOverride` / `src` / `file`），一步即可撤销。 | Right-clicking keeps the clip selected; "Replace asset" on composite clips writes the open picture override field directly, in one reversible step. |
| 素材定位 · Asset locating | 右键素材可在系统资源管理器中定位到真实文件路径；素材面板可一键打开素材根目录，方便把项目外部素材拷进来。 | Right-click an asset to reveal its real path in the file manager; the library panel opens the asset root folder so external assets can be copied in. |
| 片段重命名 · Rename | 右键片段即可改名，留空则恢复为卡片默认名称。 | Rename a clip from the context menu; leaving it empty restores the card name. |

## 控制台能做什么 · Console overview

控制台是浏览器内的剪映式后期台，成片按镜头 / 转场 / 字幕 / 音效拆成多轨，选中片段即可在右侧属性面板逐项调整：

- **多轨时间线**：拖动、两端裁剪、跨轨移动、吸附、分割、复制，轨道可排序，支持缩放与适配
- **属性面板**：schema 驱动，文案、颜色、字号、位置、起点、时长、变速（0.25×–4×）、不透明度、缩放、位移逐项可调
- **素材库**：成片素材、镜头卡 demo、音效、背景四个分区，点击中屏预览，拖到时间轨即上轨
- **预览与导出**：Remotion 实时预览，改完一键导出 MP4；localStorage 自动保存，支持撤销 / 重做

各区域图文指南见 [workbench/GUIDE.md](workbench/GUIDE.md)。

## 安装 · Install

### 1. 安装 Skill

先把本仓库克隆到本地：

```bash
git clone https://github.com/gikmall-star/video-shotcraft.git
cd video-shotcraft
```

把仓库软链到 agent 的技能目录（macOS / Linux）：

```bash
ln -s "$(pwd)" ~/.claude/skills/video-shotcraft   # Claude Code
ln -s "$(pwd)" ~/.codex/skills/video-shotcraft    # Codex
```

Windows（PowerShell，符号链接需开发者模式或管理员权限；也可直接把仓库目录复制到对应 skills 目录）：

```powershell
New-Item -ItemType SymbolicLink -Path "$env:USERPROFILE\.claude\skills\video-shotcraft" -Target "$PWD"
```

### 2. 启动控制台

先安装工作台依赖：

```bash
cd workbench
npm install
```

单独打开（不接成片工程）：

```bash
npm run dev
# 打开 http://localhost:5198
```

接入已有的成片工程（自动链接素材、生成索引、起服务并在浏览器打开）：

```bash
# 在仓库根目录执行
node workbench/scripts/open.mjs <成片工程目录>
```

## 环境要求 · Requirements

| 需要 | 用途 | 是否必需 |
|---|---|---|
| Node.js 和 npm | 控制台与 Remotion 渲染 | 必需 |
| ffmpeg / ffprobe | 抽帧检查与最终验收 | 渲染成片时需要 |
| [uv](https://docs.astral.sh/uv/) | 分析 BGM 节拍 | 可选 |
| puppeteer | 抓取页面素材 | 按需安装 |

## 许可 · License

- 代码与文档：[Apache-2.0](LICENSE)。
- [Remotion](https://www.remotion.dev/) 有自己的[许可协议](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md)：个人与小团队免费，公司可能需要付费许可。
- 仓库内 Freesound 音效与 BGM 的逐文件许可，以各自来源清单为准。
