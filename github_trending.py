# -*- coding: utf-8 -*-
"""GitHub 深度多源项目发掘：
1. GitHub Trending（多语言今日榜 + 本周总榜，防短时刷榜漏网）
2. GitHub Search 细分赛道（7天新锐 / 14天潜质 / 30天黑马 / CLI / 自托管 / 游戏硬件 / 近期飙升）
3. HelloGitHub 全链路三层直采（官网精选+全量 Detail API 未截断解读 / 最新月刊 JSON 全辑 / 仓库每日推荐 Issue）
4. Hacker News 极客开源雷达（hn.algolia.com 高热 GitHub 讨论帖）

兼容有/无 gh CLI token 场景：有 token 时全量补全建库日期、许可证、主页、主题与健康信号；无 token 时安全降级。
"""

import argparse
from concurrent.futures import ThreadPoolExecutor
import html as html_lib
import json
import re
import shutil
import subprocess
import sys
from datetime import date, datetime, timedelta
from pathlib import Path

import httpx

try:
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Windows NT 6.1; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Accept": "text/html,application/json",
}

TRENDING_URL = "https://github.com/trending"
SEARCH_API_URL = "https://api.github.com/search/repositories"
HG_LIST_URL = "https://api.hellogithub.com/v1/"
HG_DETAIL_URL = "https://api.hellogithub.com/v1/repository/detail/{rid}"
HG_PERIODICAL_URL = "https://api.hellogithub.com/v1/periodical/"
HG_VOLUME_URL = "https://api.hellogithub.com/v1/periodical/volume/"
HG_RAW_MD_URL = "https://raw.githubusercontent.com/521xueweihan/HelloGitHub/master/content/HelloGitHub{num}.md"
HG_ISSUES_URL = "https://api.github.com/repos/521xueweihan/HelloGitHub/issues"
HG_IMG_HOST = "https://img.hellogithub.com"
HN_SEARCH_URL = "https://hn.algolia.com/api/v1/search_by_date"

DEFAULT_TRENDING_LANGS = ["", "python", "typescript", "rust", "go", "c++"]
LANG_DISPLAY = {"": "总榜", "python": "Python", "typescript": "TypeScript", "rust": "Rust", "go": "Go", "c++": "C++"}

NSFW_RE = re.compile(r"\b(hentai|porn|nsfw|onlyfans|nude|xxx|sex|erotic|jav)\b", re.I)
LOW_SIGNAL_RE = re.compile(r"(unlock\s+101%|100%\s+of\s+gpt|free\s+nitro|crack\s+key)", re.I)
CJK_RE = re.compile(r"[\u4e00-\u9fff]")


def parse_int(s: str) -> int:
    s = str(s).strip().replace(",", "")
    return int(s) if s.isdigit() else 0


def clean_text(raw: str) -> str:
    txt = html_lib.unescape(re.sub(r"<[^>]+>", "", raw or ""))
    return re.sub(r"\s+", " ", txt).strip()


def normalize_hg_img(path: str) -> str:
    p = (path or "").strip()
    if not p:
        return ""
    if p.startswith("http"):
        return p
    return HG_IMG_HOST + (p if p.startswith("/") else "/" + p)


def gh_token() -> str:
    gh = shutil.which("gh") or r"C:\Program Files\GitHub CLI\gh.exe"
    if not Path(gh).exists():
        return ""
    try:
        r = subprocess.run([gh, "auth", "token"], capture_output=True, text=True, timeout=5)
        return r.stdout.strip() if r.returncode == 0 else ""
    except Exception:
        return ""


def is_noise_repo(item: dict) -> bool:
    """过滤明显色情擦边、空描述占位或纯标题党营销仓（保留有 HG/HN 背书的项目）。"""
    blob = f"{item.get('full_name', '')} {item.get('desc', '')} {' '.join(item.get('topics', []))}"
    if NSFW_RE.search(blob):
        return True
    has_editorial = any(b in ("HelloGitHub精选", "HelloGitHub月刊", "HelloGitHub投稿", "Hacker News") for b in item.get("buckets", []))
    if has_editorial:
        return False
    if LOW_SIGNAL_RE.search(blob):
        return True
    if not item.get("desc") and item.get("total_stars", 0) < 5000:
        return True
    return False


def clean_md(raw: str) -> str:
    txt = clean_text(raw)
    txt = re.sub(r"\*\*([^*]+)\*\*", r"\1", txt)
    txt = re.sub(r"`([^`]+)`", r"\1", txt)
    return txt.strip()


def infer_category(item: dict) -> str:
    """参考 HelloGitHub 类目与话题，将项目归入 6 大清晰赛道。"""
    raw_topics = [t.lower() for t in item.get("topics", [])]
    blob = f"{item.get('full_name', '')} {item.get('title_zh', '')} {item.get('desc', '')} {' '.join(raw_topics)}".lower()
    lang = (item.get("language") or "").lower()

    if any(k in blob for k in ["教程", "开源书籍", "面试", "雅思", "指南", "word-atlas"]) or any(
        re.search(p, blob) for p in [r"\b(cookbook|interview|roadmap|curriculum|textbook|study-guide|howtolivebetter)\b", r"\bawesome-"]
    ):
        return "教程 · 指南"
    if any(k in blob for k in ["截图", "录屏", "桌面应用", "转换器", "远程连接", "打印机", "健身", "监控", "灵动岛", "编辑器", "汉化", "互联工具", "桌面工具", "效率工具"]) or any(
        re.search(p, blob) for p in [r"\b(self-hosted|markdown|notepad|screenshot|ocr|converter|clipboard|ssh|browser|launcher|fitness|calendar|music)\b"]
    ):
        return "效率 · 桌面"
    if any(re.search(p, blob) for p in [
        r"\b(esp32|stm32|arduino|pcb|kicad|lidar|sdr|lte|modem|hardware|robot|drone|bluetooth|cell|sensor|accelerometer|gyroscope)\b",
        r"\b(game|gamedev|godot|unity|unreal|emulator|xbox|pixel-art|shader|3d|blender|cad|opengl|vulkan|simulat\w*)\b",
    ]) or any(k in blob for k in ["光盘", "天文", "电路", "无人机", "机器人", "游戏", "发声", "合成器"]):
        return "硬件 · 极客"
    if any(re.search(p, blob) for p in [
        r"\b(webgpu|webgl|canvas|svg|css|animation|ui-library|framer-motion|motion-design|chart|diagram|3d-character)\b",
    ]) or any(k in blob for k in ["组件库", "海面", "视觉", "字体", "图标", "网页特效"]):
        return "前端 · 创意"
    if any(re.search(p, blob) for p in [
        r"\b(zero-day|0day|exploit|vulnerability|security|pentest|reverse-engineer|kernel|driver|compiler|database|sqlite|wireshark|compression|interpreter|runtime|benchmark)\b",
    ]) or any(k in blob for k in ["抓包", "协议分析", "刷机"]):
        return "开发 · 底层"
    if any(re.search(p, blob) for p in [
        r"\b(ai|llm|agent|agents|agentic|mcp|rag|vllm|ollama|gguf|cuda|transformer|diffusion|comfyui|openai|claude|codex|gemini|deepseek|reinforcement|rl|evals)\b",
    ]) or any(k in blob for k in ["大模型", "强化学习", "智能体", "ai 编程", "ai 绘图", "语音控"]):
        return "AI · Agent"
    if lang in ("c", "rust", "go", "c++", "assembly", "zig"):
        return "开发 · 底层"
    return "效率 · 桌面"


def new_repo_record(**kwargs) -> dict:
    base = {
        "full_name": "",
        "url": "",
        "title_zh": "",
        "desc": "",
        "highlights": "",
        "desc_zh_curated": False,
        "language": "",
        "total_stars": 0,
        "stars_today": 0,
        "stars_avg": 0,
        "hg_7d": 0,
        "forks": 0,
        "created_at": "",
        "pushed_at": "",
        "license": "",
        "homepage": "",
        "image_url": "",
        "has_chinese": False,
        "hg_vol": 0,
        "hg_score": "",
        "hg_votes": 0,
        "hn_points": 0,
        "hn_comments": 0,
        "hn_url": "",
        "topics": [],
        "buckets": [],
        "sources": [],
    }
    base.update(kwargs)
    if base["desc"] and CJK_RE.search(base["desc"]):
        base["has_chinese"] = True
    return base


def fetch_trending(client: httpx.Client, since: str, language: str) -> list[dict]:
    url = f"{TRENDING_URL}/{language}" if language else TRENDING_URL
    r = client.get(url, params={"since": since})
    r.raise_for_status()
    page = r.text

    bucket = "本周热榜" if since == "weekly" else "今日热榜"
    repos = []
    for b in re.split(r'<article class="Box-row', page)[1:]:
        m = (re.search(r'href="/([^"]+)"/?\s*[^>]*class="Link', b)
             or re.search(r'href="/([^"]+)"[^>]*>\s*<svg', b)
             or re.search(r'<h2[^>]*>.*?href="/([^"]+)"', b, re.S))
        if not m:
            continue
        full_name = m.group(1).strip().strip("/")
        if full_name.count("/") != 1:
            continue

        d = re.search(r'<p class="col-9[^"]*">\s*(.*?)\s*</p>', b, re.S)
        desc = clean_text(d.group(1)) if d else ""

        lang = re.search(r'itemprop="programmingLanguage">([^<]+)<', b)
        lang_text = clean_text(lang.group(1)) if lang else ""

        stars = re.search(r'/stargazers"[^>]*>.*?</svg>\s*([\d,]+)', b, re.S)
        total_stars = parse_int(stars.group(1)) if stars else 0

        today_m = re.search(r'([\d,]+)\s*stars\s+(?:today|this week|this month)', b)
        stars_period = parse_int(today_m.group(1)) if today_m else 0
        stars_daily = stars_period if since == "daily" else (max(1, round(stars_period / 7)) if since == "weekly" and stars_period else 0)

        forks = re.search(r'/forks"[^>]*>.*?</svg>\s*([\d,]+)', b, re.S)
        total_forks = parse_int(forks.group(1)) if forks else 0

        repos.append(new_repo_record(
            full_name=full_name,
            url=f"https://github.com/{full_name}",
            desc=desc,
            language=lang_text,
            total_stars=total_stars,
            stars_today=stars_daily if since == "daily" else 0,
            stars_avg=stars_daily,
            forks=total_forks,
            buckets=[bucket],
            sources=[f"Trending({'周' if since == 'weekly' else '日'})·{LANG_DISPLAY.get(language, language)}"],
        ))
    return repos


def fetch_search_bucket(client: httpx.Client, api_headers: dict, bucket: str, query: str, per_page: int, today: date) -> list[dict]:
    r = client.get(SEARCH_API_URL, params={"q": query, "sort": "stars", "order": "desc", "per_page": per_page}, headers=api_headers)
    r.raise_for_status()
    out = []
    for it in r.json().get("items", []):
        created = (it.get("created_at") or "")[:10]
        pushed = (it.get("pushed_at") or "")[:10]
        stars = int(it.get("stargazers_count") or 0)
        age_days = 1
        if created:
            try:
                age_days = max(1, (today - date.fromisoformat(created)).days)
            except ValueError:
                age_days = 1
        lic = (it.get("license") or {}).get("spdx_id") or ""
        if lic == "NOASSERTION":
            lic = ""
        hp = (it.get("homepage") or "").strip()
        if hp and not hp.startswith("http"):
            hp = ""
        desc = clean_text(it.get("description") or "")
        out.append(new_repo_record(
            full_name=it["full_name"],
            url=it["html_url"],
            desc=desc,
            language=it.get("language") or "",
            total_stars=stars,
            stars_avg=max(1, round(stars / age_days)),
            forks=int(it.get("forks_count") or 0),
            created_at=created,
            pushed_at=pushed,
            license=lic,
            homepage=hp,
            topics=[t for t in (it.get("topics") or [])[:5] if t],
            buckets=[bucket],
            sources=[bucket],
        ))
    return out


def fetch_hellogithub_featured(client: httpx.Client) -> list[dict]:
    """拉取 HelloGitHub 官网首页精选（Page 1-2）与最新入库，并并发请求 Detail API 获取未截断完整解读与截图。"""
    stubs: dict[str, dict] = {}
    for sort_by, pages in (("featured", (1, 2)), ("all", (1,))):
        for page in pages:
            try:
                r = client.get(HG_LIST_URL, params={"sort_by": sort_by, "page": page})
                r.raise_for_status()
                for it in r.json().get("data", []):
                    slug = (it.get("full_name") or "").strip("/")
                    rid = it.get("item_id") or ""
                    if slug.count("/") != 1 or not rid:
                        continue
                    k = slug.lower()
                    if k not in stubs:
                        stubs[k] = {"stub": it, "sort_by": sort_by}
            except Exception as e:
                print(f"警告: HelloGitHub {sort_by} p{page} 抓取失败: {e}")

    stub_list = list(stubs.values())[:42]

    def fetch_detail(entry: dict) -> dict | None:
        it = entry["stub"]
        rid = it["item_id"]
        slug = it["full_name"].strip("/")
        detail = {}
        try:
            rd = httpx.get(HG_DETAIL_URL.format(rid=rid), headers={"User-Agent": HEADERS["User-Agent"]}, timeout=10)
            if rd.status_code == 200:
                detail = rd.json().get("data") or {}
        except Exception:
            detail = {}

        src = detail if detail else it
        title_zh = clean_text(src.get("title") or it.get("title") or "")
        summary = clean_text(src.get("summary") or it.get("summary") or "")
        desc = summary or title_zh
        lang = src.get("primary_lang") or it.get("primary_lang") or ""
        if lang == "Other":
            lang = ""

        stars = int(detail.get("stars") or 0)
        forks = int(detail.get("forks") or 0)
        created = (detail.get("repo_created_at") or "")[:10]
        pushed = (detail.get("updated_at") or "")[:10]
        sh = detail.get("star_history") or {}
        hg_7d = int(sh.get("increment") or 0) if isinstance(sh, dict) else 0
        tags = [t.get("name") for t in (detail.get("tags") or []) if isinstance(t, dict) and t.get("name")]
        hp = (detail.get("online") or detail.get("homepage") or detail.get("document") or "").strip()
        if hp and not hp.startswith("http"):
            hp = ""
        lic = detail.get("license_spdx_id") or detail.get("license") or ""
        if lic == "NOASSERTION":
            lic = ""

        return new_repo_record(
            full_name=slug,
            url=f"https://github.com/{slug}",
            title_zh=title_zh,
            desc=desc,
            desc_zh_curated=True,
            language=lang,
            total_stars=stars,
            stars_avg=max(1, round(hg_7d / 7)) if hg_7d > 0 else 0,
            hg_7d=hg_7d,
            forks=forks,
            created_at=created,
            pushed_at=pushed,
            license=lic,
            homepage=hp,
            image_url=normalize_hg_img(detail.get("image_path") or ""),
            has_chinese=bool(detail.get("has_chinese")) or bool(CJK_RE.search(desc)),
            hg_score=str(detail.get("score_str") or ""),
            hg_votes=int(detail.get("votes") or 0),
            topics=(tags or ["精选"])[:4],
            buckets=["HelloGitHub精选"],
            sources=["HelloGitHub官网精选" if entry["sort_by"] == "featured" else "HelloGitHub最新收录"],
        )

    out = []
    with ThreadPoolExecutor(max_workers=6) as pool:
        for rec in pool.map(fetch_detail, stub_list):
            if rec:
                out.append(rec)
    return out


def fetch_hellogithub_periodical(client: httpx.Client) -> list[dict]:
    """拉取最新一期 HelloGitHub 月刊全部精选项目（Structured JSON，失败则降级到 Raw Markdown）。"""
    out: list[dict] = []
    vol_num = 0
    try:
        r_per = client.get(HG_PERIODICAL_URL)
        r_per.raise_for_status()
        vols = r_per.json().get("volumes") or []
        if vols:
            vol_num = int(vols[0]["num"])
    except Exception as e:
        print(f"警告: HelloGitHub 月刊目录获取失败: {e}")
        return out

    if not vol_num:
        return out

    try:
        r_vol = client.get(HG_VOLUME_URL, params={"num": vol_num})
        r_vol.raise_for_status()
        cats = r_vol.json().get("data") or []
        for cat in cats:
            cat_name = (cat.get("category_name") or "").replace("项目", "").strip()
            for it in cat.get("items") or []:
                slug = (it.get("full_name") or "").strip("/")
                if slug.count("/") != 1:
                    continue
                full_desc = clean_text(it.get("description") or "")
                # 月刊条目通常以「一句钩子。正文…」开头，拆出 title_zh 让展示更像杂志卡片
                title_zh, body_desc = "", full_desc
                split_m = re.match(r"^([^。！？]{4,30})[。！？]\s*(.+)$", full_desc)
                if split_m:
                    title_zh, body_desc = split_m.group(1).strip(), split_m.group(2).strip()
                lang = cat_name if cat_name and cat_name not in ("其它", "人工智能", "开源书籍", "Skills") else ""
                out.append(new_repo_record(
                    full_name=slug,
                    url=f"https://github.com/{slug}",
                    title_zh=title_zh,
                    desc=body_desc or full_desc,
                    desc_zh_curated=True,
                    language=lang,
                    total_stars=int(it.get("stars") or 0),
                    forks=int(it.get("forks") or 0),
                    image_url=normalize_hg_img(it.get("image_path") or ""),
                    has_chinese=True,
                    hg_vol=vol_num,
                    hg_votes=int(it.get("vote_total") or 0),
                    topics=[f"第{vol_num}期"] + ([cat_name] if cat_name else []),
                    buckets=["HelloGitHub月刊"],
                    sources=[f"HelloGitHub第{vol_num}期"],
                ))
        if out:
            return out
    except Exception as e:
        print(f"警告: HelloGitHub 第{vol_num}期 JSON 抓取失败，尝试 MD 降级: {e}")

    # Fallback: Raw Markdown
    try:
        r_md = client.get(HG_RAW_MD_URL.format(num=vol_num))
        r_md.raise_for_status()
        cur_cat = ""
        for line in r_md.text.splitlines():
            s = line.strip()
            hm = re.match(r"^###\s+(.+)$", s)
            if hm:
                cur_cat = hm.group(1).replace("项目", "").strip()
                continue
            m = re.match(r"^\d+[、.]\s*\[([^\]]+)\]\(([^)]+)\)[：:]\s*(.+)$", s)
            if not m:
                continue
            raw_url = m.group(2)
            tm = re.search(r"target=(https?://github\.com/[^&\s)]+)", raw_url)
            gh_url = tm.group(1) if tm else (raw_url if "github.com/" in raw_url else "")
            if not gh_url:
                continue
            slug = gh_url.split("github.com/", 1)[1].strip("/").split("?")[0]
            if slug.count("/") != 1:
                continue
            desc = re.sub(r"\s*来自\s*\[[^\]]+\]\([^)]+\)\s*的分享\s*$", "", m.group(3)).strip()
            lang = cur_cat if cur_cat and cur_cat not in ("其它", "人工智能", "开源书籍", "Skills") else ""
            out.append(new_repo_record(
                full_name=slug,
                url=f"https://github.com/{slug}",
                desc=clean_text(desc),
                desc_zh_curated=True,
                language=lang,
                has_chinese=True,
                hg_vol=vol_num,
                topics=[f"第{vol_num}期"] + ([cur_cat] if cur_cat else []),
                buckets=["HelloGitHub月刊"],
                sources=[f"HelloGitHub第{vol_num}期"],
            ))
    except Exception as e:
        print(f"警告: HelloGitHub 第{vol_num}期 MD 降级也失败: {e}")
    return out


def fetch_hellogithub_issues(client: httpx.Client, api_headers: dict) -> list[dict]:
    """拉取 521xueweihan/HelloGitHub 最新每日推荐/自荐 Issue，捕获月刊发刊空档期的新锐项目。"""
    out: list[dict] = []
    try:
        r = client.get(HG_ISSUES_URL, params={"state": "open", "per_page": 35, "sort": "created", "direction": "desc"}, headers=api_headers)
        r.raise_for_status()
        for iss in r.json():
            if iss.get("pull_request"):
                continue
            body = iss.get("body") or ""
            m_gh = re.search(r"https?://github\.com/([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)", body)
            if not m_gh:
                continue
            slug = m_gh.group(1).rstrip(").,]/")
            if slug.count("/") != 1 or slug.lower().startswith("521xueweihan/hellogithub"):
                continue

            labels = [l["name"] for l in iss.get("labels", []) if isinstance(l, dict)]
            # 抽取结构化章节
            cat_m = re.search(r"###\s*类别\s*\r?\n+([^\r\n]+)", body)
            title_m = re.search(r"###\s*项目标题\s*\r?\n+([^\r\n]+)", body)
            desc_m = re.search(r"###\s*项目描述\s*\r?\n+(.*?)(?=\r?\n###|\Z)", body, re.S)
            hl_m = re.search(r"###\s*亮点\s*\r?\n+(.*?)(?=\r?\n###|\Z)", body, re.S)

            issue_title = re.sub(r"^\[[^\]]+\]\s*", "", iss.get("title") or "").strip()
            title_zh = clean_text(title_m.group(1)) if title_m else issue_title
            desc = clean_text(desc_m.group(1)) if desc_m else issue_title
            # 去掉链接与冗长图片语法
            desc = re.sub(r"!\[[^\]]*\]\([^)]+\)", "", desc).strip()
            desc = re.sub(r"https?://\S+", "", desc).strip()

            highlights = ""
            if hl_m:
                bullets = [re.sub(r"^[-*\d.]+\s*", "", clean_md(ln)) for ln in hl_m.group(1).splitlines() if clean_text(ln)]
                bullets = [b for b in bullets if not b.startswith("!") and len(b) > 6][:2]
                if bullets:
                    highlights = "；".join(b[:110] for b in bullets)

            # 提取 Issue 中附带的截图 URL（支持 Markdown / <img>）
            img_url = ""
            img_m = re.search(r'!\[[^\]]*\]\((https?://[^)\s]+)\)|<img[^>]+src=["\'](https?://[^"\']+)["\']', body, re.I)
            if img_m:
                img_url = img_m.group(1) or img_m.group(2) or ""

            cat = clean_text(cat_m.group(1)) if cat_m else ""
            topics = ["社区投稿"] + ([cat] if cat else []) + ([lb for lb in labels if "已收录" in lb][:1])
            out.append(new_repo_record(
                full_name=slug,
                url=f"https://github.com/{slug}",
                title_zh=title_zh[:48],
                desc=desc or title_zh,
                highlights=highlights,
                desc_zh_curated=True,
                image_url=img_url,
                has_chinese=True,
                hg_votes=len(labels) + int((iss.get("reactions") or {}).get("+1", 0)) + int(iss.get("comments", 0)),
                topics=topics[:4],
                buckets=["HelloGitHub投稿"],
                sources=[f"HelloGitHub·Issue#{iss['number']}"],
            ))
    except Exception as e:
        print(f"警告: HelloGitHub Issues 抓取失败: {e}")
    return out


def fetch_hackernews(client: httpx.Client, days: int = 7) -> list[dict]:
    """拉取近 N 天 Hacker News 高分讨论的 GitHub 项目。"""
    out: list[dict] = []
    min_ts = int((datetime.now() - timedelta(days=days)).timestamp())
    try:
        r = client.get(HN_SEARCH_URL, params={
            "tags": "story",
            "restrictSearchableAttributes": "url",
            "query": "github.com",
            "numericFilters": f"points>=60,created_at_i>{min_ts}",
            "hitsPerPage": 40,
        })
        r.raise_for_status()
        seen_slugs: set[str] = set()
        for h in r.json().get("hits", []):
            u = (h.get("url") or "").strip()
            m = re.match(r"^https?://github\.com/([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)(?:/|$|\?)", u)
            if not m:
                continue
            slug = m.group(1)
            if slug.lower() in seen_slugs or "/blog" in u or "/security/advisories" in u or slug.lower().startswith("github/"):
                continue
            seen_slugs.add(slug.lower())
            hn_title = clean_text(re.sub(r"^Show HN:\s*", "", h.get("title") or ""))
            pts = int(h.get("points") or 0)
            cmts = int(h.get("num_comments") or 0)
            hn_id = h.get("objectID") or ""
            out.append(new_repo_record(
                full_name=slug,
                url=f"https://github.com/{slug}",
                desc=hn_title,
                hn_points=pts,
                hn_comments=cmts,
                hn_url=f"https://news.ycombinator.com/item?id={hn_id}" if hn_id else "",
                buckets=["Hacker News"],
                sources=[f"HN·{pts}▲"],
            ))
    except Exception as e:
        print(f"警告: Hacker News 抓取失败: {e}")
    return out


def enrich_repo_stats(items: list[dict], api_headers: dict, today: date, force_all: bool = False) -> None:
    """并发补全缺失 total_stars、created_at、pushed_at、license、homepage 与 topics 的项目。"""
    targets = [
        r for r in items
        if force_all or r["total_stars"] == 0 or not r["created_at"] or not r["pushed_at"]
    ]
    if not targets:
        return

    def fetch_one(item: dict) -> None:
        try:
            r = httpx.get(f"https://api.github.com/repos/{item['full_name']}", headers=api_headers, timeout=10)
            if r.status_code != 200:
                return
            d = r.json()
            if d.get("archived"):
                item["_archived"] = True
            stars = int(d.get("stargazers_count") or 0)
            forks = int(d.get("forks_count") or 0)
            created = (d.get("created_at") or "")[:10]
            pushed = (d.get("pushed_at") or "")[:10]
            age_days = 1
            if created:
                try:
                    age_days = max(1, (today - date.fromisoformat(created)).days)
                except ValueError:
                    age_days = 1
            if stars > item["total_stars"]:
                item["total_stars"] = stars
            if forks > item["forks"]:
                item["forks"] = forks
            if created and not item["created_at"]:
                item["created_at"] = created
            if pushed and not item["pushed_at"]:
                item["pushed_at"] = pushed
            if not item["language"] and d.get("language"):
                item["language"] = d["language"]
            lic = (d.get("license") or {}).get("spdx_id") or ""
            if lic and lic != "NOASSERTION" and not item["license"]:
                item["license"] = lic
            hp = (d.get("homepage") or "").strip()
            if hp.startswith("http") and not item["homepage"]:
                item["homepage"] = hp
            if not item["desc"] and d.get("description"):
                item["desc"] = clean_text(d["description"])
            if d.get("topics"):
                merged_topics = list(dict.fromkeys(item["topics"] + [t for t in d["topics"][:5]]))
                item["topics"] = merged_topics[:5]
            if stars > 0 and item["stars_today"] == 0 and item["stars_avg"] == 0:
                item["stars_avg"] = max(1, round(stars / age_days))
        except Exception:
            pass

    with ThreadPoolExecutor(max_workers=10) as pool:
        list(pool.map(fetch_one, targets))


def merge_repo(seen: dict[str, dict], item: dict) -> None:
    key = item["full_name"].lower()
    if key not in seen:
        seen[key] = item
        return
    cur = seen[key]
    for b in item["buckets"]:
        if b not in cur["buckets"]:
            cur["buckets"].append(b)
    for s in item["sources"]:
        if s not in cur["sources"]:
            cur["sources"].append(s)
    for num_k in ("stars_today", "total_stars", "forks", "hg_7d", "hg_vol", "hg_votes", "hn_points", "hn_comments"):
        if item.get(num_k, 0) > cur.get(num_k, 0):
            cur[num_k] = item[num_k]
    for str_k in ("created_at", "pushed_at", "license", "homepage", "image_url", "hg_score", "hn_url", "highlights", "language"):
        if not cur.get(str_k) and item.get(str_k):
            cur[str_k] = item[str_k]
    cur["has_chinese"] = cur["has_chinese"] or item["has_chinese"]
    if item["topics"]:
        cur["topics"] = list(dict.fromkeys(cur["topics"] + item["topics"]))[:5]

    # HelloGitHub 中文解读 + 短标题优先替换纯英文描述
    if item.get("desc_zh_curated"):
        if item.get("title_zh") and not cur.get("title_zh"):
            cur["title_zh"] = item["title_zh"]
        if item.get("desc") and (not cur.get("desc_zh_curated") or len(item["desc"]) > len(cur["desc"])):
            cur["desc"] = item["desc"]
            cur["desc_zh_curated"] = True
    elif not cur["desc"] and item["desc"]:
        cur["desc"] = item["desc"]

    cur["stars_avg"] = max(cur["stars_today"], cur["stars_avg"], item["stars_avg"])


def compute_heat_score(r: dict, today: date) -> float:
    """计算综合情报推荐分，兼顾多通道交叉印证、新鲜度、Star 增速与人文编辑背书。"""
    rate = r["stars_today"] or r["stars_avg"]
    age_days = 180
    if r.get("created_at"):
        try:
            age_days = max(1, (today - date.fromisoformat(r["created_at"])).days)
        except ValueError:
            age_days = 180

    fresh_bonus = 24 if age_days <= 7 else (16 if age_days <= 21 else (8 if age_days <= 45 else 0))
    multi_source_bonus = (len(r["buckets"]) - 1) * 18
    hg_bonus = 26 if any(b.startswith("HelloGitHub") for b in r["buckets"]) else 0
    hn_bonus = min(30, r["hn_points"] / 18) if r["hn_points"] else 0
    img_bonus = 6 if r.get("image_url") else 0
    rate_score = min(40, (rate ** 0.5) * 0.7) if rate > 0 else 0
    return round(rate_score + fresh_bonus + multi_source_bonus + hg_bonus + hn_bonus + img_bonus, 2)


def select_balanced(items: list[dict], limit: int, today: date) -> list[dict]:
    """均衡选入全通道代表作，既保证高热度主线，又保留 HelloGitHub 精选/月刊/每日投稿与 HN 极客项目。"""
    for r in items:
        r["category"] = infer_category(r)
        r["_score"] = compute_heat_score(r, today)

    if len(items) <= limit:
        return sorted(items, key=lambda x: -x["_score"])

    pools = {
        "Trending总榜": sorted([r for r in items if "Trending(日)·总榜" in r["sources"]], key=lambda x: -x["stars_today"]),
        "本周热榜": sorted([r for r in items if "本周热榜" in r["buckets"]], key=lambda x: -x["stars_avg"]),
        "Hacker News": sorted([r for r in items if "Hacker News" in r["buckets"]], key=lambda x: -x["hn_points"]),
        "7天新锐": sorted([r for r in items if "7天新锐" in r["buckets"]], key=lambda x: -x["stars_avg"]),
        "14天潜质": sorted([r for r in items if "14天潜质" in r["buckets"]], key=lambda x: -x["stars_avg"]),
        "HelloGitHub精选": sorted([r for r in items if "HelloGitHub精选" in r["buckets"]], key=lambda x: -(x["hg_7d"] or x["hg_votes"] or x["stars_avg"])),
        "HelloGitHub月刊": sorted([r for r in items if "HelloGitHub月刊" in r["buckets"]], key=lambda x: -(x["hg_votes"] or x["total_stars"])),
        "HelloGitHub投稿": sorted([r for r in items if "HelloGitHub投稿" in r["buckets"]], key=lambda x: -(x["total_stars"] * 10 + x["hg_votes"])),
        "30天黑马": sorted([r for r in items if "30天黑马" in r["buckets"]], key=lambda x: -x["stars_avg"]),
        "垂直赛道": sorted([r for r in items if any(b in r["buckets"] for b in ("极客硬件", "效率自托管", "近期飙升"))], key=lambda x: -x["_score"]),
    }

    picked: list[dict] = []
    picked_keys: set[str] = set()

    def take(pool_name: str, quota: int) -> None:
        taken = 0
        for r in pools[pool_name]:
            if len(picked) >= limit or taken >= quota:
                break
            k = r["full_name"].lower()
            if k not in picked_keys:
                picked.append(r)
                picked_keys.add(k)
                taken += 1

    take("Trending总榜", max(16, limit // 5))
    take("HelloGitHub精选", max(18, limit // 5))
    take("HelloGitHub月刊", max(18, limit // 5))
    take("Hacker News", max(10, limit // 9))
    take("7天新锐", max(10, limit // 9))
    take("HelloGitHub投稿", max(6, limit // 14))
    take("14天潜质", max(8, limit // 12))
    take("本周热榜", max(6, limit // 14))
    take("垂直赛道", max(10, limit // 10))
    take("30天黑马", limit)

    rest = sorted(items, key=lambda x: -x["_score"])
    for r in rest:
        if len(picked) >= limit:
            break
        k = r["full_name"].lower()
        if k not in picked_keys:
            picked.append(r)
            picked_keys.add(k)

    # 交叉混合排序：让各渠道与赛道均匀穿插呈现，避免前 12 条被单一类型刷屏
    picked.sort(key=lambda x: -x["_score"])
    return picked


def main() -> int:
    ap = argparse.ArgumentParser(description="GitHub 深度多源 + HelloGitHub 全链路 + HN 项目采集")
    ap.add_argument("--since", choices=["daily", "weekly", "monthly"], default="daily", help="Trending 主榜时间范围，默认 daily")
    ap.add_argument("--language", default="", help="仅采单一语言（留空则多源全网融合）")
    ap.add_argument("--count", type=int, default=100, help="最多保留项目数，默认 100")
    ap.add_argument("-o", "--output", default=None, help="输出 TXT 路径")
    args = ap.parse_args()

    today = date.today()
    client = httpx.Client(headers=HEADERS, timeout=25, follow_redirects=True)
    seen: dict[str, dict] = {}

    tok = gh_token()
    api_headers = {"Accept": "application/vnd.github+json", "User-Agent": "hot-comments-collector"}
    if tok:
        api_headers["Authorization"] = f"Bearer {tok}"

    # 1. Trending（多语言今日榜 + 本周总榜）
    langs = [args.language] if args.language else DEFAULT_TRENDING_LANGS
    trending_ok = 0
    for lang in langs:
        try:
            for r in fetch_trending(client, args.since, lang):
                merge_repo(seen, r)
            trending_ok += 1
        except Exception as e:
            print(f"警告: Trending({lang or 'all'}) 抓取失败: {e}")

    if not args.language and args.since == "daily":
        try:
            for r in fetch_trending(client, "weekly", ""):
                merge_repo(seen, r)
        except Exception as e:
            print(f"警告: Trending(weekly) 抓取失败: {e}")

    api_ok = 0
    hg_feat_cnt = hg_vol_cnt = hg_iss_cnt = hn_cnt = 0

    if not args.language:
        # 2. GitHub Search 细分赛道
        search_specs = [
            ("7天新锐", f"created:>{(today - timedelta(days=7)).isoformat()} stars:>40 archived:false", 15),
            ("14天潜质", f"created:>{(today - timedelta(days=14)).isoformat()} stars:60..4000 archived:false", 12),
            ("30天黑马", f"created:>{(today - timedelta(days=30)).isoformat()} stars:>300 archived:false", 15),
            ("效率自托管", f"created:>{(today - timedelta(days=35)).isoformat()} topic:self-hosted stars:>80 archived:false", 10),
            ("效率自托管", f"created:>{(today - timedelta(days=35)).isoformat()} topic:cli stars:>120 archived:false", 10),
            ("极客硬件", f"created:>{(today - timedelta(days=35)).isoformat()} topic:gamedev stars:>50 archived:false", 10),
            ("近期飙升", f"pushed:>{(today - timedelta(days=3)).isoformat()} created:>{(today - timedelta(days=90)).isoformat()} stars:350..8000 archived:false", 12),
        ]
        for bucket, q, per_page in search_specs:
            try:
                for r in fetch_search_bucket(client, api_headers, bucket, q, per_page, today):
                    merge_repo(seen, r)
                api_ok += 1
            except Exception as e:
                print(f"警告: GitHub Search({bucket}) 抓取失败: {e}")

        # 3. HelloGitHub 全链路三层直采
        hg_feat = fetch_hellogithub_featured(client)
        hg_feat_cnt = len(hg_feat)
        for r in hg_feat:
            merge_repo(seen, r)

        hg_vol = fetch_hellogithub_periodical(client)
        hg_vol_cnt = len(hg_vol)
        for r in hg_vol:
            merge_repo(seen, r)

        hg_iss = fetch_hellogithub_issues(client, api_headers)
        if tok and hg_iss:
            enrich_repo_stats(hg_iss, api_headers, today)
        # 严格去噪：仅保留已被官方标收录 或 GitHub 真星 >= 30 的每日投稿
        hg_iss_filtered = [
            r for r in hg_iss
            if (not r.get("_archived")) and (any("已收录" in t for t in r["topics"]) or r["total_stars"] >= 30 or not tok)
        ]
        hg_iss_cnt = len(hg_iss_filtered)
        for r in hg_iss_filtered:
            merge_repo(seen, r)

        # 4. Hacker News 高分开源雷达
        hn_items = fetch_hackernews(client, days=7)
        hn_cnt = len(hn_items)
        for r in hn_items:
            merge_repo(seen, r)

    # 先粗过滤再补全所有候选中缺少星数/建库日的仓库（Trending + HG + HN）
    candidates = [r for r in seen.values() if not is_noise_repo(r)]
    if not candidates:
        print("未采集到任何 GitHub 项目，中止")
        return 1

    if tok:
        # 只对非明显落选的高优候选并发补全 GitHub 元数据，兼顾速度与 API 配额
        pre_sorted = sorted(candidates, key=lambda r: -(r["stars_today"] or r["stars_avg"] or r["hn_points"] or (50 if r.get("desc_zh_curated") else 0)))
        enrich_targets = pre_sorted[: min(len(pre_sorted), max(args.count + 40, 140))]
        enrich_repo_stats(enrich_targets, api_headers, today)
        candidates = [r for r in pre_sorted if not r.get("_archived") and not is_noise_repo(r)]

    for r in candidates:
        if r["stars_today"] == 0 and r["stars_avg"] == 0 and r["total_stars"] > 0 and r.get("created_at"):
            try:
                age_days = max(1, (today - date.fromisoformat(r["created_at"])).days)
                r["stars_avg"] = max(1, round(r["total_stars"] / age_days))
            except ValueError:
                pass

    repos = select_balanced(candidates, args.count, today)
    if tok:
        enrich_repo_stats(repos, api_headers, today)
        for r in repos:
            r["category"] = infer_category(r)
            if r["stars_today"] == 0 and r["stars_avg"] == 0 and r["total_stars"] > 0 and r.get("created_at"):
                try:
                    age_days = max(1, (today - date.fromisoformat(r["created_at"])).days)
                    r["stars_avg"] = max(1, round(r["total_stars"] / age_days))
                except ValueError:
                    pass

    label = {"daily": "今日", "weekly": "本周", "monthly": "本月"}[args.since]
    title_suffix = f"（语言: {args.language}）" if args.language else ""

    out_path = Path(args.output) if args.output else Path.cwd() / f"GitHub热门项目_{today.isoformat()}.txt"
    lines = [
        "=" * 60,
        f"GitHub {label}深度发掘 · Trending + 细分赛道 + HelloGitHub 全辑 + HN 热议",
        f"项目数: {len(repos)}{title_suffix} | 候选池: {len(seen)} | 生成时间: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}",
        "=" * 60,
        "",
    ]

    for i, r in enumerate(repos, 1):
        if r["stars_today"] > 0:
            rate_str = f"今日 +{r['stars_today']} 星"
        else:
            rate_str = f"日均 +{r['stars_avg']} 星"
        lang_part = f" | {r['language']}" if r["language"] else ""
        lines.append(f"#{i}  {r['full_name']}")
        lines.append(f"    {rate_str} | 总星 {r['total_stars']:,} | Fork {r['forks']:,}{lang_part}")
        if r.get("category"):
            lines.append(f"    赛道: {r['category']}")
        if r["buckets"]:
            lines.append(f"    发现: {', '.join(r['buckets'])}")
        meta_parts = []
        if r["created_at"]:
            meta_parts.append(f"建库: {r['created_at']}")
        if r["pushed_at"]:
            meta_parts.append(f"活跃: {r['pushed_at']}")
        if r["license"]:
            meta_parts.append(f"协议: {r['license']}")
        if meta_parts:
            lines.append(f"    {' | '.join(meta_parts)}")
        if r["topics"]:
            lines.append(f"    标签: {', '.join(r['topics'])}")
        if r.get("title_zh"):
            lines.append(f"    看点: {r['title_zh']}")
        if r.get("highlights"):
            lines.append(f"    亮点: {r['highlights']}")
        feat_parts = []
        if r.get("has_chinese"):
            feat_parts.append("中文支持")
        if r.get("hg_7d"):
            feat_parts.append(f"7日+{r['hg_7d']}星")
        if r.get("hg_score"):
            feat_parts.append(f"HG评分:{r['hg_score']}")
        if r.get("hg_vol"):
            feat_parts.append(f"HelloGitHub第{r['hg_vol']}期")
        if r.get("hg_votes"):
            feat_parts.append(f"HG赞:{r['hg_votes']}")
        if feat_parts:
            lines.append(f"    特征: {' | '.join(feat_parts)}")
        if r.get("hn_points"):
            lines.append(f"    HN: {r['hn_points']}|{r['hn_comments']}|{r['hn_url']}")
        if r["desc"]:
            lines.append(f"    简介: {r['desc']}")
        if r.get("homepage"):
            lines.append(f"    主页: {r['homepage']}")
        if r.get("image_url"):
            lines.append(f"    预览: {r['image_url']}")
        lines.append(f"    链接: {r['url']}")
        lines.append("")

    out_path.write_text("\n".join(lines), encoding="utf-8-sig")
    print(
        f"GitHub 发掘 {len(repos)} 个项目（候选池 {len(seen)}，"
        f"Trending {trending_ok}/{len(langs)}，Search {api_ok}/7，"
        f"HG精选 {hg_feat_cnt} / 月刊 {hg_vol_cnt} / 投稿 {hg_iss_cnt}，HN {hn_cnt}）"
    )
    print(f"输出: {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
