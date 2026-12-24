#!/usr/bin/env python3
"""Windows 冒烟测试：验证本机剪映专业版能否打开程序化生成的明文草稿。

与 smoke_test.py（Mac 版）等价，只把安装链路换成 windows_draft.py：
生成一个最小三轨草稿（ffmpeg 现场合成的 6s 测试视频 + 模板固定音效 + 一条文字），
打包媒体后装进剪映草稿库，用来确认打开时没有 "内容已损坏" / "媒体丢失"。

用法（PowerShell）：
    python smoke_test_windows.py            # 生成 + 安装
    python smoke_test_windows.py --restore  # 移除测试草稿
"""

import os
import subprocess
import sys
import tempfile

import pyJianYingDraft as draft
from pyJianYingDraft import trange

import windows_draft

DRAFT_NAME = "vs-smoke-test"
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
STAGING = os.path.join(tempfile.gettempdir(), "vs-staging")
AUDIO = os.path.join(REPO, "template", "public", "audio", "whoosh-fast.mp3")
TEST_CLIP = os.path.join(STAGING, "smoke-clip.mp4")


def make_clip() -> None:
    os.makedirs(STAGING, exist_ok=True)
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi",
         "-i", "testsrc2=duration=6:size=1920x1080:rate=30",
         "-pix_fmt", "yuv420p", TEST_CLIP], check=True)


def build() -> str:
    folder = draft.DraftFolder(STAGING)
    script = folder.create_draft(DRAFT_NAME, 1920, 1080, fps=30,
                                 allow_replace=True)
    script.append_track(draft.TrackSpec(draft.TrackType.video, name="视频"))
    script.append_track(draft.TrackSpec(draft.TrackType.audio, name="音频"))
    script.append_track(draft.TrackSpec(draft.TrackType.text, name="字幕"))

    script.add_segment(draft.VideoSegment(TEST_CLIP, trange("0s", "6s")), "视频")
    mat = draft.AudioMaterial(AUDIO)
    script.add_segment(draft.AudioSegment(
        mat, draft.Timerange(1_000_000, min(mat.duration, 1_500_000)),
        volume=0.6), "音频")
    script.add_segment(draft.TextSegment(
        "SMOKE TEST 烟雾测试", trange("0s", "4s"),
        style=draft.TextStyle(size=6.0, color=(0.9, 0.6, 0.2), align=1)), "字幕")
    script.save()
    return os.path.join(STAGING, DRAFT_NAME)


def main() -> None:
    if "--restore" in sys.argv:
        windows_draft.uninstall(DRAFT_NAME)
        print(f"[ok] 已移除测试草稿 {DRAFT_NAME}")
        return
    if not os.path.exists(AUDIO):
        print(f"[abort] 缺少音效资产：{AUDIO}")
        sys.exit(1)
    make_clip()
    draft_dir = build()
    target = windows_draft.install(draft_dir, DRAFT_NAME)
    print(f"[ok] 草稿已安装：{target}")
    print("打开剪映专业版，检查草稿列表里的 vs-smoke-test：")
    print("  1. 能否正常打开（不报 内容已损坏 / 媒体丢失）")
    print("  2. 视频 / 音频 / 文字三条轨道是否都在")
    print("  3. 文字能否直接改内容、字号、颜色")


if __name__ == "__main__":
    main()
