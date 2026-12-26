# -*- coding: utf-8 -*-
"""GitHub 深度多源项目发掘与 HelloGitHub 联动引擎：
1. GitHub Trending（多语言今日榜 + 本周总榜）
2. GitHub Search 垂直赛道（7天新锐 / 14天潜质 / 30天黑马 / 自托管 / CLI / 游戏硬件 / 近期飙升）
3. HelloGitHub 全链路联动：
   - 官网精选 & 最新入库 + 并发 Detail API（完整中文解读 / 截图 / 7日星标曲线 / 评分）
   - 最新月刊全辑 JSON（完整收录 11 类目）
   - 仓库每日投稿 Issues（捕获月刊空档期每日新品并按星数/收录状态去噪）
   - 往期 4,500+ 馆藏库反查（为热门英文项目自动补全 HelloGitHub 往期中文解读与截图）
4. Hacker News 极客讨论雷达 + 历史日报跨日增量比对 + 同质题材去重护栏。
"""

import argparse
from concurrent.futures import ThreadPoolExecutor
import html as html_lib
import json
import re
import shutil
import subprocess
import sys
import time
from datetime import date, datetime, timedelta
from pathlib import Path

import httpx

try:
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Accept": "text/html,application/json",
}

TRENDING_URL = "https://github.com/trending"
SEARCH_API_URL = "https://api.github.com/search/repositories"
HG_LIST_URL = "https://api.hellogithub.com/v1/"
HG_SEARCH_URL = "https://api.hellogithub.com/v1/search/"
HG_DETAIL_URL = "https://api.hellogithub.com/v1/repository/detail/{rid}"
HG_PERIODICAL_URL = "https://api.hellogithub.com/v1/periodical/"
HG_VOLUME_URL = "https://api.hellogithub.com/v1/periodical/volume/"
HG_RAW_MD_URL = "https://raw.githubusercontent.com/521xueweihan/HelloGitHub/master/content/HelloGitHub{num}.md"
HG_ISSUES_URL = "https://api.github.com/repos/521xueweihan/HelloGitHub/issues"
HG_IMG_HOST = "https://img.hellogithub.com"
HN_SEARCH_URL = "https://hn.algolia.com/api/v1/search_by_date"
HG_CACHE_PATH = Path(__file__).resolve().parent / ".hg_cache.json"
HG_DETAIL_TTL = 24 * 3600
HG_MATCH_TTL = 7 * 24 * 3600
HG_PERIODICAL_TTL = 24 * 3600


def load_hg_cache() -> dict:
    if HG_CACHE_PATH.exists():
        try:
            data = json.loads(HG_CACHE_PATH.read_text(encoding="utf-8"))
            if isinstance(data, dict) and data.get("_v") == 1:
                return {
                    "_v": 1,
                    "detail": data.get("detail") if isinstance(data.get("detail"), dict) else {},
                    "match": data.get("match") if isinstance(data.get("match"), dict) else {},
                    "periodical": data.get("periodical") if isinstance(data.get("periodical"), dict) else {},
                }
        except Exception:
            pass
    return {"_v": 1, "detail": {}, "match": {}, "periodical": {}}


def save_hg_cache(cache: dict) -> None:
    try:
        tmp = HG_CACHE_PATH.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
        tmp.replace(HG_CACHE_PATH)
    except Exception:
        pass

DEFAULT_TRENDING_LANGS = ["", "python", "typescript", "rust", "go", "c++"]
LANG_DISPLAY = {"": "总榜", "python": "Python", "typescript": "TypeScript", "rust": "Rust", "go": "Go", "c++": "C++"}

ADULT_UNCENSORED_RE = re.compile(
    r"(?:\b(?:hentai|porn|nsfw|onlyfans|nude|xxx|erotic|jav|uncensored|r18|abliterated|ai[- ]girlfriend|ai[- ]waifu)\b"
    r"|\b(?:ai|llm|gpt|claude|codex|deepseek|prompt)[-_ ]*jailbreak\b|\bjailbreak[-_ ]*(?:prompt|guide|skill|llm)\b"
    r"|\brefusal[-_ ]?(?:removal|preamble)\b|\bremove\s+refusals\b"
    r"|(?<!\w)18\+(?!\w)|\(18\+\)|\badult[\s\-]+(?:content|only|ai|image|video|game|18|site)\b|\bfor\s+adults\b"
    r"|成人向|无审查|未审查|18禁|里番|涩图|色情|破甲|破限)",
    re.I,
)
LOW_SIGNAL_RE = re.compile(r"(unlock\s+101%|100%\s+of\s+gpt|free\s+nitro|crack\s+key)", re.I)
CJK_RE = re.compile(r"[\u4e00-\u9fff]")

WAVE_PATTERNS = [
    ("skydive-clone", re.compile(r"open\s*ai\s*skydive|alternative\s+to\s+.*skydive|skydive", re.I)),
    ("claude-skills-pack", re.compile(r"\b(claude[- ]code[- ]skills?|agent[- ]skills?)\b", re.I)),
    ("code-video-skill", re.compile(r"video[- ]shotcraft|code[- ]video[- ]skills|viral\s+short\s+drama", re.I)),
]


def parse_int(s: str) -> int:
    s = str(s).strip().replace(",", "")
    return int(s) if s.isdigit() else 0


def clean_text(raw: str) -> str:
    txt = html_lib.unescape(re.sub(r"<[^>]+>", "", raw or ""))
    return re.sub(r"\s+", " ", txt).strip()


def clean_md(raw: str) -> str:
    txt = clean_text(raw)
    txt = re.sub(r"\*\*([^*]+)\*\*", r"\1", txt)
    txt = re.sub(r"`([^`]+)`", r"\1", txt)
    return txt.strip()


def normalize_hg_img(path: str) -> str:
    p = (path or "").strip()
    if not p:
        return ""
    return p if p.startswith("http") else HG_IMG_HOST + (p if p.startswith("/") else "/" + p)


def gh_token() -> str:
    gh = shutil.which("gh") or r"C:\Program Files\GitHub CLI\gh.exe"
    if not Path(gh).exists():
        return ""
    try:
        r = subprocess.run([gh, "auth", "token"], capture_output=True, text=True, timeout=5)
        return r.stdout.strip() if r.returncode == 0 else ""
    except Exception:
        return ""


def http_get_retry(client: httpx.Client, url: str, *, retries: int = 2, **kwargs) -> httpx.Response:
    last_exc: Exception | None = None
    for attempt in range(retries + 1):
        try:
            r = client.get(url, **kwargs)
            r.raise_for_status()
            return r
        except Exception as exc:
            last_exc = exc
            if attempt < retries and isinstance(exc, httpx.TransportError):
                time.sleep(1.5 * (attempt + 1))
                continue
            raise
    raise last_exc  # pragma: no cover


def is_adult_repo(item: dict) -> bool:
    blob = f"{item.get('full_name', '')} {item.get('title_zh', '')} {item.get('desc', '')} {' '.join(item.get('topics', []))}"
    return bool(ADULT_UNCENSORED_RE.search(blob))


def is_noise_repo(item: dict) -> bool:
    """过滤空描述占位或纯标题党营销仓（uncensored/18+ 不再拦截，改由独立栏位展示）。"""
    blob = f"{item.get('full_name', '')} {item.get('desc', '')} {' '.join(item.get('topics', []))}"
    has_editorial = any(b.startswith("HelloGitHub") or b == "Hacker News" for b in item.get("buckets", []))
    if has_editorial:
        return False
    if LOW_SIGNAL_RE.search(blob):
        return True
    if not item.get("desc") and item.get("total_stars", 0) < 5000:
        return True
    return False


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


def wave_signature(item: dict) -> str:
    blob = f"{item.get('full_name', '')} {item.get('desc', '')} {' '.join(item.get('topics', []))}"
    for key, pat in WAVE_PATTERNS:
        if pat.search(blob):
            return key
    return ""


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
        "hg_spark": [],
        "forks": 0,
        "created_at": "",
        "pushed_at": "",
        "license": "",
        "homepage": "",
        "image_url": "",
        "has_chinese": False,
        "is_adult": False,
        "hg_vol": 0,
        "hg_score": "",
        "hg_votes": 0,
        "hn_points": 0,
        "hn_comments": 0,
        "hn_url": "",
        "star_delta": None,
        "rank_delta": None,
        "streak_days": 1,
        "is_new_entry": False,
        "topics": [],
        "buckets": [],
        "sources": [],
    }
    base.update(kwargs)
    if base["desc"] and CJK_RE.search(base["desc"]):
        base["has_chinese"] = True
    return base


def extract_hg_detail_fields(it: dict, detail: dict, bucket: str, source: str) -> dict:
    src = detail if detail else it
    slug = (src.get("full_name") or it.get("full_name") or "").strip("/")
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
    hg_spark = [int(v) for v in (sh.get("y") or []) if isinstance(v, (int, float))][-7:] if isinstance(sh, dict) else []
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
        hg_spark=hg_spark,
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
        buckets=[bucket],
        sources=[source],
    )


def fetch_hg_detail_by_rid(rid: str, client: httpx.Client | None = None) -> dict:
    for attempt in range(2):
        try:
            getter = client.get if client is not None else httpx.get
            rd = getter(HG_DETAIL_URL.format(rid=rid), headers={"User-Agent": HEADERS["User-Agent"]}, timeout=10)
            if rd.status_code == 200:
                return rd.json().get("data") or {}
            return {}
        except Exception:
            if attempt == 0:
                time.sleep(1.0)
                continue
    return {}


def fetch_trending(client: httpx.Client, since: str, language: str) -> list[dict]:
    url = f"{TRENDING_URL}/{language}" if language else TRENDING_URL
    r = http_get_retry(client, url, params={"since": since})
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
    r = http_get_retry(client, SEARCH_API_URL, params={"q": query, "sort": "stars", "order": "desc", "per_page": per_page}, headers=api_headers)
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
        out.append(new_repo_record(
            full_name=it["full_name"],
            url=it["html_url"],
            desc=clean_text(it.get("description") or ""),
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


def fetch_hellogithub_featured(client: httpx.Client, hg_cache: dict | None = None) -> tuple[list[dict], bool]:
    """拉取 HelloGitHub 官网精选（Page 1-2）与最新入库，并发查询 Detail API（支持 24h 本地缓存）获取完整中文解读、截图与 7 日星标曲线。"""
    stubs: dict[str, dict] = {}
    for sort_by, pages in (("featured", (1, 2)), ("all", (1,))):
        for page in pages:
            try:
                r = http_get_retry(client, HG_LIST_URL, params={"sort_by": sort_by, "page": page})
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
    now = time.time()
    detail_cache = hg_cache["detail"] if hg_cache is not None else {}

    def fetch_one(entry: dict) -> tuple[dict, str, dict, bool]:
        it = entry["stub"]
        rid = str(it["item_id"])
        cached = detail_cache.get(rid)
        source = "HelloGitHub官网精选" if entry["sort_by"] == "featured" else "HelloGitHub最新收录"
        if isinstance(cached, dict) and cached.get("data") and (now - float(cached.get("ts") or 0)) < HG_DETAIL_TTL:
            return extract_hg_detail_fields(it, cached["data"], "HelloGitHub精选", source), rid, {}, False
        detail = fetch_hg_detail_by_rid(rid, hg_client)
        return extract_hg_detail_fields(it, detail, "HelloGitHub精选", source), rid, detail, bool(detail)

    out: list[dict] = []
    dirty = False
    with httpx.Client(headers={"User-Agent": HEADERS["User-Agent"]}, timeout=12, follow_redirects=True,
                      limits=httpx.Limits(max_connections=16, max_keepalive_connections=12)) as hg_client:
        with ThreadPoolExecutor(max_workers=12) as pool:
            for rec, rid, detail, should_save in pool.map(fetch_one, stub_list):
                out.append(rec)
                if hg_cache is not None and should_save:
                    detail_cache[rid] = {"ts": now, "data": detail}
                    dirty = True
    return out, dirty


def fetch_hellogithub_periodical(client: httpx.Client) -> list[dict]:
    """拉取最新一期 HelloGitHub 月刊全部精选项目（JSON API，失败则降级 Raw Markdown）。"""
    out: list[dict] = []
    vol_num = 0
    try:
        r_per = http_get_retry(client, HG_PERIODICAL_URL)
        vols = r_per.json().get("volumes") or []
        if vols:
            vol_num = int(vols[0]["num"])
    except Exception as e:
        print(f"警告: HelloGitHub 月刊目录获取失败: {e}")
        return out

    if not vol_num:
        return out

    try:
        r_vol = http_get_retry(client, HG_VOLUME_URL, params={"num": vol_num})
        for cat in r_vol.json().get("data") or []:
            cat_name = (cat.get("category_name") or "").replace("项目", "").strip()
            for it in cat.get("items") or []:
                slug = (it.get("full_name") or "").strip("/")
                if slug.count("/") != 1:
                    continue
                full_desc = clean_text(it.get("description") or "")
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
        print(f"警告: HelloGitHub 第{vol_num}期 MD 降级失败: {e}")
    return out


def fetch_hellogithub_issues(client: httpx.Client, api_headers: dict) -> list[dict]:
    """拉取 521xueweihan/HelloGitHub 最新每日推荐/自荐 Issue。"""
    out: list[dict] = []
    try:
        r = http_get_retry(client, HG_ISSUES_URL, params={"state": "open", "per_page": 35, "sort": "created", "direction": "desc"}, headers=api_headers)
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
            cat_m = re.search(r"###\s*类别\s*\r?\n+([^\r\n]+)", body)
            title_m = re.search(r"###\s*项目标题\s*\r?\n+([^\r\n]+)", body)
            desc_m = re.search(r"###\s*项目描述\s*\r?\n+(.*?)(?=\r?\n###|\Z)", body, re.S)
            hl_m = re.search(r"###\s*亮点\s*\r?\n+(.*?)(?=\r?\n###|\Z)", body, re.S)

            issue_title = re.sub(r"^\[[^\]]+\]\s*", "", iss.get("title") or "").strip()
            title_zh = clean_text(title_m.group(1)) if title_m else issue_title
            desc = clean_text(desc_m.group(1)) if desc_m else issue_title
            desc = re.sub(r"!\[[^\]]*\]\([^)]+\)", "", desc).strip()
            desc = re.sub(r"https?://\S+", "", desc).strip()

            highlights = ""
            if hl_m:
                bullets = [re.sub(r"^[-*\d.]+\s*", "", clean_md(ln)) for ln in hl_m.group(1).splitlines() if clean_text(ln)]
                bullets = [b for b in bullets if not b.startswith("!") and len(b) > 6][:2]
                if bullets:
                    highlights = "；".join(b[:110] for b in bullets)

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


def cross_match_hellogithub(items: list[dict], seen: dict[str, dict], hg_cache: dict | None = None) -> tuple[int, bool]:
    """对尚未拥有中文解读的热门英文项目，按 repo 名检索 HelloGitHub 4,500+ 馆藏库（含 7 日命中/未命中缓存），精准匹配即补全往期中文解读与截图。"""
    targets = [r for r in items if not r.get("desc_zh_curated") and r["full_name"].count("/") == 1]
    if not targets:
        return 0, False

    now = time.time()
    match_cache = hg_cache["match"] if hg_cache is not None else {}
    detail_cache = hg_cache["detail"] if hg_cache is not None else {}
    to_query: list[dict] = []
    matched = 0
    dirty = False

    for r in targets:
        slug_k = r["full_name"].lower()
        mc = match_cache.get(slug_k)
        if isinstance(mc, dict) and (now - float(mc.get("ts") or 0)) < HG_MATCH_TTL:
            rid = str(mc.get("rid") or "")
            if not rid:
                continue
            dc = detail_cache.get(rid)
            if isinstance(dc, dict) and dc.get("data") and (now - float(dc.get("ts") or 0)) < HG_DETAIL_TTL:
                merge_repo(seen, extract_hg_detail_fields(dc["data"], dc["data"], "HelloGitHub往期", "HelloGitHub馆藏匹配"))
                matched += 1
                continue
        to_query.append(r)

    if not to_query:
        return matched, dirty

    def lookup_one(r: dict) -> tuple[str, dict | None, str, dict, bool]:
        slug = r["full_name"]
        slug_k = slug.lower()
        short_name = slug.split("/", 1)[1]
        for attempt in range(2):
            try:
                rs = hg_client.get(HG_SEARCH_URL, params={"q": short_name}, timeout=8)
                if rs.status_code != 200:
                    return slug_k, None, "", {}, False
                for cand in rs.json().get("data") or []:
                    if (cand.get("full_name") or "").strip("/").lower() == slug_k:
                        rid = str(cand.get("rid") or cand.get("item_id") or "")
                        dc = detail_cache.get(rid) if rid else None
                        if isinstance(dc, dict) and dc.get("data") and (now - float(dc.get("ts") or 0)) < HG_DETAIL_TTL:
                            detail = dc["data"]
                        else:
                            detail = fetch_hg_detail_by_rid(rid, hg_client) if rid else {}
                        rec = extract_hg_detail_fields(cand, detail, "HelloGitHub往期", "HelloGitHub馆藏匹配")
                        return slug_k, rec, rid, detail, bool(rid and detail)
                return slug_k, None, "", {}, True
            except httpx.TransportError:
                if attempt == 0:
                    time.sleep(0.8)
                    continue
            except Exception:
                return slug_k, None, "", {}, False
        return slug_k, None, "", {}, False

    with httpx.Client(headers={"User-Agent": HEADERS["User-Agent"]}, timeout=10, follow_redirects=True,
                      limits=httpx.Limits(max_connections=12, max_keepalive_connections=10)) as hg_client:
        with ThreadPoolExecutor(max_workers=10) as pool:
            for slug_k, res, rid, detail, should_cache in pool.map(lookup_one, to_query):
                if res:
                    merge_repo(seen, res)
                    matched += 1
                if hg_cache is not None and should_cache:
                    if rid and detail:
                        detail_cache[rid] = {"ts": now, "data": detail}
                        match_cache[slug_k] = {"ts": now, "rid": rid}
                    else:
                        match_cache[slug_k] = {"ts": now, "rid": ""}
                    dirty = True
    return matched, dirty


def fetch_hackernews(client: httpx.Client, days: int = 7) -> list[dict]:
    """拉取近 N 天 Hacker News 高分讨论的 GitHub 项目。"""
    out: list[dict] = []
    min_ts = int((datetime.now() - timedelta(days=days)).timestamp())
    try:
        r = http_get_retry(client, HN_SEARCH_URL, params={
            "tags": "story",
            "restrictSearchableAttributes": "url",
            "query": "github.com",
            "numericFilters": f"points>=60,created_at_i>{min_ts}",
            "hitsPerPage": 40,
        })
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


def enrich_repo_stats(items: list[dict], api_headers: dict, today: date) -> None:
    """并发补全缺失 total_stars、created_at、pushed_at、license、homepage 与 topics 的项目。"""
    targets = [
        r for r in items
        if r["total_stars"] == 0 or not r["created_at"] or not r["pushed_at"]
    ]
    if not targets:
        return

    rate_limited = 0

    def fetch_one(item: dict) -> None:
        nonlocal rate_limited
        try:
            r = api_client.get(f"https://api.github.com/repos/{item['full_name']}", timeout=10)
            if r.status_code in (403, 429):
                rate_limited += 1
                return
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
                item["topics"] = list(dict.fromkeys(item["topics"] + [t for t in d["topics"][:5]]))[:5]
            if stars > 0 and item["stars_today"] == 0 and item["stars_avg"] == 0:
                item["stars_avg"] = max(1, round(stars / age_days))
        except Exception:
            pass

    with httpx.Client(headers=api_headers, timeout=10, follow_redirects=True,
                      limits=httpx.Limits(max_connections=12, max_keepalive_connections=12)) as api_client:
        with ThreadPoolExecutor(max_workers=10) as pool:
            list(pool.map(fetch_one, targets))
    if rate_limited:
        print(f"警告: GitHub 详情补全触发限流 {rate_limited} 次（已保留原有字段）")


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
    if item.get("hg_spark") and not cur.get("hg_spark"):
        cur["hg_spark"] = item["hg_spark"]
    for str_k in ("created_at", "pushed_at", "license", "homepage", "image_url", "hg_score", "hn_url", "highlights", "language"):
        if not cur.get(str_k) and item.get(str_k):
            cur[str_k] = item[str_k]
    cur["has_chinese"] = cur["has_chinese"] or item["has_chinese"]
    if item["topics"]:
        cur["topics"] = list(dict.fromkeys(cur["topics"] + item["topics"]))[:5]

    if item.get("desc_zh_curated"):
        if item.get("title_zh") and not cur.get("title_zh"):
            cur["title_zh"] = item["title_zh"]
        if item.get("desc") and (not cur.get("desc_zh_curated") or len(item["desc"]) > len(cur["desc"])):
            cur["desc"] = item["desc"]
            cur["desc_zh_curated"] = True
    elif not cur["desc"] and item["desc"]:
        cur["desc"] = item["desc"]

    cur["stars_avg"] = max(cur["stars_today"], cur["stars_avg"], item["stars_avg"])


def parse_history_report(path: Path) -> dict[str, tuple[int, int]]:
    """从往日 GitHub_热门项目.txt 中轻量抽取 {repo_lower: (rank, total_stars)}。"""
    out: dict[str, tuple[int, int]] = {}
    if not path.exists():
        return out
    text = path.read_text(encoding="utf-8-sig", errors="replace")
    for block in re.split(r"(?m)^(?=#\d+\s+)", text):
        first = block.splitlines()[0] if block.splitlines() else ""
        top = re.match(r"^#(\d+)\s+(\S+)\s*$", first)
        if not top:
            continue
        rank = int(top.group(1))
        repo = top.group(2).lower()
        st = re.search(r"总星\s+([\d,]+)", block)
        stars = parse_int(st.group(1)) if st else 0
        out[repo] = (rank, stars)
    return out


def apply_history_deltas(repos: list[dict], today: date, history_dirs: list[Path]) -> int:
    """结合最近 7 天归档计算真实跨日星标增量、新入榜标识与连续在榜天数。"""
    day_files: dict[str, Path] = {}
    today_str = today.isoformat()
    for base in history_dirs:
        if not base.exists():
            continue
        for d in base.iterdir():
            if not d.is_dir():
                continue
            name = d.name
            if re.fullmatch(r"\d{4}-\d{2}-\d{2}", name) and name < today_str:
                cand = d / "GitHub_热门项目.txt"
                if cand.exists() and name not in day_files:
                    day_files[name] = cand

    if not day_files:
        return 0

    sorted_days = sorted(day_files.keys(), reverse=True)[:7]
    snaps = [parse_history_report(day_files[d]) for d in sorted_days]
    prev_snap = snaps[0]
    recent_union = set().union(*snaps[:3])

    updated = 0
    for idx, r in enumerate(repos, 1):
        key = r["full_name"].lower()
        if key not in recent_union:
            r["is_new_entry"] = True
        streak = 1
        for sp in snaps:
            if key in sp:
                streak += 1
            else:
                break
        r["streak_days"] = streak

        if key in prev_snap:
            prev_rank, prev_stars = prev_snap[key]
            r["rank_delta"] = prev_rank - idx
            if prev_stars > 0 and r["total_stars"] >= prev_stars:
                r["star_delta"] = r["total_stars"] - prev_stars
                updated += 1
    return updated


def compute_heat_score(r: dict, today: date) -> float:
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
    """均衡选入全通道代表作 + 同质题材/同作者去重护栏，保证榜单多样性。"""
    for r in items:
        r["category"] = infer_category(r)
        r["_score"] = compute_heat_score(r, today)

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
    owner_counts: dict[str, int] = {}
    wave_counts: dict[str, int] = {}

    def can_take(r: dict, strict: bool) -> bool:
        owner = r["full_name"].split("/", 1)[0].lower()
        wave = wave_signature(r)
        if owner_counts.get(owner, 0) >= (1 if strict else 2):
            return False
        if wave and wave_counts.get(wave, 0) >= (2 if strict else 3):
            return False
        return True

    def add_item(r: dict) -> None:
        k = r["full_name"].lower()
        owner = r["full_name"].split("/", 1)[0].lower()
        wave = wave_signature(r)
        picked.append(r)
        picked_keys.add(k)
        owner_counts[owner] = owner_counts.get(owner, 0) + 1
        if wave:
            wave_counts[wave] = wave_counts.get(wave, 0) + 1

    def take(pool_name: str, quota: int, strict: bool = True) -> None:
        taken = 0
        for r in pools[pool_name]:
            if len(picked) >= limit or taken >= quota:
                break
            k = r["full_name"].lower()
            if k not in picked_keys and can_take(r, strict):
                add_item(r)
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
    for strict in (True, False):
        for r in rest:
            if len(picked) >= limit:
                break
            if r["full_name"].lower() not in picked_keys and (not strict or can_take(r, False)):
                add_item(r)

    # 排定最终展示顺序：先分高者得前位，但把同波次/同作者后续项目稍往后推，确保首屏 12 项百花齐放
    picked.sort(key=lambda x: -x["_score"])
    head: list[dict] = []
    tail: list[dict] = []
    top_waves: set[str] = set()
    top_owners: set[str] = set()
    for r in picked:
        wave = wave_signature(r)
        owner = r["full_name"].split("/", 1)[0].lower()
        if len(head) < 12 and ((wave and wave in top_waves) or owner in top_owners):
            tail.append(r)
        else:
            if len(head) < 12:
                if wave:
                    top_waves.add(wave)
                top_owners.add(owner)
            head.append(r)
    return head + tail


def run_self_test() -> int:
    assert infer_category({"full_name": "KnifeLemon/Filee", "desc": "拖一下就能转换格式，支持PDF和CAD", "language": "C#"}) == "效率 · 桌面"
    assert infer_category({"full_name": "ds-kimi/keytremor", "desc": "read keystrokes from built-in motion sensor on MacBook", "topics": ["accelerometer", "gyroscope"], "language": "Python"}) == "硬件 · 极客"
    assert infer_category({"full_name": "lostfnm/hotd0g", "desc": "Researcher releases iOS zero-day", "language": "Objective-C"}) == "开发 · 底层"
    assert is_noise_repo({"full_name": "x/101-percent", "desc": "unlock 101% of GPT-6.3 Astra", "buckets": ["7天新锐"]})
    assert not is_noise_repo({"full_name": "x/tool", "desc": "cool tool", "buckets": ["HelloGitHub投稿"]})
    assert not is_noise_repo({"full_name": "cvhris144/uncensored-ai", "desc": "Uncensored AI (18+)", "buckets": ["7天新锐"]})
    assert is_adult_repo({"full_name": "cvhris144/uncensored-ai", "desc": "Uncensored AI (18+)", "topics": []})
    assert is_adult_repo({"full_name": "51bodila/all-uncensored-ai", "desc": "local Ollama model", "topics": ["abliterated"]})
    assert is_adult_repo({"full_name": "vunokfertoas/codex-jailbreak", "desc": "Codex 破甲提示词", "topics": []})
    assert is_adult_repo({"full_name": "binkljinokef/dsh-purge", "desc": "purges refusal_preamble", "topics": []})
    assert not is_adult_repo({"full_name": "utmapp/UTM", "desc": "在无需越狱的情况下运行 Windows", "topics": ["virtualization"]})
    assert not is_adult_repo({"full_name": "patch-gg/pixelfx", "desc": "JavaScript pixel library", "topics": []})
    assert clean_md("**独立**运行 `libkrun`") == "独立运行 libkrun"

    # 测试历史增量与新入榜逻辑
    import tempfile
    with tempfile.TemporaryDirectory() as td:
        root = Path(td)
        d1 = root / "2026-12-18"
        d1.mkdir()
        (d1 / "GitHub_热门项目.txt").write_text("#1  a/b\n    今日 +100 星 | 总星 1,000 | Fork 10 | Go\n    链接: https://github.com/a/b\n", encoding="utf-8-sig")
        repos = [
            new_repo_record(full_name="a/b", total_stars=1500),
            new_repo_record(full_name="c/newrepo", total_stars=300),
        ]
        apply_history_deltas(repos, date(2026, 12, 19), [root])
        assert repos[0]["star_delta"] == 500 and not repos[0]["is_new_entry"] and repos[0]["streak_days"] == 2
        assert repos[1]["is_new_entry"] and repos[1]["star_delta"] is None

    # 测试同质题材在前 12 项中不会垄断
    items = [
        new_repo_record(full_name="a/sky1", desc="OpenAI Skydive alternative", stars_today=5000, buckets=["7天新锐"]),
        new_repo_record(full_name="b/sky2", desc="OpenAI Skydive alternative", stars_today=4000, buckets=["7天新锐"]),
        new_repo_record(full_name="c/sky3", desc="OpenAI Skydive alternative", stars_today=3000, buckets=["7天新锐"]),
        new_repo_record(full_name="d/unique", desc="ESP32 hardware LTE", stars_today=1200, buckets=["7天新锐"]),
    ]
    sel = select_balanced(items, 4, date(2026, 12, 19))
    assert sel[0]["full_name"] == "a/sky1" and sel[1]["full_name"] == "d/unique"
    print("github_trending self-test passed")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="GitHub 深度多源 + HelloGitHub 全链路 + HN 项目采集")
    ap.add_argument("--since", choices=["daily", "weekly", "monthly"], default="daily", help="Trending 主榜时间范围，默认 daily")
    ap.add_argument("--language", default="", help="仅采单一语言（留空则多源全网融合）")
    ap.add_argument("--count", type=int, default=100, help="最多保留项目数，默认 100")
    ap.add_argument("--self-test", action="store_true", help="运行分类、去重与跨日增量自检")
    ap.add_argument("-o", "--output", default=None, help="输出 TXT 路径")
    args = ap.parse_args()

    if args.self_test:
        return run_self_test()

    today = date.today()
    seen: dict[str, dict] = {}
    hg_cache = load_hg_cache()
    hg_cache_dirty = False

    tok = gh_token()
    api_headers = {"Accept": "application/vnd.github+json", "User-Agent": "hot-comments-collector"}
    if tok:
        api_headers["Authorization"] = f"Bearer {tok}"

    langs = [args.language] if args.language else DEFAULT_TRENDING_LANGS
    trending_ok = 0
    api_ok = 0
    hg_feat_cnt = hg_vol_cnt = hg_iss_cnt = hg_arch_cnt = hn_cnt = 0

    def _run_trending(since: str, lang: str) -> tuple[str, list[dict]]:
        with httpx.Client(headers=HEADERS, timeout=25, follow_redirects=True) as tc:
            return f"{since}:{lang or 'all'}", fetch_trending(tc, since, lang)

    def _run_search(spec: tuple[str, str, int]) -> tuple[str, list[dict]]:
        bucket, q, per_page = spec
        with httpx.Client(headers=HEADERS, timeout=25, follow_redirects=True) as tc:
            return bucket, fetch_search_bucket(tc, api_headers, bucket, q, per_page, today)

    def _run_hg_feat() -> tuple[list[dict], bool]:
        with httpx.Client(headers=HEADERS, timeout=25, follow_redirects=True) as tc:
            return fetch_hellogithub_featured(tc, hg_cache)

    def _run_hg_vol() -> list[dict]:
        with httpx.Client(headers=HEADERS, timeout=25, follow_redirects=True) as tc:
            return fetch_hellogithub_periodical(tc)

    cached_per = hg_cache.get("periodical") or {}
    per_fresh = (
        isinstance(cached_per, dict)
        and bool(cached_per.get("items"))
        and (time.time() - float(cached_per.get("ts") or 0)) < HG_PERIODICAL_TTL
    )

    def _run_hg_iss() -> list[dict]:
        with httpx.Client(headers=HEADERS, timeout=25, follow_redirects=True) as tc:
            return fetch_hellogithub_issues(tc, api_headers)

    def _run_hn() -> list[dict]:
        with httpx.Client(headers=HEADERS, timeout=25, follow_redirects=True) as tc:
            return fetch_hackernews(tc, days=7)

    search_specs = [] if args.language else [
        ("7天新锐", f"created:>{(today - timedelta(days=7)).isoformat()} stars:>40 archived:false", 15),
        ("14天潜质", f"created:>{(today - timedelta(days=14)).isoformat()} stars:60..4000 archived:false", 12),
        ("30天黑马", f"created:>{(today - timedelta(days=30)).isoformat()} stars:>300 archived:false", 15),
        ("效率自托管", f"created:>{(today - timedelta(days=35)).isoformat()} topic:self-hosted stars:>80 archived:false", 10),
        ("效率自托管", f"created:>{(today - timedelta(days=35)).isoformat()} topic:cli stars:>120 archived:false", 10),
        ("极客硬件", f"created:>{(today - timedelta(days=35)).isoformat()} topic:gamedev stars:>50 archived:false", 10),
        ("近期飙升", f"pushed:>{(today - timedelta(days=3)).isoformat()} created:>{(today - timedelta(days=90)).isoformat()} stars:350..8000 archived:false", 12),
        ("18+ / 无审查", f"created:>{(today - timedelta(days=90)).isoformat()} uncensored stars:>80 archived:false", 15),
    ]

    with ThreadPoolExecutor(max_workers=12) as pool:
        t_futs = {pool.submit(_run_trending, args.since, lg): lg for lg in langs}
        wk_fut = pool.submit(_run_trending, "weekly", "") if (not args.language and args.since == "daily") else None
        s_futs = {pool.submit(_run_search, sp): sp[0] for sp in search_specs}
        hg_feat_fut = pool.submit(_run_hg_feat) if not args.language else None
        hg_vol_fut = pool.submit(_run_hg_vol) if (not args.language and not per_fresh) else None
        hg_iss_fut = pool.submit(_run_hg_iss) if not args.language else None
        hn_fut = pool.submit(_run_hn) if not args.language else None

        for fut, lg in t_futs.items():
            try:
                _, items = fut.result()
                for r in items:
                    merge_repo(seen, r)
                trending_ok += 1
            except Exception as e:
                print(f"警告: Trending({lg or 'all'}) 抓取失败: {e}")
        if wk_fut is not None:
            try:
                _, items = wk_fut.result()
                for r in items:
                    merge_repo(seen, r)
            except Exception as e:
                print(f"警告: Trending(weekly) 抓取失败: {e}")
        for fut, bucket in s_futs.items():
            try:
                _, items = fut.result()
                for r in items:
                    merge_repo(seen, r)
                api_ok += 1
            except Exception as e:
                print(f"警告: GitHub Search({bucket}) 抓取失败: {e}")
        if hg_feat_fut is not None:
            try:
                hg_feat, feat_dirty = hg_feat_fut.result()
                hg_cache_dirty = hg_cache_dirty or feat_dirty
                hg_feat_cnt = len(hg_feat)
                for r in hg_feat:
                    merge_repo(seen, r)
            except Exception as e:
                print(f"警告: HelloGitHub 精选抓取失败: {e}")
        if not args.language and per_fresh:
            hg_vol = [
                dict(x, topics=list(x.get("topics") or []), buckets=list(x.get("buckets") or []), sources=list(x.get("sources") or []))
                for x in cached_per["items"]
            ]
            hg_vol_cnt = len(hg_vol)
            for r in hg_vol:
                merge_repo(seen, r)
        elif hg_vol_fut is not None:
            try:
                hg_vol = hg_vol_fut.result()
                hg_vol_cnt = len(hg_vol)
                if hg_vol:
                    hg_cache["periodical"] = {
                        "ts": time.time(),
                        "items": [
                            dict(x, topics=list(x.get("topics") or []), buckets=list(x.get("buckets") or []), sources=list(x.get("sources") or []))
                            for x in hg_vol
                        ],
                    }
                    hg_cache_dirty = True
                for r in hg_vol:
                    merge_repo(seen, r)
            except Exception as e:
                print(f"警告: HelloGitHub 月刊抓取失败: {e}")
        if hg_iss_fut is not None:
            try:
                hg_iss = hg_iss_fut.result()
                if tok and hg_iss:
                    enrich_repo_stats(hg_iss, api_headers, today)
                hg_iss_filtered = [
                    r for r in hg_iss
                    if (not r.get("_archived")) and (any("已收录" in t for t in r["topics"]) or r["total_stars"] >= 30 or not tok)
                ]
                hg_iss_cnt = len(hg_iss_filtered)
                for r in hg_iss_filtered:
                    merge_repo(seen, r)
            except Exception as e:
                print(f"警告: HelloGitHub 投稿抓取失败: {e}")
        if hn_fut is not None:
            try:
                hn_items = hn_fut.result()
                hn_cnt = len(hn_items)
                for r in hn_items:
                    merge_repo(seen, r)
            except Exception as e:
                print(f"警告: Hacker News 抓取失败: {e}")

    candidates = [r for r in seen.values() if not is_noise_repo(r)]
    if not candidates:
        print("未采集到任何 GitHub 项目，中止")
        return 1

    if tok:
        pre_sorted = sorted(candidates, key=lambda r: -(r["stars_today"] or r["stars_avg"] or r["hn_points"] or (50 if r.get("desc_zh_curated") else 0)))
        enrich_targets = pre_sorted[: min(len(pre_sorted), max(args.count + 40, 140))]
        enrich_repo_stats(enrich_targets, api_headers, today)
        candidates = [r for r in pre_sorted if not r.get("_archived") and not is_noise_repo(r)]

    main_candidates = [r for r in candidates if not is_adult_repo(r)]
    adult_candidates = [r for r in candidates if is_adult_repo(r)]
    for r in adult_candidates:
        r["is_adult"] = True
        if "18+ / 无审查" not in r["buckets"]:
            r["buckets"].append("18+ / 无审查")

    main_repos = select_balanced(main_candidates, args.count, today)
    adult_repos = sorted(
        adult_candidates,
        key=lambda r: -(r["stars_today"] or r["stars_avg"] or r["total_stars"]),
    )[:25]
    # 往期馆藏反查：仅为主榜英文入选项目补全 HelloGitHub 往期中文解读、截图与 7 日曲线
    if not args.language:
        hg_arch_cnt, match_dirty = cross_match_hellogithub(main_repos, seen, hg_cache)
        hg_cache_dirty = hg_cache_dirty or match_dirty
    if hg_cache_dirty:
        save_hg_cache(hg_cache)

    # 只为刚刚尚未补全过详情的入选项目补一次（避免重复请求）
    if tok:
        enrich_repo_stats(main_repos + adult_repos, api_headers, today)

    # 若补全后新增命中的 18+ / 无审查项目，立即迁移并从主榜候补中补位，保证主榜数量准确
    final_main: list[dict] = []
    extra_adult: list[dict] = []
    for r in main_repos:
        if is_adult_repo(r):
            r["is_adult"] = True
            if "18+ / 无审查" not in r["buckets"]:
                r["buckets"].append("18+ / 无审查")
            extra_adult.append(r)
        else:
            final_main.append(r)
    if extra_adult:
        used_keys = {r["full_name"].lower() for r in final_main} | {r["full_name"].lower() for r in adult_repos} | {r["full_name"].lower() for r in extra_adult}
        for cand in main_candidates:
            if len(final_main) >= args.count:
                break
            ck = cand["full_name"].lower()
            if ck not in used_keys and not is_adult_repo(cand):
                final_main.append(cand)
                used_keys.add(ck)
        adult_repos = sorted(adult_repos + extra_adult, key=lambda r: -(r["stars_today"] or r["stars_avg"] or r["total_stars"]))[:25]
    main_repos = final_main
    repos = main_repos + adult_repos

    for r in repos:
        r["is_adult"] = bool(r.get("is_adult")) or is_adult_repo(r)
        r["category"] = infer_category(r)
        if r["stars_today"] == 0 and r["stars_avg"] == 0 and r["total_stars"] > 0 and r.get("created_at"):
            try:
                age_days = max(1, (today - date.fromisoformat(r["created_at"])).days)
                r["stars_avg"] = max(1, round(r["total_stars"] / age_days))
            except ValueError:
                pass

    here = Path(__file__).resolve().parent
    delta_cnt = apply_history_deltas(repos, today, [here / "daily", here / "20260316_test" / "data"])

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
        rate_str = f"今日 +{r['stars_today']} 星" if r["stars_today"] > 0 else f"日均 +{r['stars_avg']} 星"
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
        dyn_parts = []
        if r.get("is_new_entry"):
            dyn_parts.append("新入榜")
        if r.get("star_delta") is not None and r["star_delta"] > 0:
            dyn_parts.append(f"较前日+{r['star_delta']}★")
        if r.get("streak_days", 1) > 1:
            dyn_parts.append(f"连续{r['streak_days']}天")
        if r.get("rank_delta") is not None and r["rank_delta"] >= 2:
            dyn_parts.append(f"跃升↑{r['rank_delta']}")
        if dyn_parts:
            lines.append(f"    动态: {' | '.join(dyn_parts)}")
        if r["topics"]:
            lines.append(f"    标签: {', '.join(r['topics'])}")
        if r.get("title_zh"):
            lines.append(f"    看点: {r['title_zh']}")
        if r.get("highlights"):
            lines.append(f"    亮点: {r['highlights']}")
        feat_parts = []
        if r.get("is_adult"):
            feat_parts.append("18+ / 无审查")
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
        if r.get("hg_spark"):
            lines.append(f"    曲线: {','.join(str(v) for v in r['hg_spark'])}")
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
        f"GitHub 发掘 {len(main_repos)} 个主榜项目 + {len(adult_repos)} 个 18+/无审查项目（候选池 {len(seen)}，"
        f"Trending {trending_ok}/{len(langs)}，Search {api_ok}/8，"
        f"HG精选 {hg_feat_cnt} / 月刊 {hg_vol_cnt} / 投稿 {hg_iss_cnt} / 馆藏匹配 {hg_arch_cnt}，"
        f"HN {hn_cnt}，跨日增星 {delta_cnt}）"
    )
    print(f"输出: {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
