# -*- coding: utf-8 -*-
"""采集结果自动同步 GitHub：解析当日日报 → 更新 Pages 页面（SYNC:HERO + SYNC:DATA）→ 镜像资源 → commit/push → Pages 构建。

可单独运行：
    py -3.12 sync_to_github.py                 # 同步今天
    py -3.12 sync_to_github.py --date 2026-12-19 --no-push
    py -3.12 sync_to_github.py --self-test     # 全解析与回归自检
"""

import argparse
import hashlib
import html
import json
import re
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import datetime
from pathlib import Path

from github_trending import ADULT_UNCENSORED_RE
from hotboard import is_same_topic

ROOT = Path(__file__).resolve().parent
REPO = ROOT / "20260316_test"
SITE_MIRROR = ROOT / "hot-comments-site"
ARCHIVE_CACHE_PATH = ROOT / ".archive_cache.json"

REPORTS = {
    "hotboard": "全网_热点汇总.txt",
    "xhs_classic": "小红书_经典高赞.txt",
    "xhs_today": "小红书_今日最新.txt",
    "bili_comments": "B站_高赞评论.txt",
    "danmaku": "B站_热门弹幕.txt",
    "github": "GitHub_热门项目.txt",
}

SCRIPTS = [
    "daily_run.py", "hotboard.py", "mc_comment_filter.py", "bili_danmaku.py", "bili_comments.py",
    "github_trending.py", "sync_to_github.py", "gh_desc_zh.json", "requirements.txt",
]
ASSET_FILES = ["app.css", "app.js", "charts.js"]
ARCHIVE_MAX_DAYS = 30
DATE_DIR_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
WEEKDAYS = ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"]
PROMO_LINK_RE = re.compile(r"(?:\b(?:start free|try it|choose the best generator)\b|dchai\.in|aicompaniondesk\.com|bit\.ly/|tinyurl\.com/|t\.co/)", re.I)
HB_PLATFORM_EVENT_RE = re.compile(r"(年度回忆|生成.*年度报告|我是家乡代言人|e起来|Coke杯|看我的\d{4}|用一篇长文回顾)", re.I)
HB_PROMO_ENT_RE = re.compile(r"(花式安利|官宣|定档|新皮肤|皮肤PV|特别纪念PV|联动PV|应援|打call|直播带货)", re.I)
HB_PUBLIC_ISSUE_RE = re.compile(r"(法院|判决|无罪|羁押|拆迁|举报|投诉|泄露|轻生|自杀|身亡|事故|车祸|救火|火灾|污染|污水|医保|医院|疾病|癌症|央行|资本市场|稳市|政策|举措|法案|出口管制|关税|俄乌|停火|战备|制裁|灾害|极端天气|暴雪|白灾|地震|台风|通航|就业|裁员|加班|员工.*小时)")
BILI_BV_RE = re.compile(r"BV[0-9A-Za-z]+")
ZHIHU_Q_RE = re.compile(r"/question/(\d+)")


def _hb_item_keys(item: dict) -> set[str]:
    keys: set[str] = set()
    for s in item.get("sources") or []:
        u = s.get("url") or ""
        m = BILI_BV_RE.search(u)
        if m:
            keys.add("bv:" + m.group(0))
        m2 = ZHIHU_Q_RE.search(u)
        if m2:
            keys.add("zh:" + m2.group(1))
    return keys


def _hb_strip_series_prefix(title: str) -> str:
    parts = re.split(r"[｜|]", title or "", maxsplit=1)
    return parts[1].strip() if len(parts) == 2 and len(parts[1].strip()) >= 3 else (title or "")


def hb_is_same_day_topic(a: dict, b: dict) -> bool:
    ka, kb = _hb_item_keys(a), _hb_item_keys(b)
    if ka and kb:
        return bool(ka & kb)
    return is_same_topic(_hb_strip_series_prefix(a.get("title", "")), _hb_strip_series_prefix(b.get("title", "")))


def compute_suspect_flag(total_stars: int, forks: int, lang: str, desc: str, homepage: str) -> str:
    """通用刷星/空壳导流识别（仅提示，不拦截或删除项目）。"""
    if total_stars >= 500 and forks <= 10:
        return "低 Fork 慎辨"
    blob = f"{desc or ''} {homepage or ''}"
    no_lang = not lang or lang == "—"
    if total_stars >= 300 and forks * 100 < total_stars and (no_lang or PROMO_LINK_RE.search(blob)):
        return "疑似导流"
    return ""


def compute_hb_signal_tag(title: str) -> str:
    t = title or ""
    if HB_PLATFORM_EVENT_RE.search(t):
        return "平台活动"
    if HB_PUBLIC_ISSUE_RE.search(t):
        return "公共议题"
    if HB_PROMO_ENT_RE.search(t):
        return "娱乐营销"
    return ""


def esc(s) -> str:
    return html.escape(str(s), quote=False)


def to_int(s: str) -> int:
    return int(str(s).replace(",", ""))


def weekday_cn(date_str: str) -> str:
    try:
        return WEEKDAYS[datetime.strptime(date_str, "%Y-%m-%d").weekday()]
    except ValueError:
        return ""


# ---------- 日报文本解析 ----------

def parse_xhs_text(text: str) -> dict | None:
    head = re.search(r"评论总数: ([\d,]+) \(去重后入选 (\d+) 条, 最低 (\d+) 赞\)", text)
    if not head:
        return None
    selected = int(head.group(2))
    entries = []
    pat = re.compile(
        r"^#(\d+)\s+\[([\d,]+) 赞\]\s+(.+?)\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s*$\n"
        r"(?P<content>(?:(?!.*↳)[^\n]*\n)+?)"
        r"^\s+↳ 笔记: (?P<note>(?s:.+?)) \(笔记点赞 (?P<nl>.+?)\)\n"
        r"(?:^\s+↳ 回复数: \d+\n)?"
        r"^\s+↳ 链接: (?P<url>\S+)$",
        re.M)
    for m in pat.finditer(text):
        content = html.unescape(" ".join(l.strip() for l in m.group("content").splitlines() if l.strip()))
        note = html.unescape(" ".join(l.strip() for l in m.group("note").splitlines() if l.strip()))
        entries.append({
            "rank": int(m.group(1)), "likes": to_int(m.group(2)), "user": html.unescape(m.group(3)),
            "time": m.group(4), "content": content,
            "note": note, "note_likes": m.group("nl").strip(), "url": m.group("url"),
        })
    if selected > 0 and not entries:
        return None
    return {
        "total": to_int(head.group(1)), "selected": selected,
        "min_likes": int(head.group(3)), "entries": entries,
    }


def parse_xhs(path: Path) -> dict | None:
    return parse_xhs_text(path.read_text(encoding="utf-8-sig")) if path.exists() else None


def parse_bili_comments_text(text: str) -> dict | None:
    videos = re.search(r"视频数: (\d+)", text)
    head = re.search(r"高赞标准: >= (\d+) 赞 \| 全局榜 (\d+) 条", text)
    if not (videos and head):
        return None
    entries = []
    pat = re.compile(
        r"^#(\d+)\s+\[([\d,]+) 赞\]\s+(.+?)\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s*$\n"
        r"(?P<content>(?:(?!.*↳)[^\n]*\n)+?)"
        r"^\s+↳ 视频: 《(?P<video>.+?)》 播放(?P<view>[\d,]+)\n"
        r"(?:^\s+↳ 回复数: \d+\n)?"
        r"^\s+↳ 链接: (?P<url>\S+)$",
        re.M)
    for m in pat.finditer(text):
        content = html.unescape(" ".join(l.strip() for l in m.group("content").splitlines() if l.strip()))
        video = html.unescape(" ".join(l.strip() for l in m.group("video").splitlines() if l.strip()))
        entries.append({
            "rank": int(m.group(1)), "likes": to_int(m.group(2)), "user": html.unescape(m.group(3)),
            "time": m.group(4), "content": content,
            "video": video, "view": to_int(m.group("view")), "url": m.group("url"),
        })
    if not entries:
        return None
    return {
        "videos": int(videos.group(1)), "min_likes": int(head.group(1)),
        "selected": int(head.group(2)), "entries": entries,
    }


def parse_bili_comments(path: Path) -> dict | None:
    return parse_bili_comments_text(path.read_text(encoding="utf-8-sig")) if path.exists() else None


def parse_danmaku_text(text: str) -> dict | None:
    head = re.search(r"视频数: (\d+) \| 弹幕总数: ([\d,]+)", text)
    if not head:
        return None
    entries = [
        {"rank": int(m.group(1)), "count": int(m.group(2)), "text": html.unescape(m.group(3).strip())}
        for m in re.finditer(r"^#(\d+)\s+\[(\d+) 次\]\s+(.+)$", text, re.M)
    ]
    if not entries:
        return None

    hot_searches = []
    hs_sec = re.search(r"【B站实时热搜 TOP】\s*\n(.*?)(?:\n-{10,}|\Z)", text, re.S)
    if hs_sec:
        for hm in re.finditer(r"^#(\d+)\s+(.+?)\s*\|\s*(https?://\S+)\s*$", hs_sec.group(1), re.M):
            hot_searches.append({
                "rank": int(hm.group(1)),
                "title": html.unescape(hm.group(2).strip()),
                "url": hm.group(3).strip(),
            })

    videos = []
    dm_source_map: dict[str, tuple[int, str, str]] = {}
    dm_video_hits: dict[str, int] = {}
    for blk in re.split(r"(?m)^-{20,}\s*$", text)[1:]:
        title_m = re.search(r"^《(.+)》\s*$", blk, re.M)
        meta_m = re.search(r"^UP:\s*(.+?)\s*\|\s*播放\s*([\d,]+)\s*\|\s*弹幕总量\s*([\d,]+)", blk, re.M)
        link_m = re.search(r"^链接:\s*(\S+)(?:\s+\(来源:\s*([^)]+)\))?", blk, re.M)
        if not (title_m and meta_m and link_m):
            continue
        title = html.unescape(title_m.group(1).strip())
        url = link_m.group(1).strip()
        top_dm = []
        seen_words_in_vid: set[str] = set()
        for dm_m in re.finditer(r"^\s+\[(\d+) 次\]\s+(.+)$", blk, re.M):
            cnt = int(dm_m.group(1))
            w = html.unescape(dm_m.group(2).strip())
            top_dm.append({"text": w, "count": cnt})
            if w not in seen_words_in_vid:
                seen_words_in_vid.add(w)
                dm_video_hits[w] = dm_video_hits.get(w, 0) + 1
            prev = dm_source_map.get(w)
            if not prev or cnt > prev[0]:
                dm_source_map[w] = (cnt, title, url)
        videos.append({
            "rank": len(videos) + 1,
            "title": title,
            "up": html.unescape(meta_m.group(1).strip()),
            "view": to_int(meta_m.group(2)),
            "danmaku": to_int(meta_m.group(3)),
            "url": url,
            "source": (link_m.group(2) or "热门").strip(),
            "top_dm": top_dm[:3],
        })

    dm_stats: dict[int, tuple[int, int, str, str]] = {}
    st_sec = re.search(r"【全局弹幕统计】\s*\n(.*?)(?:\n【|\n-{10,}|\Z)", text, re.S)
    if st_sec:
        for sm in re.finditer(r"^#(\d+)\s+vc=(\d+)\s*\|\s*top=(\d+)\s*\|\s*url=(\S+)\s*\|\s*title=(.+)$", st_sec.group(1), re.M):
            dm_stats[int(sm.group(1))] = (
                int(sm.group(2)),
                int(sm.group(3)),
                sm.group(4).strip(),
                html.unescape(sm.group(5).strip()),
            )

    for e in entries:
        exact = dm_stats.get(e["rank"])
        if exact:
            vc, top_c, top_u, top_t = exact
            e["video_count"] = vc
            e["top_count"] = top_c
            e["top_url"] = top_u
            e["top_video"] = top_t
            e["top_share"] = min(100, round(top_c * 100 / max(1, e["count"])))
            continue
        src = dm_source_map.get(e["text"])
        if src:
            e["top_count"] = src[0]
            e["top_video"] = src[1]
            e["top_url"] = src[2]
            e["video_count"] = dm_video_hits.get(e["text"], 1)
            e["top_share"] = min(100, round(src[0] * 100 / max(1, e["count"])))

    return {
        "videos": int(head.group(1)),
        "total": to_int(head.group(2)),
        "entries": entries,
        "hot_videos": videos,
        "hot_searches": hot_searches,
    }


def parse_danmaku(path: Path) -> dict | None:
    return parse_danmaku_text(path.read_text(encoding="utf-8-sig")) if path.exists() else None


def parse_github_text(text: str) -> dict | None:
    head = re.search(r"项目数: (\d+)", text)
    if not head:
        return None
    entries = []
    for block in re.split(r"(?m)^(?=#\d+\s+)", text):
        top = re.match(r"^#(\d+)\s+(\S+)\s*$", block.splitlines()[0]) if block.splitlines() else None
        if not top:
            continue
        stat = re.search(r"^\s+(今日|日均)\s+\+([\d,]+)\s+星\s+\|\s+总星\s+([\d,]+)\s+\|\s+Fork\s+([\d,]+)(?:\s+\|\s+(.+?))?\s*$", block, re.M)
        link = re.search(r"^\s+链接:\s*(\S+)\s*$", block, re.M)
        if not (stat and link):
            continue
        rate_kind, rate_val = stat.group(1), to_int(stat.group(2))
        cat_m = re.search(r"^\s+赛道:\s*(.+)$", block, re.M)
        buckets_m = re.search(r"^\s+发现:\s*(.+)$", block, re.M)
        created_m = re.search(r"建库:\s*(\d{4}-\d{2}-\d{2})", block)
        pushed_m = re.search(r"活跃:\s*(\d{4}-\d{2}-\d{2})", block)
        lic_m = re.search(r"协议:\s*([^|\r\n]+)", block)
        dyn_m = re.search(r"^\s+动态:\s*(.+)$", block, re.M)
        topics_m = re.search(r"^\s+标签:\s*(.+)$", block, re.M)
        title_m = re.search(r"^\s+看点:\s*(.+)$", block, re.M)
        hl_m = re.search(r"^\s+亮点:\s*(.+)$", block, re.M)
        feat_m = re.search(r"^\s+特征:\s*(.+)$", block, re.M)
        spark_m = re.search(r"^\s+曲线:\s*([\d,]+)$", block, re.M)
        hn_m = re.search(r"^\s+HN:\s*(\d+)\|(\d+)\|(\S*)$", block, re.M)
        hp_m = re.search(r"^\s+主页:\s*(\S+)$", block, re.M)
        img_m = re.search(r"^\s+预览:\s*(\S+)$", block, re.M)
        desc_m = re.search(r"^\s+简介:\s*(.*)$", block, re.M)

        feat_str = feat_m.group(1) if feat_m else ""
        hg_7d_m = re.search(r"7日\+(\d+)星", feat_str)
        hg_score_m = re.search(r"HG评分:([^\s|]+)", feat_str)
        hg_vol_m = re.search(r"HelloGitHub第(\d+)期", feat_str)
        hg_votes_m = re.search(r"HG赞:(\d+)", feat_str)

        dyn_str = dyn_m.group(1) if dyn_m else ""
        sdelta_m = re.search(r"较前日\+(\d+)★", dyn_str)
        streak_m = re.search(r"连续(\d+)天", dyn_str)
        rdelta_m = re.search(r"跃升↑(\d+)", dyn_str)

        buckets = [x.strip() for x in buckets_m.group(1).split(",") if x.strip()] if buckets_m else ["今日热榜"]
        topics = [x.strip() for x in topics_m.group(1).split(",") if x.strip()] if topics_m else []
        desc_val = html.unescape(desc_m.group(1).strip()) if desc_m else ""
        has_cn = ("中文支持" in feat_str) or bool(re.search(r"[\u4e00-\u9fff]", desc_val))
        blob = " ".join([top.group(2), desc_val, " ".join(topics)])
        is_adult = ("18+ / 无审查" in feat_str) or bool(ADULT_UNCENSORED_RE.search(blob))
        spark = [int(x) for x in spark_m.group(1).split(",") if x.isdigit()] if spark_m else []

        lang_val = html.unescape((stat.group(5) or "").strip()) or "—"
        hp_val = hp_m.group(1) if hp_m else ""
        t_stars = to_int(stat.group(3))
        t_forks = to_int(stat.group(4))
        suspect_flag = compute_suspect_flag(t_stars, t_forks, lang_val, desc_val, hp_val)

        entries.append({
            "rank": int(top.group(1)),
            "repo": top.group(2),
            "url": link.group(1),
            "stars_today": rate_val if rate_kind == "今日" else 0,
            "stars_avg": rate_val,
            "rate_kind": rate_kind,
            "total_stars": t_stars,
            "forks": t_forks,
            "lang": lang_val,
            "category": html.unescape(cat_m.group(1).strip()) if cat_m else "",
            "buckets": buckets,
            "created": created_m.group(1) if created_m else "",
            "pushed": pushed_m.group(1) if pushed_m else "",
            "license": lic_m.group(1).strip() if lic_m else "",
            "is_new_entry": "新入榜" in dyn_str,
            "is_adult": is_adult,
            "suspect_flag": suspect_flag,
            "star_delta": int(sdelta_m.group(1)) if sdelta_m else 0,
            "streak_days": int(streak_m.group(1)) if streak_m else 1,
            "rank_delta": int(rdelta_m.group(1)) if rdelta_m else 0,
            "topics": topics,
            "title_zh": html.unescape(title_m.group(1).strip()) if title_m else "",
            "highlights": html.unescape(hl_m.group(1).strip()) if hl_m else "",
            "has_chinese": has_cn,
            "hg_7d": int(hg_7d_m.group(1)) if hg_7d_m else 0,
            "hg_spark": spark,
            "hg_score": hg_score_m.group(1) if hg_score_m else "",
            "hg_vol": int(hg_vol_m.group(1)) if hg_vol_m else 0,
            "hg_votes": int(hg_votes_m.group(1)) if hg_votes_m else 0,
            "hn_points": int(hn_m.group(1)) if hn_m else 0,
            "hn_comments": int(hn_m.group(2)) if hn_m else 0,
            "hn_url": hn_m.group(3) if hn_m else "",
            "homepage": hp_m.group(1) if hp_m else "",
            "image_url": img_m.group(1) if img_m else "",
            "desc": desc_val,
        })
    if not entries:
        return None
    return {"count": int(head.group(1)), "entries": entries}


def parse_github(path: Path) -> dict | None:
    return parse_github_text(path.read_text(encoding="utf-8-sig")) if path.exists() else None


# ---------- 页面注入构建 ----------

EMOTE_CODE_RE = re.compile(r"\[[^\[\]]{1,20}\]")


def clean_display_comment(text: str) -> str:
    t = EMOTE_CODE_RE.sub("", text or "")
    t = re.sub(r"https?://\S+", "", t)
    return re.sub(r"\s+", " ", t).strip()


def hero_score(likes: int, text: str, time_str: str, date_str: str) -> float:
    clean = clean_display_comment(text)
    if len(clean) < 10 or len(clean) > 95 or "http" in (text or "").lower():
        return -1.0
    if any(k in clean for k in ("正片吧", "点击链接", "求带", "盖楼")):
        return -1.0
    age_factor = 0.5
    try:
        d_now = datetime.strptime(date_str, "%Y-%m-%d")
        d_cmt = datetime.strptime((time_str or "")[:10], "%Y-%m-%d")
        age_days = max(0, (d_now - d_cmt).days)
        age_factor = 1.0 if age_days <= 14 else (0.75 if age_days <= 45 else 0.35)
    except ValueError:
        pass
    len_bonus = 1.15 if 14 <= len(clean) <= 58 else 0.9
    return likes * age_factor * len_bonus


def build_hero_v2(data: dict, date_str: str) -> str:
    gh_entries = [r for r in ((data.get("github") or {}).get("entries") or []) if not r.get("is_adult")]
    if gh_entries:
        def cover_score(r: dict) -> float:
            has_img = 1000 if r.get("image_url") else 0
            is_today = 450 if (r.get("stars_today") or 0) > 0 else 0
            hg_bonus = 220 if any(b.startswith("HelloGitHub") for b in (r.get("buckets") or [])) else 0
            rate = r.get("stars_today") or r.get("stars_avg") or 0
            return has_img + is_today + hg_bonus + (r.get("hg_7d") or 0) * 0.25 + (r.get("hg_votes") or 0) * 8 + rate * 0.08

        g = max(gh_entries, key=cover_score)
        rate = g.get("stars_today") or g.get("stars_avg") or 0
        rate_lbl = "今日新增" if (g.get("stars_today") or 0) > 0 else "日均增速"
        headline = f"{g['title_zh']}：{g['repo']}" if g.get("title_zh") else g["repo"]
        desc = g.get("desc_zh") or g.get("desc") or "暂无简介"
        kicker = "今日封面开源项目" if any(b.startswith("HelloGitHub") for b in (g.get("buckets") or [])) else "今日增速领跑项目"
        stars_txt = f"{g['total_stars']:,}" if (g.get("total_stars") or 0) > 0 else "—"
        forks_txt = f"{g['forks']:,}" if (g.get("forks") or 0) > 0 else "—"
        rate_txt = f"+{rate:,}" if rate > 0 else "—"
        if g.get("image_url"):
            media = f'<img src="{html.escape(g["image_url"], quote=True)}" alt="{html.escape(g["repo"], quote=True)} 产品界面">'
        else:
            short = g["repo"].split("/")[-1]
            media = (
                f'<div class="typo-cover"><div class="tc-top"><span>{esc(g.get("lang") or "CODE")}</span>'
                f'<span>{esc("建库 " + g["created"] if g.get("created") else "OPEN SOURCE")}</span></div>'
                f'<div class="tc-name">{esc(short)}</div>'
                f'<div class="tc-stats"><div><strong>{esc(stars_txt)}</strong><span>总星标</span></div>'
                f'<div><strong>{esc(rate_txt)}</strong><span>{rate_lbl}</span></div></div></div>'
            )
        extra_link = f'<a class="btn-link" href="{html.escape(g["homepage"], quote=True)}" target="_blank" rel="noopener">访问官网</a>' if g.get("homepage") else ""
        return (
            '  <section class="lead-section" id="hero-spread">\n'
            '    <div class="wrap lead-grid">\n'
            '      <div>\n'
            f'        <div class="lead-kicker">{kicker}</div>\n'
            f'        <h1 class="lead-title">{esc(headline)}</h1>\n'
            f'        <p class="lead-sub">{esc(desc)}</p>\n'
            '        <div class="lead-metrics num">\n'
            f'          <div><span class="lm-val">{esc(stars_txt)}</span><span class="lm-lbl">总星标</span></div>\n'
            f'          <div><span class="lm-val is-up">{esc(rate_txt)}</span><span class="lm-lbl">{rate_lbl}</span></div>\n'
            f'          <div><span class="lm-val">{esc(forks_txt)}</span><span class="lm-lbl">Fork</span></div>\n'
            '        </div>\n'
            '        <div class="lead-actions">\n'
            f'          <a class="btn-solid" href="{html.escape(g["url"], quote=True)}" target="_blank" rel="noopener">打开仓库</a>\n'
            f'          {extra_link}\n'
            '        </div>\n'
            '      </div>\n'
            f'      <div class="lead-frame">{media}</div>\n'
            '    </div>\n'
            '  </section>'
        )

    candidates = []
    if data.get("xhs_classic"):
        for e in data["xhs_classic"]["entries"]:
            candidates.append((e["likes"], e["user"], e["content"], e.get("url", ""), e.get("time", "")))
    if data.get("bili_comments"):
        for e in data["bili_comments"]["entries"]:
            candidates.append((e["likes"], e["user"], e["content"], e.get("url", ""), e.get("time", "")))
    if not candidates:
        hb_entries = (data.get("hotboard") or {}).get("entries") or []
        if hb_entries:
            h0 = hb_entries[0]
            btn = f'<a class="btn-solid" href="{html.escape(h0["primary_url"], quote=True)}" target="_blank" rel="noopener">查看原文</a>' if h0.get("primary_url") else ""
            sub = h0.get("summary") or f"所属分类：{h0.get('category', '综合热点')}。"
            return (
                '  <section class="lead-section" id="hero-spread">\n'
                '    <div class="wrap lead-grid">\n'
                '      <div>\n'
                '        <div class="lead-kicker">今日全网焦点</div>\n'
                f'        <h1 class="lead-title">{esc(h0["title"])}</h1>\n'
                f'        <p class="lead-sub">{esc(sub)}</p>\n'
                f'        <div class="lead-actions">{btn}</div>\n'
                '      </div>\n'
                f'      <div class="lead-frame"><div class="typo-cover"><div class="tc-top"><span>{esc(date_str)}</span><span>{esc(h0.get("category", "热点"))}</span></div><div class="tc-name">热度 {h0.get("score", 0):.0f}</div></div></div>\n'
                '    </div>\n'
                '  </section>'
            )
        raise ValueError("无可用头条数据")
    likes, user, raw_text, url, _ = max(candidates, key=lambda c: hero_score(c[0], c[2], c[4], date_str))
    text = clean_display_comment(raw_text) or raw_text
    btn = f'<a class="btn-solid" href="{html.escape(url, quote=True)}" target="_blank" rel="noopener">查看原文</a>' if url else ""
    return (
        '  <section class="lead-section" id="hero-spread">\n'
        '    <div class="wrap lead-grid">\n'
        '      <div>\n'
        '        <div class="lead-kicker">本期精选热评</div>\n'
        f'        <h1 class="lead-title">{esc(text)}</h1>\n'
        f'        <p class="lead-sub">作者 {esc(user)}，获 {likes:,} 赞。</p>\n'
        f'        <div class="lead-actions">{btn}</div>\n'
        '      </div>\n'
        f'      <div class="lead-frame"><div class="typo-cover"><div class="tc-top"><span>{esc(date_str)}</span><span>社区声音</span></div><div class="tc-name">{likes:,} 赞</div></div></div>\n'
        '    </div>\n'
        '  </section>'
    )


def parse_hotboard_text(text: str) -> dict | None:
    head = re.search(
        r"平台数: (\d+) \(([^)]*)\) \| 原始条目: (\d+) \| 去重后: (\d+) \| 合并重复: (\d+)",
        text,
    )
    if not head:
        return None
    platforms = [p.strip() for p in head.group(2).split(",") if p.strip()]
    entries = []
    for block in re.split(r"(?m)^(?=#\d+\s+\[)", text):
        lines = block.splitlines()
        if not lines:
            continue
        top = re.match(
            r"^#(\d+)\s+\[([\d.]+)\s*分\]\s+\[([^\]]+)\](\s+\[跨平台共热\])?\s+(.+)$",
            lines[0].strip(),
        )
        if not top:
            continue
        summary_m = re.search(r"^\s+摘要:\s*(.+)$", block, re.M)
        sources = []
        for sm in re.finditer(r"^\s+↳ 来源:\s*(\S+)\s+#(\d+)\s+\(([^)]*)\)\s*\|\s*(\S+)\s*$", block, re.M):
            sources.append({
                "platform": sm.group(1),
                "rank": int(sm.group(2)),
                "hot_text": sm.group(3).strip(),
                "url": sm.group(4).strip(),
            })
        if not sources:
            continue
        title_val = html.unescape(top.group(5).strip())
        entries.append({
            "rank": int(top.group(1)),
            "score": float(top.group(2)),
            "category": html.unescape(top.group(3).strip()),
            "cross_platform": bool(top.group(4)) or len(sources) > 1,
            "title": title_val,
            "signal_tag": compute_hb_signal_tag(title_val),
            "summary": html.unescape(summary_m.group(1).strip()) if summary_m else "",
            "sources": sources,
            "primary_url": sources[0]["url"],
        })
    if not entries:
        return None
    return {
        "platforms": platforms,
        "raw_count": int(head.group(3)),
        "dedup_count": int(head.group(4)),
        "merged_dups": int(head.group(5)),
        "entries": entries,
    }


def parse_hotboard(path: Path) -> dict | None:
    return parse_hotboard_text(path.read_text(encoding="utf-8-sig")) if path.exists() else None


def parse_day_reports(day_dir: Path) -> dict:
    parsers = {
        "hotboard": parse_hotboard,
        "xhs_classic": parse_xhs,
        "xhs_today": parse_xhs,
        "bili_comments": parse_bili_comments,
        "danmaku": parse_danmaku,
        "github": parse_github,
    }
    if not day_dir.exists():
        return {k: None for k in parsers}
    return {k: fn(day_dir / REPORTS[k]) for k, fn in parsers.items()}


def js_safe_json(obj) -> str:
    return json.dumps(obj, ensure_ascii=False).replace("</", r"<\/")


def build_issue_payload(data: dict, zh: dict, date_str: str, base_obj: dict | None = None) -> dict:
    out = dict(base_obj) if base_obj else {}
    out["date"] = date_str
    out["weekday"] = weekday_cn(date_str)

    if data.get("hotboard"):
        hb = data["hotboard"]
        out.update({
            "hb_platforms": hb["platforms"],
            "hb_raw": hb["raw_count"],
            "hb_count": hb["dedup_count"],
            "hb_merged": hb["merged_dups"],
            "hotboard": hb["entries"],
        })
    if data.get("xhs_classic"):
        xc = data["xhs_classic"]
        out.update({"xhs_total": xc["total"], "xhs_selected": xc["selected"], "xhs_min_likes": xc["min_likes"], "xhs": xc["entries"]})
    if data.get("xhs_today") is not None:
        xt = data["xhs_today"]
        out.update({"xhs_today_selected": xt["selected"], "xhs_today_min_likes": xt["min_likes"], "xhs_today": xt["entries"]})
    if data.get("bili_comments"):
        bc = data["bili_comments"]
        out.update({"bili_videos": bc["videos"], "bili_selected": bc["selected"], "bili_min_likes": bc["min_likes"], "bili": bc["entries"]})
    if data.get("danmaku"):
        dm = data["danmaku"]
        out.update({
            "dm_videos": dm["videos"],
            "dm_total": dm["total"],
            "danmaku": dm["entries"],
            "bili_hot_videos": dm.get("hot_videos") or [],
            "bili_hot_searches": dm.get("hot_searches") or [],
        })
    if data.get("github"):
        gh = data["github"]
        gh_items = [dict(e, desc_zh=zh.get(e["repo"], "")) for e in gh["entries"]]
        out["gh_count"] = len(gh_items)
        out["gh_adult_count"] = sum(1 for e in gh_items if e.get("is_adult"))
        out["github"] = gh_items
    return out


def _day_sig(day_dir: Path, zh_hash: str) -> str:
    parts = [zh_hash]
    if day_dir.exists():
        for fname in REPORTS.values():
            p = day_dir / fname
            if p.exists():
                st = p.stat()
                parts.append(f"{fname}:{st.st_mtime_ns}:{st.st_size}")
    return hashlib.sha1("|".join(parts).encode("utf-8")).hexdigest()[:16]


def export_archive_issues(
    repo_data_dir: Path,
    out_dir: Path,
    zh: dict,
    current_date: str,
    current_payload: dict,
    max_days: int = ARCHIVE_MAX_DAYS,
    cache_path: Path | None = None,
) -> list[dict]:
    """将近 max_days 期日报增量导出为 assets/issues/YYYY-MM-DD.js（JSONP 回调式，兼容 file:/// 零 CORS 加载）。"""
    out_dir.mkdir(parents=True, exist_ok=True)
    zh_hash = hashlib.sha1(json.dumps(zh, ensure_ascii=False, sort_keys=True).encode("utf-8")).hexdigest()[:12]
    cache: dict = {}
    cache_meta_ok = False
    if cache_path and cache_path.exists():
        try:
            loaded = json.loads(cache_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict) and loaded.get("_v") == 2 and loaded.get("_zh") == zh_hash:
                cache = loaded.get("days") or {}
                cache_meta_ok = True
        except Exception:
            cache = {}

    candidates = [current_date]
    if repo_data_dir.exists():
        for p in sorted(repo_data_dir.iterdir(), reverse=True):
            if p.is_dir() and DATE_DIR_RE.match(p.name) and p.name != current_date:
                candidates.append(p.name)

    collected: list[tuple[str, dict, str, bool]] = []
    for d in candidates:
        if len(collected) >= max_days:
            break
        if d == current_date:
            payload = {k: v for k, v in current_payload.items() if k != "archive"}
            collected.append((d, payload, "", True))
            continue
        day_dir = repo_data_dir / d
        sig = _day_sig(day_dir, zh_hash)
        hit = cache.get(d)
        if hit and hit.get("sig") == sig and (out_dir / f"{d}.js").exists():
            collected.append((d, hit["payload"], sig, False))
            continue
        parsed = parse_day_reports(day_dir)
        if not any(v is not None for v in parsed.values()):
            continue
        payload = build_issue_payload(parsed, zh, d)
        collected.append((d, payload, sig, True))

    # 若往期某天发生变动，向前传播 6 期以同步热榜连续天数
    dirty_flags = [d_flag for _, _, _, d_flag in collected]
    for j in range(1, len(collected)):
        if dirty_flags[j]:
            for i in range(max(0, j - 6), j):
                collected[i] = (collected[i][0], collected[i][1], collected[i][2], True)

    # 基于近期连续归档计算热榜话题寿命（仅对变动期重算）
    for i, (_, payload, _, dirty) in enumerate(collected):
        if not dirty:
            continue
        hb_list = payload.get("hotboard") or []
        if not hb_list:
            continue
        for item in hb_list:
            streak = 1
            for j in range(i + 1, min(len(collected), i + 7)):
                prev_hb = collected[j][1].get("hotboard") or []
                if not prev_hb:
                    break
                if any(hb_is_same_day_topic(item, p) for p in prev_hb):
                    streak += 1
                else:
                    break
            if streak > 1:
                item["streak_days"] = streak

    index: list[dict] = []
    kept: set[str] = set()
    new_cache_days: dict = {}
    for d, payload, sig, dirty in collected:
        target = out_dir / f"{d}.js"
        if dirty or not target.exists():
            js_body = f'window.__receiveIssue && window.__receiveIssue("{d}", {js_safe_json(payload)});\n'
            target.write_text(js_body, encoding="utf-8", newline="")
        kept.add(f"{d}.js")
        if d != current_date and sig:
            new_cache_days[d] = {"sig": sig, "payload": payload}
        index.append({
            "date": d,
            "weekday": weekday_cn(d),
            "hb": len(payload.get("hotboard") or []),
            "xhs": len(payload.get("xhs") or []),
            "bili": len(payload.get("bili") or []),
            "dm": int(payload.get("dm_total") or 0),
            "gh": len(payload.get("github") or []),
            "gh_adult": sum(1 for e in (payload.get("github") or []) if e.get("is_adult")),
        })

    if cache_path:
        cache_dirty = (
            (not cache_meta_ok)
            or any(dirty for d, _, _, dirty in collected if d != current_date)
            or set(new_cache_days.keys()) != set(cache.keys())
        )
        if cache_dirty:
            try:
                tmp_cache = cache_path.with_suffix(".json.tmp")
                tmp_cache.write_text(
                    json.dumps({"_v": 2, "_zh": zh_hash, "days": new_cache_days}, ensure_ascii=False),
                    encoding="utf-8",
                )
                tmp_cache.replace(cache_path)
            except Exception:
                pass

    for stale in out_dir.glob("*.js"):
        if stale.name not in kept:
            stale.unlink(missing_ok=True)
    return index


def build_daily_data_js(
    data: dict,
    zh: dict,
    date_str: str,
    prev_html: str = "",
    archive_index: list[dict] | None = None,
) -> str:
    """严格基于当日磁盘日报构建数据载荷，不继承旧页面残留板块。"""
    out = build_issue_payload(data, zh, date_str)
    if archive_index is not None:
        out["archive"] = archive_index
    return "window.__DAILY_DATA__ = " + js_safe_json(out) + ";"


def replace_anchor(text: str, name: str, content: str) -> str:
    pat = re.compile(r"(<!-- SYNC:%s -->\n)(.*?)(\n\s*<!-- /SYNC:%s -->)" % (name, name), re.S)
    m = pat.search(text)
    if not m:
        raise SystemExit(f"index.html 缺少锚点 SYNC:{name}，中止")
    return text[:m.start()] + m.group(1) + content + m.group(3) + text[m.end():]


def run_git(*args) -> tuple[bool, str]:
    r = subprocess.run(["git", *args], cwd=REPO, capture_output=True, encoding="utf-8", errors="replace")
    return r.returncode == 0, ((r.stdout or "") + (r.stderr or "")).strip()


def _is_transient_push_error(msg: str) -> bool:
    low = (msg or "").lower()
    return any(k in low for k in (
        "unable to access", "could not connect", "timed out", "connection reset",
        "connection closed", "ssl", "tls", "empty reply", "failed to connect",
        "http 502", "http 503", "http 504", "couldn't resolve host",
    ))


def push_with_retry(delays: tuple[int, ...] = (5, 15, 30)) -> tuple[bool, str]:
    rebased = False
    for attempt in range(len(delays) + 1):
        ok, out = run_git("push", "origin", "main")
        if ok:
            return True, out
        low = out.lower()
        if not rebased and any(k in low for k in ("non-fast-forward", "fetch first", "rejected")):
            print("远端有新提交，尝试 pull --rebase 后重试推送…", flush=True)
            rebased = True
            rok, rout = run_git("pull", "--rebase", "origin", "main")
            if not rok:
                return False, f"rebase 失败: {rout}"
            continue
        if _is_transient_push_error(out) and attempt < len(delays):
            wait_s = delays[attempt]
            print(f"git push 网络抖动，{wait_s}s 后第 {attempt + 2} 次重试: {out}", flush=True)
            time.sleep(wait_s)
            continue
        return False, out
    return False, "push retry exhausted"


def unpushed_count() -> int:
    ok, out = run_git("rev-list", "--count", "origin/main..HEAD")
    return int(out.strip()) if ok and out.strip().isdigit() else 0


def run_self_test() -> int:
    sample_xhs = (
        "评论总数: 100 (去重后入选 1 条, 最低 50 赞)\n\n"
        "#1  [120 赞]  Alice &amp; Bob  2026-12-19 10:00\n"
        "    第一行 &quot;测试&quot;\n"
        "    ↳ 笔记: 笔记名 &amp; 副标 (笔记点赞 999)\n"
        "    ↳ 链接: https://example.com/note/1\n"
    )
    xhs = parse_xhs_text(sample_xhs)
    assert xhs and xhs["total"] == 100 and xhs["entries"][0]["user"] == "Alice & Bob"
    assert '"测试"' in xhs["entries"][0]["content"]

    sample_bili = (
        "视频数: 40\n高赞标准: >= 30 赞 | 全局榜 1 条\n\n"
        "#1  [888 赞]  Tester  2026-12-19 11:00\n"
        "    好看 &amp; 实用\n"
        "    ↳ 视频: 《测试视频》 播放12,345\n"
        "    ↳ 链接: https://www.bilibili.com/video/BV1test\n"
    )
    bc = parse_bili_comments_text(sample_bili)
    assert bc and bc["videos"] == 40 and bc["entries"][0]["view"] == 12345

    sample_dm = (
        "视频数: 40 | 弹幕总数: 10,000\n\n"
        "【全局热门弹幕 TOP】\n"
        "#1  [320 次]  前方高能 &amp; 帅\n\n"
        "【B站实时热搜 TOP】\n"
        "#1  测试热搜词 | https://search.bilibili.com/all?keyword=test\n\n"
        "------------------------------------------------------------\n"
        "《测试热门视频》\n"
        "UP: 测试UP | 播放 123456 | 弹幕总量 789 | 采集到 500 条\n"
        "链接: https://www.bilibili.com/video/BV1demo  (来源: 热门)\n"
        "    [320 次]  前方高能 &amp; 帅\n"
    )
    dm = parse_danmaku_text(sample_dm)
    assert dm and dm["total"] == 10000 and dm["entries"][0]["text"] == "前方高能 & 帅"
    assert dm["entries"][0]["top_url"] == "https://www.bilibili.com/video/BV1demo"
    assert dm["entries"][0]["top_share"] == 100 and dm["entries"][0]["video_count"] == 1
    assert len(dm["hot_videos"]) == 1 and dm["hot_videos"][0]["view"] == 123456
    assert len(dm["hot_searches"]) == 1 and dm["hot_searches"][0]["title"] == "测试热搜词"
    assert compute_suspect_flag(2500, 6, "—", "Start free: https://dchai.in/x", "") == "低 Fork 慎辨"
    assert compute_suspect_flag(400, 2, "—", "Try it: https://dchai.in/x", "") == "疑似导流"
    assert compute_suspect_flag(8600, 970, "Python", "Local Ollama tool", "") == ""
    assert compute_hb_signal_tag("SpaceX一员工病痛中轻生") == "公共议题"
    assert compute_hb_signal_tag("查看你的抖音2026年度回忆") == "平台活动"
    assert compute_hb_signal_tag("紫色大丽花小分队花式安利") == "娱乐营销"
    assert compute_hb_signal_tag("在编教师直播间大肆宣扬教师身份") == ""
    assert compute_hb_signal_tag("普通生活分享") == ""
    assert not hb_is_same_day_topic(
        {"title": "微光原创寓言·古埃及系列｜替法老疼的人", "sources": [{"url": "https://www.bilibili.com/video/BV1LmSNzJEdQ"}]},
        {"title": "微光原创寓言·古埃及系列｜学舌", "sources": [{"url": "https://www.bilibili.com/video/BV1other123"}]},
    )

    sample_gh = """============================================================
项目数: 2 | 候选池: 10
============================================================

#1  a/b
    今日 +1,200 星 | 总星 5,000 | Fork 300 | C++
    赛道: 开发 · 底层
    发现: 今日热榜, 7天新锐, Hacker News
    建库: 2026-12-16 | 活跃: 2026-12-19 | 协议: MIT
    动态: 新入榜 | 较前日+400★ | 连续2天 | 跃升↑5
    标签: ai, cli
    HN: 673|178|https://news.ycombinator.com/item?id=123
    简介: Hello &amp; </script> {}; world
    主页: https://example.com
    链接: https://github.com/a/b

#2  c/d
    日均 +12 星 | 总星 0 | Fork 0
    赛道: 效率 · 桌面
    发现: HelloGitHub精选
    建库: 2026-11-27
    看点: 拖一下就能转换格式
    特征: 中文支持 | 7日+84星 | HG评分:10.0 | HelloGitHub第128期 | HG赞:18
    曲线: 100,120,140,160,180
    简介: HelloGitHub 完整中文解读，不会在句中截断
    预览: https://img.hellogithub.com/i/demo.png
    链接: https://github.com/c/d
"""
    gh = parse_github_text(sample_gh)
    assert gh and gh["count"] == 2 and len(gh["entries"]) == 2
    assert gh["entries"][0]["is_new_entry"] and gh["entries"][0]["star_delta"] == 400 and gh["entries"][0]["rank_delta"] == 5
    assert gh["entries"][1]["hg_spark"] == [100, 120, 140, 160, 180] and gh["entries"][1]["title_zh"] == "拖一下就能转换格式"
    assert "</script>" in gh["entries"][0]["desc"] and "&amp;" not in gh["entries"][0]["desc"]

    hero = build_hero_v2({"bili_comments": bc, "github": gh}, "2026-12-19")
    assert "c/d" in hero and "lead-section" in hero
    hero_cmt = build_hero_v2({"bili_comments": bc}, "2026-12-19")
    assert "Tester" in hero_cmt and "lead-section" in hero_cmt

    js_line = build_daily_data_js({"github": gh}, {}, "2026-12-19", "")
    assert "</script>" not in js_line and r"<\/script>" in js_line
    wrapped = f"<!-- SYNC:DATA -->\n<script id=\"daily-data\">\n{js_line}\n</script>\n<!-- /SYNC:DATA -->\n<script>var x = {{a: 1}};</script>"
    # 无论同日或跨日，均严格以磁盘当日日报为准，绝不泄漏旧页面残留字段
    js_same = build_daily_data_js({}, {}, "2026-12-19", wrapped)
    parsed_same = json.loads(js_same.split("=", 1)[1].rstrip(";").replace(r"<\/", "</"))
    assert "github" not in parsed_same and "gh_count" not in parsed_same
    js_next = build_daily_data_js({}, {}, "2026-12-20", wrapped)
    parsed_next = json.loads(js_next.split("=", 1)[1].rstrip(";").replace(r"<\/", "</"))
    assert "github" not in parsed_next and "gh_count" not in parsed_next

    # 验证小红书陈旧 jsonl 拒绝复用护栏
    import mc_comment_filter as mcf
    with tempfile.TemporaryDirectory() as td:
        d = Path(td)
        (d / "search_comments_2026-11-14.jsonl").write_text("{}\n", encoding="utf-8")
        assert mcf.resolve_comments_path(None, "2026-12-19", False, d) is None
        assert mcf.resolve_comments_path(None, "2026-12-19", True, d) is not None

    sample_hb = (
        "平台数: 4 (B站, 抖音, 微博, 知乎) | 原始条目: 85 | 去重后: 78 | 合并重复: 7 | 生成时间: 2026-12-25 18:00:00\n\n"
        "#1  [100.0 分]  [文娱影视] [跨平台共热]  后会友期大结局\n"
        "    摘要: 两平台共同讨论\n"
        "    ↳ 来源: 微博 #1 (热榜 #1) | https://s.weibo.com/weibo?q=test\n"
        "    ↳ 来源: 知乎 #3 (311 万热度) | https://www.zhihu.com/question/123\n"
    )
    hb = parse_hotboard_text(sample_hb)
    assert hb and hb["dedup_count"] == 78 and hb["merged_dups"] == 7
    assert hb["entries"][0]["cross_platform"] and len(hb["entries"][0]["sources"]) == 2
    assert hb["entries"][0]["sources"][1]["platform"] == "知乎"

    # 回归测试：无 GitHub 时 build_hero_v2 搭配 hotboard 不得抛出 NameError，且成人/无审查项不进入封面
    hero_no_gh = build_hero_v2({"hotboard": hb, "bili_comments": bc}, "2026-12-26")
    assert "Tester" in hero_no_gh
    hero_hb_only = build_hero_v2({"hotboard": hb}, "2026-12-26")
    assert "后会友期大结局" in hero_hb_only
    adult_gh = {"count": 1, "entries": [dict(gh["entries"][0], repo="x/uncensored-demo", is_adult=True, desc="Uncensored AI (18+)")]}
    hero_adult_skip = build_hero_v2({"hotboard": hb, "github": adult_gh}, "2026-12-26")
    assert "uncensored-demo" not in hero_adult_skip and "后会友期大结局" in hero_adult_skip
    assert not ADULT_UNCENSORED_RE.search("patch-gg/pixelfx JavaScript pixel library")
    assert ADULT_UNCENSORED_RE.search("cvhris144/uncensored-ai-photo-video-generators adults (18+)")
    assert _is_transient_push_error("fatal: unable to access 'https://github.com/x/y.git/': Failed to connect")
    assert not _is_transient_push_error("remote: Permission denied")

    # 验证往期归档导出与过期清理
    with tempfile.TemporaryDirectory() as td:
        base = Path(td)
        data_root = base / "data"
        (data_root / "2026-12-18").mkdir(parents=True)
        (data_root / "2026-12-18" / REPORTS["github"]).write_text(sample_gh, encoding="utf-8")
        (data_root / "2026-12-17").mkdir(parents=True)  # 空目录应跳过
        out_issues = base / "issues"
        out_issues.mkdir()
        (out_issues / "2020-01-01.js").write_text("// stale", encoding="utf-8")
        cur_payload = build_issue_payload({"bili_comments": bc, "github": gh}, {}, "2026-12-19")
        arch_idx = export_archive_issues(data_root, out_issues, {}, "2026-12-19", cur_payload, max_days=2)
        assert [x["date"] for x in arch_idx] == ["2026-12-19", "2026-12-18"]
        assert not (out_issues / "2020-01-01.js").exists()
        exported_18 = (out_issues / "2026-12-18.js").read_text(encoding="utf-8")
        assert '__receiveIssue("2026-12-18"' in exported_18 and "</script>" not in exported_18 and r"<\/script>" in exported_18

    print("self-test passed")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="日报自动同步 GitHub 并更新 Pages")
    ap.add_argument("--date", default=datetime.now().strftime("%Y-%m-%d"))
    ap.add_argument("--dry-run", action="store_true", help="只打印将要做的改动")
    ap.add_argument("--no-push", action="store_true", help="只更新本地页面与数据，不执行 git commit/push")
    ap.add_argument("--self-test", action="store_true", help="运行全套解析与防错回归自检")
    args = ap.parse_args()

    if args.self_test:
        return run_self_test()

    daily_dir = ROOT / "daily" / args.date
    data = parse_day_reports(daily_dir)

    missing = [REPORTS[k] for k, v in data.items() if v is None]
    xhs_only = set(missing) <= {REPORTS["xhs_classic"], REPORTS["xhs_today"]}
    if missing:
        if xhs_only:
            print(f"提示: 小红书已按默认免登录模式留空（{', '.join(missing)}）")
        else:
            print(f"警告: 缺少/无法解析 {len(missing)} 份日报: {', '.join(missing)}（对应板块留空）")

    idx_path = REPO / "index.html"
    text = idx_path.read_text(encoding="utf-8")
    wd = weekday_cn(args.date)
    text = re.sub(r"数据日期 \d{4}-\d{2}-\d{2}(?:\s+星期[一二三四五六日])?",
                  f"数据日期 {args.date}" + (f" {wd}" if wd else ""), text)

    zh_path = ROOT / "gh_desc_zh.json"
    zh = json.loads(zh_path.read_text(encoding="utf-8")) if zh_path.exists() else {}

    repo_data = REPO / "data" / args.date
    issues_dir = REPO / "assets" / "issues"
    archive_index: list[dict] | None = None
    cur_payload: dict | None = None
    if not args.dry_run and "<!-- SYNC:DATA -->" in text:
        cur_payload = build_issue_payload(data, zh, args.date)
        archive_index = export_archive_issues(REPO / "data", issues_dir, zh, args.date, cur_payload, ARCHIVE_MAX_DAYS, ARCHIVE_CACHE_PATH)

    if "<!-- SYNC:DATA -->" in text:
        if cur_payload is not None and archive_index is not None:
            merged = dict(cur_payload, archive=archive_index)
            js_line = "window.__DAILY_DATA__ = " + js_safe_json(merged) + ";"
        else:
            js_line = build_daily_data_js(data, zh, args.date, text, archive_index)
        data_js = '<script id="daily-data">\n' + js_line + "\n</script>"
        text = replace_anchor(text, "DATA", data_js)

    if "<!-- SYNC:HERO -->" in text and (data["github"] or data["xhs_classic"] or data["bili_comments"] or data["hotboard"]):
        try:
            text = replace_anchor(text, "HERO", build_hero_v2(data, args.date))
        except ValueError:
            pass

    parts = []
    if data["hotboard"]:
        parts.append(f"全网热点 {data['hotboard']['dedup_count']} 条(合并{data['hotboard']['merged_dups']}组)")
    if data["xhs_classic"]:
        parts.append(f"小红书经典 {data['xhs_classic']['selected']} 条")
    if data["xhs_today"]:
        parts.append(f"今日最新 {data['xhs_today']['selected']} 条")
    if data["bili_comments"]:
        parts.append(f"B站高赞 {data['bili_comments']['selected']} 条")
    if data["danmaku"]:
        parts.append(f"弹幕 {data['danmaku']['total']:,} 条")
    if data["github"]:
        gh_main = sum(1 for e in data["github"]["entries"] if not e.get("is_adult"))
        gh_adult = sum(1 for e in data["github"]["entries"] if e.get("is_adult"))
        parts.append(f"GitHub {gh_main} 项目" + (f"(另18+/无审查 {gh_adult})" if gh_adult else ""))
    if archive_index is not None:
        parts.append(f"归档 {len(archive_index)} 期")
    summary = " / ".join(parts) if parts else "无新数据"
    print(f"[{args.date}] 同步内容: {summary}")

    if args.dry_run:
        print("dry-run 模式：不写文件、不提交、不推送")
        return 0

    idx_path.write_text(text, encoding="utf-8", newline="")

    repo_data.mkdir(parents=True, exist_ok=True)
    for fname in REPORTS.values():
        src = daily_dir / fname
        if src.exists():
            shutil.copy2(src, repo_data / fname)
    for s in SCRIPTS:
        src = ROOT / s
        if src.exists():
            shutil.copy2(src, REPO / s)

    if SITE_MIRROR.exists():
        (SITE_MIRROR / "hot-comments-site.html").write_text(text, encoding="utf-8", newline="")
        (SITE_MIRROR / "assets").mkdir(exist_ok=True)
        for af in ASSET_FILES:
            src_a = REPO / "assets" / af
            if src_a.exists():
                shutil.copy2(src_a, SITE_MIRROR / "assets" / af)
        mirror_issues = SITE_MIRROR / "assets" / "issues"
        if issues_dir.exists():
            if mirror_issues.exists():
                shutil.rmtree(mirror_issues)
            shutil.copytree(issues_dir, mirror_issues)

    if args.no_push:
        print("no-push 模式：已写入本地文件，跳过 git commit/push")
        return 0

    stage_targets = [
        "index.html", "README.md", ".nojekyll", "assets", "data", *SCRIPTS,
    ]
    existing_targets = [t for t in stage_targets if (REPO / t).exists()]
    ok, out = run_git("add", "-A", "--", *existing_targets)
    if not ok:
        print(f"git add 失败: {out}")
        return 1
    ok, status = run_git("status", "--porcelain")
    if not status.strip():
        pending = unpushed_count()
        if pending > 0:
            print(f"无新改动，但检测到 {pending} 个未推送提交，执行补推…", flush=True)
            ok, out = push_with_retry()
            if not ok:
                print(f"git push 失败: {out}")
                return 1
            print(f"已补推 {pending} 个提交（GitHub Actions 将自动部署 Pages）")
            return 0
        print("仓库无变化，无需提交")
        return 0
    msg = f"数据: {args.date} 日报自动同步（{summary}）"
    ok, out = run_git("commit", "-m", msg)
    if not ok:
        print(f"git commit 失败: {out}")
        return 1
    ok, out = push_with_retry()
    if not ok:
        print(f"git push 失败: {out}")
        return 1
    print(f"已推送: {msg}（GitHub Actions 将自动部署 Pages）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
