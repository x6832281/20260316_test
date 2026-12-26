# -*- coding: utf-8 -*-
"""B站热门视频弹幕采集：热门/排行榜视频 → 弹幕 → 频次聚合 → TXT 日报。"""

import argparse
import gzip
import re
import sys
import threading
import time
import unicodedata
from urllib.parse import quote
import xml.etree.ElementTree as ET
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path

import httpx

try:
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass

TIME_NOISE = re.compile(r"^(刚刚|现在|刚来|才来)[!！。.]*$|^[\d一二两三四五六七八九十半几\.]+\s*个?\s*(秒|分钟|小时|钟头|天|日|周|月|年)\s*[前以]*[!！。.+＋]*$")
COUNT_NOISE = re.compile(r"^[\d.,]+\s*万?\s*人?\s*(出来|出来蹲|整|楼|层|位|报名|签到)?[+＋!！。.]*$")
LAUGH_NOISE = re.compile(r"^[哈啊嘿嘻吼嗨]{2,}[！!。.~～]*$")
EMOTE_NOISE = re.compile(r"^\[[^\]]*\]$")
INTERJECT_NOISE = re.compile(r"^(哦|噢|喔|耶|咦|呃|额|唉|嗯|呵|卧槽|我靠|牛逼|nb|卧去|到|啊|哼|哎|哇)[!！。.~～\s？?]*$", re.IGNORECASE)
PLATFORM_SPAM_RE = re.compile(
    r"(哔哩哔哩.*(干杯|乾杯|つロ|bilibili)|干杯.*bilibili|系统识别.*风险|为保证账号安全|请完成身份验证|未识别到人脸|不复制这条弹幕|请复制|复制该弹幕|复制并粘贴|增加.*(?:推流|流量)|帮助\s*up|快来结尾参加抽奖|关注.*不迷路)",
    re.I,
)
SHORT_LOW_VALUE = re.compile(r"^[a-zA-Z0-9_oO\-\s]+$")
PLACEHOLDER = {
    "空瓶", "空屏", "占领空瓶", "占领空屏", "请输入文本", "有人吗", "有人吗？", "有", "在吗", "来了",
    "1", "2", ".", "？", "？?", "。。。", "...", "!", "打卡", "签到", "路过", "前排", "沙发", "反弹",
    "难说", "确实", "还真是", "懂你意思", "没有", "晚安", "谢谢", "收到", "明白", "不认识",
}


def normalize_danmaku_key(text: str) -> str:
    """归一化弹幕聚合键：去空白、去常见标点差异、统一大小写与繁简干杯写法。"""
    t = unicodedata.normalize("NFKC", text).strip().lower()
    t = t.replace("乾杯", "干杯")
    t = re.sub(r"[\s!！?？。.,，、~～\-—()（）\[\]【】\"'“”‘’]+", "", t)
    return t


def is_noise(text: str) -> bool:
    t = text.strip()
    if len(t) < 2 or len(t) > 22 or t in PLACEHOLDER:
        return True
    if t.isdigit():
        return True
    if TIME_NOISE.match(t) or LAUGH_NOISE.match(t) or EMOTE_NOISE.match(t):
        return True
    if COUNT_NOISE.match(t) or INTERJECT_NOISE.match(t):
        return True
    if PLATFORM_SPAM_RE.search(t):
        return True
    # 过滤纯拉丁短缩写/颜文字噪音（保留 4+ 字符或明确英文单词? 过滤 kksk / o_O 之类）
    if SHORT_LOW_VALUE.match(t) and len(re.sub(r"[^a-zA-Z]", "", t)) <= 4:
        return True
    compact = re.sub(r"\s+", "", t)
    alnum_cjk = re.findall(r"[\u4e00-\u9fffa-zA-Z0-9]", compact)
    if not alnum_cjk or len(alnum_cjk) / max(1, len(compact)) < 0.5:
        return True
    return False


def count_key(text: str) -> str:
    return normalize_danmaku_key(text)

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Referer": "https://www.bilibili.com/",
}


def make_client() -> httpx.Client:
    client = httpx.Client(headers=HEADERS, timeout=20, follow_redirects=True)
    try:
        r = client.get("https://api.bilibili.com/x/frontend/finger/spi")
        d = r.json()
        client.cookies.set("buvid3", d["data"]["b_3"], domain=".bilibili.com")
        client.cookies.set("buvid4", d["data"]["b_4"], domain=".bilibili.com")
    except Exception:
        pass
    return client


def fetch_hot_videos(client: httpx.Client, limit: int) -> list[dict]:
    videos: list[dict] = []
    seen: set[str] = set()
    for url, params, source in (
        ("https://api.bilibili.com/x/web-interface/popular", {"ps": 20, "pn": 1}, "热门"),
        ("https://api.bilibili.com/x/web-interface/popular", {"ps": 20, "pn": 2}, "热门"),
        ("https://api.bilibili.com/x/web-interface/ranking/v2", {"rid": 0, "type": "all"}, "排行榜"),
    ):
        for attempt in range(2):
            try:
                d = client.get(url, params=params).json()
                break
            except Exception:
                if attempt == 0:
                    time.sleep(1.5)
                    continue
                d = {}
        if d.get("code") != 0:
            continue
        for v in d.get("data", {}).get("list", []):
            bvid = v.get("bvid", "")
            if not bvid or bvid in seen:
                continue
            seen.add(bvid)
            stat = v.get("stat", {})
            videos.append({
                "bvid": bvid,
                "cid": v.get("cid"),
                "title": v.get("title", ""),
                "up": v.get("owner", {}).get("name", ""),
                "view": stat.get("view", 0),
                "danmaku": stat.get("danmaku", 0),
                "source": source,
            })
            if len(videos) >= limit:
                return videos
    return videos


def fetch_hot_search(client: httpx.Client, limit: int = 15) -> list[dict]:
    """免登录抓取 B站实时热搜词（search/square）。"""
    for attempt in range(2):
        try:
            d = client.get("https://api.bilibili.com/x/web-interface/search/square", params={"limit": limit}).json()
            if d.get("code") != 0:
                return []
            rows = (((d.get("data") or {}).get("trending") or {}).get("list")) or []
            out = []
            for idx, item in enumerate(rows[:limit], 1):
                kw = str(item.get("keyword") or item.get("show_name") or "").strip()
                label = str(item.get("show_name") or kw).strip()
                if not kw:
                    continue
                out.append({"rank": idx, "title": label, "keyword": kw})
            return out
        except Exception:
            if attempt == 0:
                time.sleep(1.0)
                continue
    return []


def get_cid(client: httpx.Client, bvid: str) -> int | None:
    # 热门/排行榜响应已带 cid，此函数仅作兜底；view 接口和视频页均有 412 风控，不用
    try:
        d = client.get("https://api.bilibili.com/x/player/pagelist", params={"bvid": bvid}).json()
        if d.get("code") == 0 and d.get("data"):
            return int(d["data"][0]["cid"])
    except Exception:
        pass
    return None


def fetch_danmaku(client: httpx.Client, cid: int) -> list[dict]:
    for url in (f"https://comment.bilibili.com/{cid}.xml",
                f"https://api.bilibili.com/x/v1/dm/list.so?oid={cid}"):
        try:
            r = client.get(url)
            if r.status_code != 200:
                continue
            body = r.content
            try:
                body = gzip.decompress(body)
            except Exception:
                pass
            root = ET.fromstring(body)
            items = []
            for d in root.iter("d"):
                p = (d.get("p") or "").split(",")
                if len(p) < 5:
                    continue
                text = (d.text or "").strip()
                if not text:
                    continue
                items.append({"text": text, "ctime": int(float(p[4]))})
            if items:
                return items
        except Exception:
            continue
    return []


def main() -> int:
    ap = argparse.ArgumentParser(description="B站热门视频弹幕采集")
    ap.add_argument("--video-count", type=int, default=10, help="采集热门视频数，默认 10")
    ap.add_argument("--min-count", type=int, default=5, help="弹幕最少出现次数，默认 5")
    ap.add_argument("--per-video-top", type=int, default=10, help="每个视频最多展示弹幕条数")
    ap.add_argument("--global-top", type=int, default=50, help="全局热榜最多条数")
    ap.add_argument("--recent-hours", type=int, default=0, help="仅统计近 N 小时发送的弹幕，0 为不限")
    ap.add_argument("-o", "--output", default=None, help="输出 TXT 路径")
    args = ap.parse_args()

    client = make_client()
    try:
        hot_searches = fetch_hot_search(client, 15)
        videos = fetch_hot_videos(client, args.video_count)
        init_cookies = dict(client.cookies)
    finally:
        client.close()
    if not videos:
        print("未获取到热门视频列表")
        return 1
    print(f"热门视频 {len(videos)} 个，开始采集弹幕...")

    cutoff = time.time() - args.recent_hours * 3600 if args.recent_hours > 0 else None
    global_counter: Counter[str] = Counter()
    word_vid_hits: Counter[str] = Counter()
    word_best: dict[str, tuple[int, str, str]] = {}
    video_results = []
    tls = threading.local()
    thread_clients: list[httpx.Client] = []
    clients_lock = threading.Lock()

    def get_thread_client() -> httpx.Client:
        c = getattr(tls, "client", None)
        if c is None:
            c = httpx.Client(headers=HEADERS, timeout=20, follow_redirects=True, cookies=init_cookies)
            tls.client = c
            with clients_lock:
                thread_clients.append(c)
        return c

    def fetch_one(v: dict) -> tuple[dict, int | None, list[dict]]:
        tc = get_thread_client()
        cid = v.get("cid") or get_cid(tc, v["bvid"])
        if not cid:
            return v, None, []
        danmakus = fetch_danmaku(tc, cid)
        if cutoff is not None:
            danmakus = [d for d in danmakus if d["ctime"] >= cutoff]
        return v, cid, danmakus

    try:
        with ThreadPoolExecutor(max_workers=8) as pool:
            fetched_list = list(pool.map(fetch_one, videos))
    finally:
        for tc in thread_clients:
            tc.close()

    for i, (v, cid, danmakus) in enumerate(fetched_list, 1):
        if not cid:
            print(f"[{i}/{len(videos)}] {v['title'][:30]} - 取cid失败，跳过")
            continue
        counter = Counter(count_key(d["text"]) for d in danmakus if not is_noise(d["text"]))
        global_counter.update(counter)
        vurl = f"https://www.bilibili.com/video/{v['bvid']}"
        for w, n in counter.items():
            word_vid_hits[w] += 1
            prev = word_best.get(w)
            if not prev or n > prev[0]:
                word_best[w] = (n, v["title"], vurl)
        top = [(t, n) for t, n in counter.most_common() if n >= args.min_count][: args.per_video_top]
        video_results.append({**v, "cid": cid, "fetched": len(danmakus), "top": top})
        print(f"[{i}/{len(videos)}] {v['title'][:36]} | 弹幕{len(danmakus)}条 | 热门弹幕{len(top)}条")

    # 全局热榜已由 global_counter.update 汇总完成

    out_path = Path(args.output) if args.output else Path.cwd() / f"B站热门弹幕_{datetime.now().strftime('%Y-%m-%d')}.txt"
    lines = []
    lines.append("=" * 60)
    lines.append("B站热门视频弹幕日报")
    total_fetched = sum(v["fetched"] for v in video_results)
    lines.append(f"视频数: {len(video_results)} | 弹幕总数: {total_fetched} | 生成时间: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
    if args.recent_hours > 0:
        lines.append(f"时间过滤: 仅统计近 {args.recent_hours} 小时内发送的弹幕")
    lines.append("=" * 60)
    lines.append("")

    top_global = global_counter.most_common(args.global_top)
    lines.append("【全局热门弹幕 TOP】")
    for i, (text, n) in enumerate(top_global, 1):
        lines.append(f"#{i}  [{n} 次]  {text}")
    lines.append("")

    lines.append("【全局弹幕统计】")
    for i, (text, _) in enumerate(top_global, 1):
        best = word_best.get(text)
        if best:
            b_cnt, b_title, b_url = best
            clean_title = re.sub(r"[\r\n|]+", " ", b_title).strip()
            lines.append(f"#{i}  vc={word_vid_hits.get(text, 1)} | top={b_cnt} | url={b_url} | title={clean_title}")
    lines.append("")

    if hot_searches:
        lines.append("【B站实时热搜 TOP】")
        for hs in hot_searches:
            lines.append(f"#{hs['rank']}  {hs['title']} | https://search.bilibili.com/all?keyword={quote(hs['keyword'])}")
        lines.append("")

    for vr in video_results:
        lines.append("-" * 60)
        lines.append(f"《{vr['title']}》")
        lines.append(f"UP: {vr['up']} | 播放 {vr['view']} | 弹幕总量 {vr['danmaku']} | 采集到 {vr['fetched']} 条")
        lines.append(f"链接: https://www.bilibili.com/video/{vr['bvid']}  (来源: {vr['source']})")
        for text, n in vr["top"]:
            lines.append(f"    [{n} 次]  {text}")
        lines.append("")

    out_path.write_text("\n".join(lines), encoding="utf-8-sig")
    print(f"\n输出: {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())