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

<img src="./assets/readme/cover.webp" width="100%" alt="Gallery 镜头预览">

</div>

## 本仓库升级内容 · What's upgraded in this fork

> 本仓库在 video-shotcraft 基础上，对成片交付后的**动效工作台（Motion Workbench）**做了一轮交互与素材编辑增强；下列能力都可在浏览器工作台内直接完成。
> This fork enhances the post-delivery **Motion Workbench** on top of video-shotcraft, focused on interaction and asset editing. Every capability below works directly in the browser workbench.

| 模块 · Module | 中文说明 | English |
|---|---|---|
| 界面与菜单 · UI & menus | 默认中文深色界面；属性面板里的原生系统下拉全部替换为自定义深色菜单，修复深色背景下文字被底色吞掉、看不清的问题。 | Chinese dark-themed UI by default; every native system dropdown in the inspector was replaced with a custom dark menu, fixing text swallowed by the background in dark mode. |
| 片段素材与文案 · Clip assets & copy | 属性面板可直接修改画面图片/素材路径、取景与运镜、标题、副标题；素材路径通过弹窗选择，并自动回填当前使用的素材。 | The inspector edits the picture/asset path, camera framing & move, title and subtitle; the asset path is picked through a dialog pre-filled with the current asset. |
| 多样转场 · Transitions | 提供软揭示、左右擦除、上下滑动、推拉/漩涡模糊、遮罩揭示、对角擦除等多种样式；可拖到切点或点选应用，调节缓动与时长，并支持复制/粘贴转场参数。 | Soft reveal, side wipes, slides, zoom/swirl blur, mask reveal, diagonal wipe and more; drag onto a cut or click to apply; tune easing and duration, and copy/paste transition params. |
| 右键与替换素材 · Context menu & asset swap | 右键片段时保持选中状态；合成片段的「替换素材」直接写入开放的图片覆写字段（`srcOverride` / `src` / `file`），一步即可撤销。 | Right-clicking keeps the clip selected; "Replace asset" on composite clips writes the open picture override field directly, in one reversible step. |
| 素材定位 · Asset locating | 右键素材可在系统资源管理器中定位到真实文件路径；素材面板可一键打开素材根目录，方便把项目外部素材拷进来。 | Right-click an asset to reveal its real path in the file manager; the library panel opens the asset root folder so external assets can be copied in. |
| 片段重命名 · Rename | 右键片段即可改名，留空则恢复为卡片默认名称。 | Rename a clip from the context menu; leaving it empty restores the card name. |

## 这是什么工具 · What it does

对 Claude Code 或 Codex 等 agent 说一句「给我的产品做一支宣传片」。agent 会抓取你的真实页面，从调校好的动效配方库里挑镜头，
排分镜，用 [Remotion](https://www.remotion.dev/) 做动画，按音乐卡点剪辑，配上音效，逐帧检查，最后交给你一支
可以在工作台里继续修改的 MP4。

它不是视频生成模型。每一帧都由代码基于你自己的截图和文案绘制，画面清晰、品牌准确，也能逐项修改。

**流程**

![8 秒循环流程动图：你的产品 → 抓取真实页面 → 镜头配方卡排分镜 → Remotion 动画 → 踩点剪辑与声音设计 → 渲染与逐帧验收 → MP4、动效工作台与剪映工程](assets/readme/workflow.gif)

## 安装 · Install

本仓库包含两部分：给 agent 使用的 **Skill**，以及浏览器内的**工作台控制台（Motion Workbench）**。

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

### 2. 启动工作台控制台

工作台是浏览器内的剪映式后期台。先安装工作台依赖：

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

## 使用 · Usage

装好后直接描述你想要的片子，不需要命令。

| 你说 | 会发生什么 |
|---|---|
| `用 video-shotcraft 给我的产品做一支宣传片。` | agent 先介绍 Ink Press 模板并问你是否采用，然后抓取页面、做片 |
| `用 Ink Press 模板给这个仓库做一支发布片。` | 最快的路径：把你的截图、文案和标志放进已验收的模板 |
| `用 deck-deal-flyin 和 row-embed 两张镜头卡展示这个功能。` | 你按名字点镜头（卡名可从素材库复制） |
| `参考 spotlight-hero-card，为这个页面设计一个产品特写镜头。` | 单个镜头，按你的产品改编 |

## 镜头库 · Shot library

124 张配方卡，分 10 类，共 150 个镜头。每张卡在 `references/shots/<类别>/<卡名>.md`，
对应的 Remotion 实现在 `demos/<类别>/<卡名>/`（怎么接进你的工程见 [demos/README.md](demos/README.md)）。

| 类别 · Category | 镜头数 | 示例 · Example |
|---|---|---|
| 开场与品牌 Opening & Brand | 11 | text-as-mask：产品从标题字里透出来 |
| 运镜与空间 Camera | 13 | exploded-view：页面倾斜、构件拆开 |
| 转场 Transitions | 19 | card-flock-tumble：卡片群翻滚成标题 |
| 文字与字卡 Typography | 25 | flying-words：文字隧道收成品牌短句 |
| 界面登场 UI Entrance | 22 | card-stack：一叠卡片扇形发牌落位 |
| 交互演示 Interaction | 13 | palette-theme-ripple：新主题像波纹扫过界面 |
| 数据与指标 Data | 9 | axis-rescale-shock：数据冲破坐标轴 |
| 光效与强调 Light & Emphasis | 23 | spotlight-sweep：舞台追光找到标题 |
| 节奏与蒙太奇 Rhythm | 8 | paparazzi-flash：三次闪光、三种裁切、落在一个数字上 |
| 收尾 Outro | 7 | input-morph-assemble：聊天输入框拼成标志 |

## 动效工作台 · Motion Workbench

成片交付后，skill 会在浏览器里打开一个剪映式编辑器（`node workbench/scripts/open.mjs <工程>`）。成片按原始镜头
拆成镜头 / 转场 / 字幕 / 音效多轨；选中任意镜头可以改文案、字号和颜色，镜头可挪、可裁、可变速，镜头库里的
150 个镜头都能直接拖上轨，改完用 Remotion 导出。预览与渲染逐帧一致。

![动效工作台](workbench/docs/overview.png)

[工作台图文指南：各区域与功能](workbench/GUIDE.md) · [成片接入契约](references/workbench.md)

## 你会拿到什么 · Outputs

| 产出 | 说明 |
|---|---|
| 成片 | `MP4`，1920×1080、30fps、h264，含音乐和音效 |
| Remotion 工程 | 整支片的源码：每个镜头都是一个 React 组件，你或 agent 都能改 |
| 动效工作台 | 交付后自动打开：多轨时间线、属性面板、变速、换镜头、导出（[详情](#动效工作台--motion-workbench)） |
| 剪映工程 | 可选：可编辑的剪映草稿，镜头分段、字幕和音轨都能改 |

另外还附带：可复用的 Remotion 组件（2.5D 页面相机、字幕、闪切、数字滚动）、Freesound 音效搜索下载工具和 5 首 BGM、
页面素材采集脚本，以及整套制作方法（素材采集、风格定调、分镜、声音设计、节奏卡点、最终验收），
见 [references/](references/pipeline.md)。

## 环境要求 · Requirements

| 需要 | 用途 |
|---|---|
| Node.js 和 npm | Remotion 渲染、成片模板和动效工作台 |
| ffmpeg / ffprobe | 抽帧检查与最终验收 |
| [uv](https://docs.astral.sh/uv/) | 只在分析 BGM 节拍时用（跑一次性的 Python 脚本） |
| puppeteer | 只在抓取页面时用，采集脚本会按需安装 |

Remotion 首次渲染时会自动下载自己的无头 Chrome。

<details>
<summary><b>Linux 服务器 / CI 注意事项</b></summary>

在无显示器的 Linux 服务器上渲染（实测环境：2 核、Node 22）会遇到三个坑，各加一个参数就能解决：

1. **并发上限**：低核机器上 `remotion still/render` 会报 "Maximum for --concurrency is 2"。加 `--concurrency=1`。
2. **旧版 headless 被移除**：新版 Chrome/Chromium 删了旧 headless 模式，让 Remotion 指向系统 chromium 会启动失败。
   改用 chrome-headless-shell 二进制，不要用完整版 Chrome。
3. **CDN 访问不了**：remotion.media 访问不了时（国内常见），headless-shell 自动下载会失败。
   用 `--browser-executable=<本地 chrome-headless-shell 路径>` 指定本地二进制。

加上这三个参数后，内置模板即可正常渲染。

</details>

<details>
<summary><b>项目结构</b></summary>

```text
video-shotcraft/
├── SKILL.md                 # Agent 使用入口与核心制作规则
├── references/
│   ├── pipeline.md          # 完整制作流水线
│   ├── shots/               # 124 张镜头配方卡，按功能分 10 类
│   ├── sequences/           # 可复用的全片结构与桥段模板
│   ├── aesthetic-rules.md   # 视觉验收准则
│   ├── music-beat-sync.md   # BGM 节奏分析与卡点方法
│   ├── sound-design.md      # 声音设计方法与判例
│   ├── sfx-sourcing.md      # Freesound 搜索、下载、分析与署名
│   ├── jianying-export.md   # 剪映工程导出方法
│   └── workbench.md         # 动效工作台：成片接入契约 + 可编辑性规则
├── demos/                   # 镜头卡的 Remotion 参考实现（同类别目录）
├── template/                # 可直接运行的完整成片模板
├── jianying-export/         # 剪映草稿安装模块
├── workbench/               # 交付后的动效工作台（Vite + Remotion Player）
└── assets/
    ├── lib/                 # 可复制使用的 Remotion 组件
    ├── scripts/             # 页面采集 + Freesound CLI 与离线测试
    └── audio/
        └── bgm/             # 5 首 BGM 备选；SFX 按项目下载
```

完整工作流和实现要求见 [SKILL.md](SKILL.md)、[制作流水线](references/pipeline.md) 与
[视觉验收准则](references/aesthetic-rules.md)。

</details>

## 音频与素材 · Audio and assets

音效直接从 [Freesound](https://freesound.org) 按需下载到当前视频工程，共享本地音效库已移除。
[选材指南](references/sfx-sourcing.md) 包含搜索、CC0 / CC BY 筛选、MP3 预览下载、测量与来源/署名清单。
CLI 使用 Python 标准库，下载与分析另需 FFmpeg，无需 API key。
模板保留历史固定音频供原样预览与回归验证；为新产品制作时从 Freesound 选音。5 首 BGM 备选保留在 `assets/audio/bgm/`。

模板内的产品截图为演示素材。对外发布成片前，请替换为你自己产品的截图，并确认其中的数据、客户信息和个人信息
是否需要脱敏。

## 许可 · License

- 代码与文档：[Apache-2.0](LICENSE)。
- Freesound 音效：逐文件许可记在项目来源清单中，CC BY 署名需随发布保留。
- BGM：见 [ATTRIBUTION.md](assets/audio/ATTRIBUTION.md)；模板历史音频见 [模板来源记录](template/public/audio/ATTRIBUTION.md)。
- [Remotion](https://www.remotion.dev/) 有自己的[许可协议](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md)：
  个人与小团队免费，公司可能需要付费许可。
