import { existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import {
  mkdir as mkdirAsync,
  readFile as readFileAsync,
  rm as rmAsync,
  stat as statAsync,
  link as linkAsync,
  copyFile as copyFileAsync,
  readdir as readdirAsync,
  writeFile as writeFileAsync,
} from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import type { ExportError } from "./src/export-errors";

// @proj = 外部成片工程源码（本机经 workbench/proj 符号链接接入，不进库；scripts/open.mjs 负责链接）。
// 未链接时自动落到 proj-stub 降级实现：工程可构建可运行，素材 tab 显示接入提示。
// @demos = 仓库 demos/（相对符号链接 demosrc，进库）——158 张镜头卡的 demo 源码直接当动效库。
// preserveSymlinks 让两者按虚拟路径解析，其 'react'/'remotion' 裸导入
// 落到本工程 node_modules（避免双实例）；src/proj.d.ts 让 tsc 不检查外部源码。
const root = fileURLToPath(new URL(".", import.meta.url));
// 工程链接了但没写 src/workbench.ts 清单时也回退到 stub（工作台只 import @proj/workbench 这一个模块）
const proj = existsSync(path.join(root, "proj", "workbench.ts")) ? "proj" : "proj-stub";

/** 用系统文件管理器打开路径 / 选中文件。
 *  注意：spawn 失败会以 'error' 事件抛出，未挂监听会直接崩掉 dev server（此前打开导出目录就这样把服务弄挂了）。 */
const openInFileManager = (target: string, select: boolean): boolean => {
  try {
    const p = target.replace(/\//g, "\\");
    let cmd: string;
    let args: string[];
    if (process.platform === "win32") {
      cmd = path.join(process.env.SystemRoot ?? "C:\\Windows", "explorer.exe");
      args = select ? [`/select,${p}`] : [p];
    } else if (process.platform === "darwin") {
      cmd = "open";
      args = select ? ["-R", target] : [target];
    } else {
      cmd = "xdg-open";
      args = [select ? path.dirname(target) : target];
    }
    const child = spawn(cmd, args, { detached: true, stdio: "ignore" });
    child.on("error", () => {
      /* 找不到文件管理器就静默失败，接口仍返回路径供用户手抄 */
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
};

/** 把 public/ 下的相对素材路径解析成磁盘真实路径（跟随 junction / 符号链接到成片工程素材目录）。
 *  统一拦截 `..` 越界，保证结果落在 public/ 之内。 */
const resolvePublicAsset = (rel: string): { abs: string; exists: boolean } => {
  const safe = path
    .normalize(rel)
    .replace(/^(\.\.[/\\])+/, "")
    .replace(/^[/\\]+/, "");
  const pubDir = path.join(root, "public");
  const abs = path.join(pubDir, safe);
  if (path.relative(pubDir, abs).startsWith("..")) {
    return { abs: pubDir, exists: false };
  }
  if (!existsSync(abs)) return { abs: pubDir, exists: false };
  try {
    return { abs: realpathSync(abs), exists: true };
  } catch {
    return { abs, exists: true };
  }
};

/** 导入素材允许的扩展名 → 类型（与 scripts/gen-index.mjs 的 KIND 同口径） */
const IMPORT_KIND: Record<string, "video" | "image" | "audio"> = {
  ".mp4": "video", ".webm": "video", ".mov": "video",
  ".png": "image", ".jpg": "image", ".jpeg": "image", ".webp": "image", ".gif": "image", ".svg": "image",
  ".wav": "audio", ".mp3": "audio", ".m4a": "audio", ".aac": "audio", ".ogg": "audio", ".flac": "audio",
};

/** 解析成片工程 public/ 的真实磁盘路径（proj junction → <工程>/src）；stub 时退回工作台 public。 */
const projectPublicDir = (): string => {
  try {
    const link = path.join(root, "proj");
    if (lstatSync(link).isSymbolicLink()) {
      const srcDir = realpathSync(link); // <工程>/src
      return path.join(path.dirname(srcDir), "public");
    }
  } catch {
    /* stub 或无权限 */
  }
  return path.join(root, "public");
};

/** 工程主文件（跨浏览器共享的那份存档）落盘位置：
 *  跟成片工程根目录走（proj junction → <工程>/src 的上一级）；stub 时退回工作台根。
 *  路径后端写死，前端不能传目录，避免越界。 */
const projectStateFile = (): string => {
  try {
    const link = path.join(root, "proj");
    if (lstatSync(link).isSymbolicLink()) {
      const srcDir = realpathSync(link); // <工程>/src
      return path.join(path.dirname(srcDir), ".workbench-project.json");
    }
  } catch {
    /* stub 或无权限 */
  }
  return path.join(root, ".workbench-project.json");
};

/** 工程主文件磁盘持久化：GET /api/project 读、PUT /api/project 整份覆盖写。
 *  所有浏览器连同一个本地 dev server 时读写同一份磁盘文件，不再各自 localStorage 一套。
 *  单文件整份覆盖：多浏览器同时开会后写盖先写（当前场景是换浏览器接着改，可接受）。 */
const projectStatePlugin = (): Plugin => ({
  name: "wb-project-state",
  configureServer(server) {
    server.middlewares.use("/api/project", (req, res) => {
      const send = (code: number, body: unknown) => {
        res.statusCode = code;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(body));
      };
      const sub = (req.url ?? "/").split("?")[0];

      // 轻量指纹：只回文件 mtime + size，供前端轮询判断磁盘工程是否被别的浏览器改过（不拉整份 JSON）
      if (req.method === "GET" && sub === "/meta") {
        statAsync(projectStateFile())
          .then((st) => send(200, { exists: true, mtime: Math.round(st.mtimeMs), size: st.size }))
          .catch(() => send(404, { exists: false, mtime: 0, size: 0 }));
        return;
      }

      if (req.method === "GET") {
        readFileAsync(projectStateFile(), "utf8")
          .then((txt) => {
            try {
              const p = JSON.parse(txt);
              if (p && Array.isArray(p.tracks)) send(200, { project: p });
              else send(404, { project: null });
            } catch {
              send(404, { project: null });
            }
          })
          .catch(() => send(404, { project: null }));
        return;
      }

      if (req.method === "PUT") {
        let raw = "";
        req.on("data", (c: Buffer) => (raw += c));
        req.on("end", () => {
          try {
            const body = JSON.parse(raw);
            const project = body?.project;
            if (!project || !Array.isArray(project.tracks)) {
              send(400, { ok: false, error: "invalid project" });
              return;
            }
            const file = projectStateFile();
            mkdirSync(path.dirname(file), { recursive: true });
            // 先写临时文件再原子改名，避免半截写损坏主文件
            const tmp = `${file}.tmp`;
            writeFileSync(tmp, JSON.stringify(project));
            rmSync(file, { force: true });
            renameSync(tmp, file);
            const st = statSync(file);
            send(200, { ok: true, file, mtime: Math.round(st.mtimeMs), size: st.size });
          } catch (e) {
            send(500, { ok: false, error: e instanceof Error ? e.message : String(e) });
          }
        });
        req.on("error", () => { /* 客户端中断：静默 */ });
        return;
      }

      send(404, { ok: false });
    });
  },
});

/** 清洗上传文件名：去掉路径分隔符与控制字符，防止越界写入 */
const safeImportName = (raw: string): string => {
  const n = path
    .basename(raw || "")
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  return n || "imported";
};

/** 同目录重名时追加 -1 / -2 … */
const uniqueImportPath = (dir: string, name: string): string => {
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  let i = 1;
  let candidate = name;
  while (existsSync(path.join(dir, candidate))) {
    candidate = `${stem}-${i}${ext}`;
    i += 1;
  }
  return path.join(dir, candidate);
};

/** 确保导入目录就位：工程 public/imported 真实目录，并在工作台 public 下建 junction 桥接，
 *  让 Vite dev server 静态服务也能直接访问新导入的文件。返回工程侧导入目录绝对路径。 */
const ensureImportDir = (): string => {
  const projImport = path.join(projectPublicDir(), "imported");
  mkdirSync(projImport, { recursive: true });
  const wbImport = path.join(root, "public", "imported");
  if (!existsSync(wbImport)) {
    try {
      symlinkSync(projImport, wbImport, "junction");
    } catch {
      /* 已被占用或无权限：退回直接写工作台 public */
      return path.join(root, "public", "imported");
    }
  }
  return projImport;
};

/** 导出成片：dev server 内起 Remotion CLI 渲染，
 *  前端 POST /api/export 提交工程 JSON，轮询 GET /api/export/:id 取进度。 */
type ExportJob = {
  status: "running" | "done" | "error";
  progress: number; // 0..1
  output: string; // 相对 workbench 的输出路径
  lastLine: string;
  logTail: string[];
  error?: ExportError;
  phase?: "syncing" | "rendering";
  child?: { kill: () => void };
};

/** 素材镜像放哪：优先放到工程所在的卷（和媒体同一个盘），这样能走硬链接——零拷贝、秒级同步；
 *  工程没链接（stub）时退回工作台目录。 */
const exportMirrorDir = () => {
  try {
    const link = path.join(root, "proj");
    if (lstatSync(link).isSymbolicLink()) {
      const srcDir = realpathSync(link); // <工程>/src
      return path.join(path.dirname(srcDir), ".render-public");
    }
  } catch {
    /* stub 或没有权限 */
  }
  return path.join(root, ".render-public");
};

const renderExportPlugin = (): Plugin => {
  const jobs = new Map<string, ExportJob>();
  const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");

  // 素材镜像的同步串行化：两个任务同时往 .render-public 里写会互相踩（ENOTEMPTY）
  let syncChain: Promise<void> = Promise.resolve();
  const mirrorManifest = (mirror: string) => path.join(root, `.render-public${path.sep}..`, ".render-public.json");

  /** 把 public/（全是指向成片工程/素材库的符号链接）解引用成真实文件镜像。
   *  - 符号链接一律跟随到真实目标（Remotion 静态服务器拒绝 symlink）
   *  - 全局复用同一份镜像，靠清单做增量：只拷新增/变动的文件，删掉多余文件
   *  - 首个文件用硬链接（同卷、秒级），跨卷退回复制 */
  const syncMirror = (mirror: string, job: ExportJob): Promise<void> => {
    const run = async () => {
      const manifestFile = path.join(root, ".render-public.manifest.json");
      type Entry = { rel: string; src: string; size: number; mtime: number };
      const entries: Entry[] = [];
      const walk = async (dir: string, rel: string) => {
        for (const e of await readdirAsync(dir, { withFileTypes: true })) {
          if (e.name === "cardpreviews") continue; // 仅 UI 预览用，渲染不需要
          const abs = path.join(dir, e.name);
          const r = rel ? `${rel}/${e.name}` : e.name;
          const st = await statAsync(abs); // 跟随符号链接
          if (st.isDirectory()) await walk(abs, r);
          else entries.push({ rel: r, src: abs, size: st.size, mtime: Math.round(st.mtimeMs) });
        }
      };
      await walk(path.join(root, "public"), "");
      let prev: Record<string, { size: number; mtime: number }> = {};
      try {
        prev = JSON.parse(await readFileAsync(manifestFile, "utf8"));
      } catch {
        /* 首次同步没有清单 */
      }
      await mkdirAsync(mirror, { recursive: true });
      const keep = new Set(entries.map((e) => e.rel));
      // 清掉镜像里已经没有对应源文件的旧文件
      const prune = async (dir: string, rel: string) => {
        for (const e of await readdirAsync(dir, { withFileTypes: true })) {
          const r = rel ? `${rel}/${e.name}` : e.name;
          const abs = path.join(dir, e.name);
          if (e.isDirectory()) await prune(abs, r);
          else if (!keep.has(r)) await rmAsync(abs, { force: true });
        }
      };
      await prune(mirror, "");
      let done = 0;
      for (const e of entries) {
        const dest = path.join(mirror, e.rel);
        const old = prev[e.rel];
        let same = !!(old && old.size === e.size && old.mtime === e.mtime && existsSync(dest));
        if (!same && !old && existsSync(dest)) {
          // 没有清单（首次/清单丢失）：同尺寸就认为镜像里那份是对的，省一次几 GB 的拷贝
          try {
            same = (await statAsync(dest)).size === e.size;
          } catch {
            same = false;
          }
        }
        if (!same) {
          await mkdirAsync(path.dirname(dest), { recursive: true });
          await rmAsync(dest, { force: true });
          try {
            await linkAsync(e.src, dest); // 硬链接：同卷零拷贝
          } catch {
            await copyFileAsync(e.src, dest); // 跨卷 / 不支持硬链接
          }
        }
        done += 1;
        if (done % 20 === 0 || done === entries.length) {
          job.lastLine = `正在同步素材 ${done}/${entries.length}…`;
        }
      }
      await writeFileAsync(
        manifestFile,
        JSON.stringify(
          Object.fromEntries(entries.map((e) => [e.rel, { size: e.size, mtime: e.mtime }])),
        ),
      );
    };
    const p = syncChain.then(run, run);
    syncChain = p.catch(() => {});
    return p;
  };

  return {
    name: "wb-render-export",
    configureServer(server) {
      // 每个任务结束（成功/失败/同步失败）都即时删除 props 文件；启动时清掉历史残留
      const exportsDir = path.join(root, "exports");
      if (existsSync(exportsDir)) {
        for (const f of readdirSync(exportsDir)) {
          if (/^\.props-[a-z0-9]+\.json$/.test(f)) rmSync(path.join(exportsDir, f), { force: true });
        }
      }
      // 只清旧版按任务建的 .render-public-<id>；共用的 .render-public 是复用镜像，留着
      for (const d of readdirSync(root)) {
        if (/^\.render-public-[a-z0-9]+$/.test(d)) rmSync(path.join(root, d), { recursive: true, force: true });
      }
      server.middlewares.use("/api/export", (req, res) => {
        const send = (code: number, body: unknown) => {
          res.statusCode = code;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(body));
        };
        const sub = (req.url ?? "/").split("?")[0];

        /** 打开导出目录（任务没跑完也能用：用户常要先看看有没有旧文件） */
        const openExportsDir = () => {
          const dir = path.join(root, "exports");
          mkdirSync(dir, { recursive: true });
          openInFileManager(dir, false);
          return dir;
        };

        // POST /api/export/folder —— 打开导出目录
        if (req.method === "POST" && sub === "/folder") {
          send(200, { ok: true, dir: openExportsDir() });
          return;
        }

        // POST /api/export —— 提交渲染
        if (req.method === "POST" && (sub === "/" || sub === "")) {
          if ([...jobs.values()].some((j) => j.status === "running")) {
            const running = [...jobs.entries()].find(([, j]) => j.status === "running");
            send(409, {
              error: { code: "alreadyRunning", details: running?.[1].output } satisfies ExportError,
              id: running?.[0],
            });
            return;
          }
          let raw = "";
          req.on("data", (c) => (raw += c));
          req.on("end", () => {
            let project: { name?: string; tracks?: unknown };
            try {
              project = JSON.parse(raw).project;
              // 工程必须有 tracks（Main 合成的 calculateMetadata 要遍历它），否则 Remotion 侧只会报一句
              // 看不懂的 puppeteer 错误——这里提前挡掉，给出明确原因
              if (!project || !Array.isArray(project.tracks) || project.tracks.length === 0) {
                throw new Error("no tracks");
              }
            } catch {
              send(400, { error: { code: "invalidProject" } satisfies ExportError });
              return;
            }
            const id = Date.now().toString(36);
            const outDir = path.join(root, "exports");
            mkdirSync(outDir, { recursive: true });
            const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
            const safeName =
              (project.name ?? "工程").replace(/[^\w一-龥·-]+/g, "_").slice(0, 40) || "工程";
            const output = `exports/${safeName}-${stamp}.mp4`;
            const propsFile = path.join(outDir, `.props-${id}.json`);
            writeFileSync(propsFile, JSON.stringify({ project, renderExact: true }));
            const dropProps = () => rmSync(propsFile, { force: true });

            const job: ExportJob = {
              status: "running",
              progress: 0,
              output,
              lastLine: "正在同步素材（展开 public/ 符号链接）…",
              logTail: [],
              phase: "syncing",
            };
            jobs.set(id, job);
            // 先回执：素材同步（展开 public/ 里成百上千个符号链接）可能耗时数十秒到数分钟，
            // 若等同步完再响应，浏览器端就是"点了没反应"。进度/阶段由 GET /api/export/:id 反映。
            send(200, { id, status: "running", output });

            const onChunk = (buf: Buffer) => {
              const lines = stripAnsi(buf.toString()).split(/[\r\n]+/).filter((l) => l.trim());
              for (const line of lines) {
                job.lastLine = line.trim();
                job.logTail = [...job.logTail, line.trim()].slice(-40);
                // Remotion CLI 进度形如 "Rendered 123/5544"，取最后一处 a/b
                const m = [...line.matchAll(/(\d+)\/(\d+)/g)].pop();
                if (m && Number(m[2]) > 0) job.progress = Number(m[1]) / Number(m[2]);
              }
            };

            // Remotion 静态服务器默认拒绝服务符号链接（lstat 到 symlink 一律 404），
            // 而 public/ 下全是指向成片工程 / 仓库素材库的符号链接——渲染前先解引用成
            // 真实文件目录，再用 --public-dir 指过去。cardpreviews 仅 UI 用，排除。
            // 镜像目录全局复用 + 增量同步（见 syncMirror），所以不再按任务建/删。
            const renderPublic = exportMirrorDir();
            const startRender = () => {
              // Windows 上 .bin/remotion 是 shell 脚本，直接 spawn 会 ENOENT；
              // 统一走 node + CLI 的 JS 入口，跨平台可靠。
              const cliEntry = path.join(root, "node_modules", "@remotion", "cli", "remotion-cli.js");
              const child = spawn(
                process.execPath,
                [
                  cliEntry,
                  "render",
                  "src/remotion/index.ts",
                  "Main",
                  output,
                  `--props=${propsFile}`,
                  `--public-dir=${renderPublic}`,
                ],
                { cwd: root },
              );
              job.phase = "rendering";
              job.lastLine = "正在打包并开始渲染…";
              child.on("error", (e: Error) => {
                dropProps();
                job.status = "error";
                job.lastLine = e.message;
                job.error = { code: "spawnFailed", details: e.message };
              });
              child.stdout.on("data", onChunk);
              child.stderr.on("data", onChunk);
              job.child = { kill: () => child.kill() };
              child.on("close", (code) => {
                dropProps(); // Remotion CLI 启动时已读完 props，成功失败都不再需要
                if (job.status === "error") return; // 已被用户取消 / spawn 失败
                if (job.error?.code === "spawnFailed") return;
                job.status = code === 0 ? "done" : "error";
                if (code === 0) job.progress = 1;
                else {
                  // 把最有信息量的错误行顶到 UI（否则 lastLine 常是堆栈尾行）
                  const err = job.logTail.find((l) => l.includes("Error"));
                  if (err) job.lastLine = err;
                  job.error = { code: "renderFailed", details: job.lastLine || undefined };
                }
              });
            };

            // 后台增量同步素材镜像，不阻塞 dev server 事件循环。
            // 媒体系几个 GB 且大部分时间没变，所以镜像复用 + 只补差异文件：
            // 第一次导出慢一点，之后基本秒过（这也是"点了没反应"的主因之一）。
            syncMirror(renderPublic, job)
              .then(() => {
                if (job.status !== "running") return; // 同步期间被取消
                startRender();
              })
              .catch((e: unknown) => {
                if (job.status !== "running") return; // 取消导致的失败不算错误
                dropProps();
                job.status = "error";
                const msg = e instanceof Error ? e.message : String(e);
                job.lastLine = msg;
                job.error = { code: "syncFailed", details: msg };
              });
          });
          return;
        }

        // GET /api/export/:id —— 查进度
        const m = sub.match(/^\/([a-z0-9]+)(\/reveal|\/cancel)?$/);
        const job = m ? jobs.get(m[1]) : undefined;
        if (!job) {
          send(404, { error: { code: "notFound" } satisfies ExportError });
          return;
        }
        // POST /api/export/:id/reveal —— 在文件管理器里定位成片（macOS Finder / Windows 资源管理器 / Linux）
        // 任务还在跑 / 失败也照样能打开：文件不存在就退化成打开导出目录，不让用户卡在"找不到路径"
        if (req.method === "POST" && m![2] === "/reveal") {
          const file = path.join(root, job.output);
          const exists = existsSync(file);
          openInFileManager(exists ? file : path.dirname(file), exists);
          send(200, { ok: true, exists, path: file });
          return;
        }
        // POST /api/export/:id/cancel —— 杀掉渲染进程（卡在 0% 时唯一的出口）
        if (req.method === "POST" && m![2] === "/cancel") {
          if (job.status === "running") {
            try {
              job.child?.kill();
            } catch {
              /* 进程可能已经退出 */
            }
            job.status = "error";
            job.error = { code: "cancelled" };
            job.lastLine = "已取消（cancelled by user）";
          }
          send(200, job);
          return;
        }
        send(200, job);
      });

      // 素材资源管理器定位：POST /api/asset/reveal  body { file: public/ 相对路径 }
      // 把素材在成片工程素材目录里的真实路径用系统文件管理器打开并选中，方便用户找路径、拷贝外部素材进来
      server.middlewares.use("/api/asset", (req, res) => {
        const send = (code: number, body: unknown) => {
          res.statusCode = code;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(body));
        };
        const sub = (req.url ?? "/").split("?")[0];

        // POST /api/asset/root —— 打开素材根目录（public/ 真实路径），方便直接往里拷素材
        if (req.method === "POST" && sub === "/root") {
          const pubDir = path.join(root, "public");
          openInFileManager(pubDir, false);
          send(200, { ok: true, path: pubDir });
          return;
        }

        // POST /api/asset/import —— 把本机其他目录选的文件导入工程 public/imported，
        // body 为原始二进制，文件名经 x-filename 头传递（encodeURIComponent）。返回 public 相对路径。
        if (req.method === "POST" && sub === "/import") {
          const chunks: Buffer[] = [];
          let size = 0;
          const LIMIT = 500 * 1024 * 1024;
          let aborted = false;
          req.on("data", (c: Buffer) => {
            if (aborted) return;
            size += c.length;
            if (size > LIMIT) {
              aborted = true;
              send(413, { ok: false, error: "file too large" });
              req.destroy();
              return;
            }
            chunks.push(c);
          });
          req.on("end", () => {
            if (aborted) return;
            try {
              const rawName = decodeURIComponent(String(req.headers["x-filename"] ?? ""));
              const fname = safeImportName(rawName);
              const ext = path.extname(fname).toLowerCase();
              const kind = IMPORT_KIND[ext];
              if (!kind) {
                send(400, { ok: false, error: "unsupported type", ext });
                return;
              }
              const dir = ensureImportDir();
              const dest = uniqueImportPath(dir, fname);
              writeFileSync(dest, Buffer.concat(chunks));
              const rel = `imported/${path.basename(dest)}`;
              send(200, { ok: true, file: rel, kind, name: path.basename(dest) });
            } catch (e) {
              send(500, { ok: false, error: e instanceof Error ? e.message : String(e) });
            }
          });
          req.on("error", () => {
            /* 客户端中断：静默 */
          });
          return;
        }

        if (req.method !== "POST" || sub !== "/reveal") {
          send(404, { ok: false, error: "notFound" });
          return;
        }
        let raw = "";
        req.on("data", (c) => (raw += c));
        req.on("end", () => {
          let file = "";
          try {
            file = JSON.parse(raw).file ?? "";
          } catch {
            /* 空 body 落到 public 目录 */
          }
          const { abs, exists } = resolvePublicAsset(String(file));
          openInFileManager(abs, exists);
          send(200, { ok: true, exists, path: abs });
        });
      });
    },
  };
};

export default defineConfig({
  plugins: [react(), projectStatePlugin(), renderExportPlugin()],
  // 5198：与 video-talkcraft 的工作台（5199）错开，两边可同时开
  // 显式绑 127.0.0.1：只写端口时 vite 有时只监听 ::1，部分客户端（内嵌浏览器）走 IPv4 会 ERR_CONNECTION_REFUSED
  server: { host: true, port: 5198, strictPort: true },
  resolve: {
    preserveSymlinks: true,
    alias: { "@proj": path.join(root, proj), "@demos": path.join(root, "demosrc") },
  },
  // 外部工程 / demo 源码经符号链接进来，依赖预构建要认得它们的裸导入
  optimizeDeps: { include: ["react", "react-dom", "remotion", "@remotion/motion-blur"] },
});
