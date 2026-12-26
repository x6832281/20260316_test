# -*- coding: utf-8 -*-
"""每日热门内容采集编排：小红书双模式评论 + B站弹幕/高赞评论 + GitHub Trending，输出到 daily/YYYY-MM-DD/。

小红书跑两轮：
  1. 经典高赞：热度排序搜爆款笔记，抓高赞评论（含历史经典）
  2. 今日最新：时间排序搜当天新笔记，只保留近24小时评论
B站两轮：热门+排行榜视频的弹幕频次聚合 + 高赞评论。
GitHub 一轮：Trending 今日热门项目（含简介/星数）。
采集完成后自动调用 sync_to_github.py：更新 Pages 页面 → commit/push → 触发构建。

用法:
    py -3.12 daily_run.py                    # 默认关键词"手机"
    py -3.12 daily_run.py --keywords "手机,数码"
    py -3.12 daily_run.py --skip-xhs         # 跳过小红书
    py -3.12 daily_run.py --skip-github      # 跳过GitHub Trending
    py -3.12 daily_run.py --no-sync          # 只采集，不同步GitHub
"""

import argparse
from concurrent.futures import ThreadPoolExecutor
import os
import re
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

import psutil

ROOT = Path(__file__).resolve().parent
MC_DIR = ROOT / "MediaCrawler"
XHS_CONFIG = MC_DIR / "config" / "xhs_config.py"
PY = sys.executable

# 可按需调整的采集参数（关闭子评论 + 适中笔记数，避免触发长时 DataFetchError 与掉登录态）
XHS_NOTE_COUNT = 40
XHS_COMMENTS_PER_NOTE = 100
XHS_GET_SUB_COMMENT = "false"
CLASSIC_MIN_LIKES = 50
TODAY_MIN_LIKES = 10
TODAY_RECENT_HOURS = 24
BILI_VIDEO_COUNT = 50
BILI_MIN_COUNT = 10
BILI_COMMENTS_MIN_LIKES = 30
GH_COUNT = 100


def cleanup_zombie_edge() -> None:
    """清理爬虫启动的残留 Edge（只杀命令行带爬虫数据目录的，不动用户自己的浏览器）。"""
    killed = 0
    for p in psutil.process_iter(["name", "cmdline"]):
        try:
            name = (p.info["name"] or "").lower()
            if "msedge" not in name and "chrome" not in name:
                continue
            cl = " ".join(p.info["cmdline"] or [])
            if "cdp_xhs_user_data_dir" in cl:
                p.kill()
                killed += 1
        except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
            continue
    if killed:
        print(f"已清理 {killed} 个残留浏览器进程", flush=True)


def run(cmd: list[str], cwd: Path, label: str, timeout: int = 3600) -> bool:
    print(f"\n{'=' * 50}\n[{label}] 开始: {' '.join(cmd)}\n{'=' * 50}", flush=True)
    try:
        r = subprocess.run(cmd, cwd=cwd, timeout=timeout)
        ok = r.returncode == 0
        print(f"[{label}] {'完成' if ok else '失败(退出码 %d)' % r.returncode}", flush=True)
        return ok
    except subprocess.TimeoutExpired:
        print(f"[{label}] 超时({timeout // 60}分钟)，跳过", flush=True)
        return False
    finally:
        cleanup_zombie_edge()


def set_xhs_sort(sort_type: str) -> None:
    text = XHS_CONFIG.read_text(encoding="utf-8")
    new = re.sub(r'SORT_TYPE\s*=\s*"[^"]*"', f'SORT_TYPE = "{sort_type}"', text)
    XHS_CONFIG.write_text(new, encoding="utf-8")


def acquire_run_lock() -> Path | None:
    lock_path = ROOT / ".daily_run.lock"
    if lock_path.exists():
        try:
            pid = int(lock_path.read_text(encoding="utf-8").strip())
            if psutil.pid_exists(pid):
                cl = " ".join(psutil.Process(pid).cmdline() or [])
                if "daily_run" in cl:
                    print(f"已有 daily_run.py 实例运行中 (PID {pid})，跳过重复执行", flush=True)
                    return None
        except Exception:
            pass
    lock_path.write_text(str(os.getpid()), encoding="utf-8")
    return lock_path


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--keywords", default="手机", help="小红书搜索关键词，逗号分隔（仅 --with-xhs 时生效）")
    ap.add_argument("--with-xhs", action="store_true", help="显式启用小红书采集（需人工扫码登录）")
    ap.add_argument("--skip-xhs", action="store_true", help="兼容旧参数：默认已跳过小红书")
    ap.add_argument("--skip-hotboard", action="store_true", help="跳过全网热点汇总采集")
    ap.add_argument("--skip-bili", action="store_true", help="跳过B站采集")
    ap.add_argument("--skip-github", action="store_true", help="跳过GitHub Trending采集")
    ap.add_argument("--no-sync", action="store_true", help="采集后不同步GitHub/Pages")
    args = ap.parse_args()

    lock_path = acquire_run_lock()
    if lock_path is None:
        return 0
    try:
        return _run_pipeline(args)
    finally:
        lock_path.unlink(missing_ok=True)


def _run_pipeline(args: argparse.Namespace) -> int:
    t_start = time.monotonic()

    today = datetime.now().strftime("%Y-%m-%d")
    out_dir = ROOT / "daily" / today
    out_dir.mkdir(parents=True, exist_ok=True)
    print(f"输出目录: {out_dir}")

    results = {}

    if args.with_xhs and not args.skip_xhs:
        cleanup_zombie_edge()
        today_jsonl = MC_DIR / "data" / "xhs" / "jsonl" / f"search_comments_{today}.jsonl"
        for idx, (mode, sort_type, min_likes, extra) in enumerate((
            ("经典高赞", "popularity_descending", CLASSIC_MIN_LIKES, []),
            ("今日最新", "time_descending", TODAY_MIN_LIKES, ["--recent-hours", str(TODAY_RECENT_HOURS)]),
        )):
            set_xhs_sort(sort_type)
            ok = run(
                [PY, "main.py", "--platform", "xhs", "--type", "search",
                 "--keywords", args.keywords,
                 "--crawler_max_notes_count", str(XHS_NOTE_COUNT),
                 "--max_comments_count_singlenotes", str(XHS_COMMENTS_PER_NOTE),
                 "--get_sub_comment", XHS_GET_SUB_COMMENT],
                MC_DIR, f"小红书-{mode}",
            )
            filter_ok = False
            if ok:
                filter_ok = run(
                    [PY, str(ROOT / "mc_comment_filter.py"),
                     "--expected-date", today,
                     "--min-likes", str(min_likes), "--top-n", "0", *extra,
                     "-o", str(out_dir / f"小红书_{mode}.txt")],
                    ROOT, f"筛选-{mode}",
                )
            results[f"小红书-{mode}"] = ok and filter_ok
            if idx == 0 and not results[f"小红书-{mode}"] and not today_jsonl.exists():
                print("[小红书-今日最新] 首轮未完成登录且无当日缓存，跳过第二轮以避免重复等待扫码超时", flush=True)
                results["小红书-今日最新"] = False
                break

    if not args.with_xhs or args.skip_xhs:
        print("[小红书] 默认免登录跳过（如需人工扫码补采，请加 --with-xhs）", flush=True)

    def run_hotboard_chain() -> dict[str, bool]:
        return {
            "全网热点汇总": run(
                [PY, str(ROOT / "hotboard.py"),
                 "--per-platform", "25",
                 "-o", str(out_dir / "全网_热点汇总.txt")],
                ROOT, "全网热点汇总",
            )
        }

    def run_bili_chain() -> dict[str, bool]:
        out: dict[str, bool] = {}
        out["B站弹幕"] = run(
            [PY, str(ROOT / "bili_danmaku.py"),
             "--video-count", str(BILI_VIDEO_COUNT),
             "--min-count", str(BILI_MIN_COUNT),
             "-o", str(out_dir / "B站_热门弹幕.txt")],
            ROOT, "B站弹幕",
        )
        out["B站高赞评论"] = run(
            [PY, str(ROOT / "bili_comments.py"),
             "--video-count", str(BILI_VIDEO_COUNT),
             "--min-likes", str(BILI_COMMENTS_MIN_LIKES),
             "--top-n", "50", "--pages", "1",
             "-o", str(out_dir / "B站_高赞评论.txt")],
            ROOT, "B站高赞评论",
        )
        return out

    def run_github_chain() -> dict[str, bool]:
        return {
            "GitHub Trending": run(
                [PY, str(ROOT / "github_trending.py"),
                 "--count", str(GH_COUNT),
                 "-o", str(out_dir / "GitHub_热门项目.txt")],
                ROOT, "GitHub Trending",
            )
        }

    # 全网热榜 / B站 / GitHub 三路彼此独立，同时启动以压低总耗时
    tasks = []
    if not args.skip_hotboard:
        tasks.append(run_hotboard_chain)
    if not args.skip_bili:
        tasks.append(run_bili_chain)
    if not args.skip_github:
        tasks.append(run_github_chain)
    if len(tasks) > 1:
        with ThreadPoolExecutor(max_workers=len(tasks)) as pool:
            futs = [pool.submit(fn) for fn in tasks]
            for fut in futs:
                results.update(fut.result())
    elif tasks:
        results.update(tasks[0]())

    print("\n" + "=" * 50)
    print(f"当日采集汇总（总耗时 {time.monotonic() - t_start:.1f}s）")
    for k, v in results.items():
        print(f"  {k}: {'成功' if v else '失败'}")
    print(f"结果目录: {out_dir}")
    ok_all = all(results.values()) if results else False
    print(f"整体状态: {'全部成功' if ok_all else '存在失败项'}")

    sync_ok = True
    if not args.no_sync and any(results.values()):
        sync_ok = run([PY, str(ROOT / "sync_to_github.py"), "--date", today],
                      ROOT, "同步GitHub/Pages", timeout=300)

    return 0 if (ok_all and sync_ok) else 1


if __name__ == "__main__":
    sys.exit(main())