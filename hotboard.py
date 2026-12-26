# -*- coding: utf-8 -*-
"""全网热点汇总总榜：免登录聚合 B站 / 抖音 / 微博 / 知乎，自动跨平台去重、主题分类并保留全部直达链接。

用法:
    python hotboard.py -o daily/2026-12-25/全网_热点汇总.txt
    python hotboard.py --self-test
"""

import argparse
import math
import re
import sys
import time
import unicodedata
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote

import httpx

try:
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass

PLATFORMS = [
    ("bilibili", "B站"),
    ("douyin", "抖音"),
    ("weibo", "微博"),
    ("zhihu", "知乎"),
]

UA_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Referer": "https://www.bilibili.com/",
}

STOP_RE = re.compile(
    r"(如何看待|怎么看待|怎么看|怎么样|为什么|为何|是什么|是不是|能不能|有哪些|有哪些值得|"
    r"大结局|播出|最新|回应|发声|曝光|冲上热搜|引发热议|热议|官方|网友|视频|画面|消息|"
    r"正式|突然|刚刚|今日|今天|昨日|近日|今年|明年|符合你的预期吗|你怎么看|有什么影响|"
    r"20\d{2}年?(?:度|份)?|年度回忆|年度总结|年度)"
)
STRIP_PUNCT_RE = re.compile(r"[\s#＃【】\[\]()（）《》“”\"'‘’!！?？:：;；,，。.、—\-_~～|+]+")
GENERIC_TOKENS = {
    "中国", "美国", "日本", "世界", "全球", "网友", "男子", "女子", "小伙", "老人", "孩子",
    "公司", "官方", "平台", "问题", "原因", "情况", "方式", "结果", "事件", "市场", "时代",
    "小时", "今天", "今年", "可以", "自己", "什么", "如何", "怎么", "为何", "是否", "已经",
    "真的", "还是", "进行", "成为", "发布", "出现", "开始", "发展", "表示", "称已", "直播",
    "20", "2025", "2026", "2027", "年度", "回忆", "总结", "计划", "通知", "一个", "我们",
}
URL_RE = re.compile(r"https?://\S+")

CATEGORY_RULES = [
    ("科技数码", [
        "ai", "gpt", "claude", "deepseek", "kimi", "gemini", "openai", "anthropic", "spacex", "大模型", "智能体", "人工智能",
        "豆包", "mitnc", "开源", "芯片", "英伟达", "显卡", "半导体", "手机", "iphone", "苹果", "华为",
        "小米", "oppo", "vivo", "鸿蒙", "澎湃", "雷军", "软件", "编程", "代码", "github", "算法",
        "机器人", "具身", "数码", "电脑", "windows", "macos", "linux", "航天", "火箭", "卫星", "月球",
        "火星", "量子", "新能源", "电动汽车", "特斯拉", "比亚迪", "奥迪", "享界", "问界", "理想", "蔚来",
        "奔驰", "宝马", "智驾", "自动驾驶", "无人机", "互联网", "科学科普", "细胞", "基因", "脑机",
    ]),
    ("国际时政", [
        "特朗普", "希拉里", "拜登", "普京", "泽连斯基", "俄乌", "停火", "战备", "古巴", "伊朗", "以色列",
        "中东", "加沙", "乌克兰", "俄罗斯", "欧盟", "北约", "联合国", "外交", "国防", "军事", "制裁",
        "贸易战", "出口管制", "国会", "总统", "首相", "外交部", "关税", "战争", "激战",
    ]),
    ("财经商业", [
        "经济", "民营", "股市", "a股", "港股", "美股", "基金", "黄金", "外汇", "汇率", "央行", "利率",
        "房价", "楼市", "买房", "租房", "消费", "补贴", "通胀", "银行", "保险", "裁员", "开除", "辞职",
        "工资", "薪酬", "年终奖", "职场", "加班", "企业", "品牌", "营收", "利润", "市值", "上市", "融资",
        "收购", "售后", "维修", "机车", "外卖", "电商", "涨价", "司机", "订单", "营收", "京东", "阿里",
        "腾讯", "字节", "拼多多", "美团", "有钱人",
    ]),
    ("社会民生", [
        "法律", "法院", "法庭", "法官", "律师", "判决", "无罪", "羁押", "拆迁", "举报", "投诉", "泄露",
        "教体局", "村委会", "警方", "公安", "刑拘", "立案", "诈骗", "犯罪", "事故", "车祸", "救火", "火灾",
        "地震", "暴雪", "极端天气", "白灾", "暴雨", "台风", "预警", "灾害", "医院", "医生", "医保", "医疗",
        "疾病", "癌症", "淋巴瘤", "ct", "身亡", "轻生", "自杀", "病痛", "员工", "试管婴儿", "生育", "怀孕", "结婚", "订婚", "退婚", "学校",
        "大学", "高校", "学院", "经管", "教育", "老师", "学生", "考研", "高考", "考试", "毕业", "交通",
        "地铁", "高铁", "高速", "航空", "航班", "运河", "通航", "政策", "举措", "国务院", "民生", "养老",
        "社保", "住房", "食品", "安全", "污染", "环保", "合法饲养",
    ]),
    ("文娱影视", [
        "春晚", "小品", "相声", "电影", "电视剧", "韩剧", "短剧", "综艺", "真人秀", "剧版", "大结局", "后会友期",
        "演员", "导演", "明星", "艺人", "歌手", "演唱会", "音乐", "新歌", "专辑", "翻唱", "票房",
        "官宣", "恋情", "分手", "离婚", "和好", "塌房", "沈腾", "马天宇", "张萌", "许飞", "厉娜",
        "金晨", "王楚然", "网红", "增粉", "鬼畜", "舞蹈", "动漫", "番剧", "国漫", "动画", "漫画", "咒术",
        "镇魂街", "美国队长", "复联", "复仇者", "哈利·波特", "哈利波特", "漫威", "小说", "书展", "海底捞", "午餐肉", "安利",
    ]),
    ("游戏二次元", [
        "游戏", "原神", "鸣潮", "绝区零", "星穹铁道", "星铁", "崩坏", "王者", "王者荣耀", "和平精英",
        "英雄联盟", "lol", "lpl", "blg", "t1", "dota", "cs2", "无畏契约", "steam", "switch", "任天堂",
        "ps5", "黑神话", "宝可梦", "二创", "手书", "cos", "cosplay", "电竞", "电子竞技", "战队", "选手",
        "皮肤", "抽卡", "试玩", "不完全燃烧", "单机", "npc",
    ]),
    ("体育生活", [
        "nba", "cba", "国足", "足球", "篮球", "男篮", "女篮", "湖人", "76人", "勇士", "凯尔特人", "骑士", "快船",
        "詹姆斯", "布朗尼", "父子对决", "圣诞大战", "董路", "黄健翔", "网球", "乒乓", "羽毛球", "游泳", "奥运",
        "金牌", "世界杯", "联赛", "冠军", "三连冠", "运动会", "续约", "尼克斯", "唐斯", "c罗", "梅西",
        "黄雅琼", "马拉松", "健身", "减脂", "减肥", "美食", "食谱", "做饭", "火锅", "咖啡", "奶茶",
        "旅游", "旅行", "景区", "拍照", "穿搭", "护肤", "化妆", "猫咪", "小猫", "狗狗", "宠物", "冬天",
        "玩雪", "热雪", "冰雪", "保暖", "宝宝", "回忆", "跨年",
    ]),
]

TNAME_TO_CAT = {
    "游戏": "游戏二次元", "电子竞技": "游戏二次元", "单机游戏": "游戏二次元", "手机游戏": "游戏二次元", "网络游戏": "游戏二次元",
    "音乐": "文娱影视", "音乐综合": "文娱影视", "原创音乐": "文娱影视", "舞蹈": "文娱影视", "影视": "文娱影视",
    "娱乐": "文娱影视", "鬼畜": "文娱影视", "鬼畜剧场": "文娱影视", "动画": "文娱影视", "MAD·AMV": "文娱影视", "国产动画": "文娱影视",
    "科技": "科技数码", "数码": "科技数码", "软件应用": "科技数码", "计算机技术": "科技数码", "汽车": "科技数码", "科学科普": "科技数码",
    "体育": "体育生活", "美食": "体育生活", "生活": "体育生活", "动物圈": "体育生活", "时尚": "体育生活", "旅游": "体育生活",
    "知识": "社会民生", "资讯": "社会民生",
}


def clean_text(s: str, max_len: int = 0) -> str:
    t = URL_RE.sub("", str(s or ""))
    t = re.sub(r"[\r\n\t]+", " ", t)
    t = re.sub(r"\s+", " ", t).strip()
    t = t.strip("#＃")
    if max_len > 0 and len(t) > max_len:
        t = t[:max_len].rstrip("，,；;、 ") + "…"
    return t


def normalize_for_dedup(title: str) -> str:
    t = unicodedata.normalize("NFKC", str(title or "")).lower()
    t = STOP_RE.sub("", t)
    t = STRIP_PUNCT_RE.sub("", t)
    return t


def char_bigrams(s: str) -> set[str]:
    if len(s) < 2:
        return set()
    return {s[i:i + 2] for i in range(len(s) - 1) if s[i:i + 2] not in GENERIC_TOKENS}


def lcs_len(a: str, b: str) -> int:
    """最长公共子串长度（用于捕获「后会友期 耍我」与「后会友期大结局播出…」）。"""
    if not a or not b:
        return 0
    if len(a) > len(b):
        a, b = b, a
    best = 0
    for i in range(len(a)):
        max_possible = min(len(a) - i, len(b))
        if max_possible <= best:
            break
        for k in range(best + 1, max_possible + 1):
            sub = a[i:i + k]
            if sub in b:
                if sub not in GENERIC_TOKENS and not sub.isdigit():
                    best = k
            else:
                break
    return best


def is_same_topic(title_a: str, title_b: str) -> bool:
    na = normalize_for_dedup(title_a)
    nb = normalize_for_dedup(title_b)
    if not na or not nb:
        return False
    if na == nb:
        return True
    shorter = min(len(na), len(nb))
    if shorter >= 4 and (na in nb or nb in na):
        return True
    lc = lcs_len(na, nb)
    if lc >= 5 or (lc >= 4 and lc / shorter >= 0.45):
        return True
    ba = char_bigrams(na)
    bb = char_bigrams(nb)
    if not ba or not bb:
        return False
    inter = ba & bb
    if len(inter) >= 2 and len(inter) / len(ba | bb) >= 0.34:
        return True
    return False


def format_hot_value(raw_val: str, platform: str) -> str:
    s = clean_text(raw_val)
    if not s:
        return ""
    s = re.sub(r"^热度[:：]\s*", "", s)
    m = re.match(r"^(\d{5,})(播放|热度|观看)?$", s)
    if m:
        num = int(m.group(1))
        unit = m.group(2) or ("播放" if platform == "B站" else "热度")
        return f"{num / 10000:.1f}万{unit}"
    return s.replace("万热度", "万热度")


def _kw_match(kw: str, text: str) -> bool:
    if kw.isascii() and len(kw) <= 3:
        return bool(re.search(rf"(?<![a-z0-9]){re.escape(kw)}(?![a-z0-9])", text))
    return kw in text


def classify_topic(title: str, summary: str = "", tname: str = "") -> str:
    text = (title + " " + (summary[:60] if summary else "")).lower()
    title_low = title.lower()
    best_cat, best_hits = "综合热点", 0
    for cat, kws in CATEGORY_RULES:
        hits = sum(1 for kw in kws if _kw_match(kw, text))
        hits += sum(1 for kw in kws if _kw_match(kw, title_low))
        if hits > best_hits:
            best_cat, best_hits = cat, hits
    if best_hits >= 1:
        return best_cat
    if tname and tname in TNAME_TO_CAT:
        return TNAME_TO_CAT[tname]
    return "综合热点"


def is_fresh_iso(ts_str: str, max_age_hours: int = 48) -> bool:
    if not ts_str:
        return True
    try:
        dt = datetime.fromisoformat(ts_str.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        age = datetime.now(timezone.utc) - dt
        return age <= timedelta(hours=max_age_hours)
    except ValueError:
        return True


def make_search_url(platform: str, title: str) -> str:
    q = quote(title)
    if platform == "微博":
        return f"https://s.weibo.com/weibo?q={q}"
    if platform == "抖音":
        return f"https://www.douyin.com/search/{q}?type=general"
    if platform == "知乎":
        return f"https://www.zhihu.com/search?type=content&q={q}"
    return f"https://search.bilibili.com/all?keyword={q}"


def rank_base_score(rank: int) -> float:
    return round(100.0 / (1.0 + 0.08 * max(0, rank - 1)), 1)


def http_get_json(client: httpx.Client, url: str, *, params: dict | None = None, headers: dict | None = None, timeout: int = 12, retries: int = 2) -> dict:
    last_exc: Exception | None = None
    for attempt in range(retries + 1):
        try:
            r = client.get(url, params=params, headers=headers, timeout=timeout)
            if r.status_code != 200:
                raise RuntimeError(f"HTTP {r.status_code}")
            return r.json()
        except Exception as exc:
            last_exc = exc
            if attempt < retries and isinstance(exc, (httpx.TransportError, ValueError)):
                time.sleep(1.2 * (attempt + 1))
                continue
            break
    raise RuntimeError(str(last_exc))


def fetch_uapis_platform(client: httpx.Client, api_type: str, label: str, limit: int = 25) -> list[dict]:
    data = http_get_json(client, "https://uapis.cn/api/v1/misc/hotboard", params={"type": api_type})
    if not is_fresh_iso(str(data.get("update_time") or "")):
        raise RuntimeError(f"数据已过期: {data.get('update_time')}")
    items = []
    for row in (data.get("list") or [])[:limit]:
        title = clean_text(row.get("title") or "")
        if not title:
            continue
        rank = int(row.get("index") or (len(items) + 1))
        url = str(row.get("url") or "").strip()
        if not url.startswith("http"):
            url = make_search_url(label, title)
        extra = row.get("extra") if isinstance(row.get("extra"), dict) else {}
        hot_raw = str(row.get("hot_value") or "").strip()
        summary = ""
        tname = ""
        if label == "B站":
            tname = clean_text(extra.get("tname") or "")
            owner = (extra.get("owner") or {}).get("name") or ""
            parts = [p for p in (f"UP {owner}" if owner else "", tname) if p]
            summary = " / ".join(parts)
        elif isinstance(extra.get("info"), list):
            for info_line in extra["info"]:
                s = clean_text(info_line)
                if not hot_raw and s.startswith("热度"):
                    hot_raw = s
                elif s and not s.startswith("热度") and s != title and not summary and len(s) >= 14:
                    summary = clean_text(s, 86)
        hot_text = format_hot_value(hot_raw, label) or f"热榜 #{rank}"
        items.append({
            "platform": label,
            "rank": rank,
            "title": title,
            "url": url,
            "hot_text": hot_text,
            "summary": summary,
            "tname": tname,
            "base_score": rank_base_score(rank),
        })
    return items


def parse_weibo_direct_payload(data: dict, limit: int = 25) -> list[dict]:
    if data.get("ok") != 1:
        raise RuntimeError(f"ok={data.get('ok')}")
    rows = (data.get("data") or {}).get("realtime") or []
    items = []
    for row in rows:
        if row.get("is_ad") or row.get("is_gov") or row.get("is_top"):
            continue
        title = clean_text(row.get("word") or row.get("note") or "")
        if not title:
            continue
        rank = len(items) + 1
        raw_hot = str(row.get("raw_hot") or row.get("num") or "").strip()
        hot_text = format_hot_value(raw_hot, "微博") if raw_hot else f"热榜 #{rank}"
        items.append({
            "platform": "微博",
            "rank": rank,
            "title": title,
            "url": make_search_url("微博", title),
            "hot_text": hot_text,
            "summary": clean_text(row.get("category") or "", 40),
            "tname": "",
            "base_score": rank_base_score(rank),
        })
        if len(items) >= limit:
            break
    return items


def fetch_weibo_direct(client: httpx.Client, limit: int = 25) -> list[dict]:
    data = http_get_json(client, "https://weibo.com/ajax/side/hotSearch", headers={"Referer": "https://weibo.com/"})
    return parse_weibo_direct_payload(data, limit)


def fetch_douyin_direct(client: httpx.Client, limit: int = 25) -> list[dict]:
    data = http_get_json(client, "https://www.douyin.com/aweme/v1/web/hot/search/list/", headers={"Referer": "https://www.douyin.com/"})
    rows = (data.get("data") or {}).get("word_list") or []
    items = []
    for row in rows:
        title = clean_text(row.get("word") or "")
        if not title:
            continue
        rank = len(items) + 1
        raw_hot = str(row.get("hot_value") or "").strip()
        hot_text = format_hot_value(raw_hot, "抖音") if raw_hot else f"热榜 #{rank}"
        items.append({
            "platform": "抖音",
            "rank": rank,
            "title": title,
            "url": make_search_url("抖音", title),
            "hot_text": hot_text,
            "summary": "",
            "tname": "",
            "base_score": rank_base_score(rank),
        })
        if len(items) >= limit:
            break
    return items


def fetch_zhihu_direct(client: httpx.Client, limit: int = 25) -> list[dict]:
    data = http_get_json(client, "https://api.zhihu.com/topstory/hot-lists/total", params={"limit": limit}, headers={"Referer": "https://www.zhihu.com/"})
    items = []
    for idx, row in enumerate((data.get("data") or [])[:limit], 1):
        tgt = row.get("target") or {}
        title = clean_text(tgt.get("title") or "")
        if not title:
            continue
        qid = tgt.get("id")
        url = f"https://www.zhihu.com/question/{qid}" if qid else make_search_url("知乎", title)
        detail = clean_text(row.get("detail_text") or "")
        excerpt = clean_text(tgt.get("excerpt") or "", 86)
        items.append({
            "platform": "知乎",
            "rank": idx,
            "title": title,
            "url": url,
            "hot_text": detail or f"热榜 #{idx}",
            "summary": excerpt,
            "tname": "",
            "base_score": rank_base_score(idx),
        })
    return items


def fetch_bili_direct(client: httpx.Client, limit: int = 25) -> list[dict]:
    d = http_get_json(client, "https://api.bilibili.com/x/web-interface/ranking/v2", params={"rid": 0, "type": "all"})
    if d.get("code") != 0:
        raise RuntimeError(f"code={d.get('code')}")
    items = []
    for idx, v in enumerate(((d.get("data") or {}).get("list") or [])[:limit], 1):
        title = clean_text(v.get("title") or "")
        bvid = v.get("bvid") or ""
        if not title:
            continue
        stat = v.get("stat") or {}
        view = int(stat.get("view") or 0)
        tname = clean_text(v.get("tname") or "")
        owner = (v.get("owner") or {}).get("name") or ""
        items.append({
            "platform": "B站",
            "rank": idx,
            "title": title,
            "url": f"https://www.bilibili.com/video/{bvid}" if bvid else make_search_url("B站", title),
            "hot_text": f"{view / 10000:.1f}万播放" if view >= 10000 else f"{view}播放",
            "summary": " / ".join(p for p in (f"UP {owner}" if owner else "", tname) if p),
            "tname": tname,
            "base_score": rank_base_score(idx),
        })
    return items


def _is_same_normalized(na: str, nb: str, ba: set[str], bb: set[str]) -> bool:
    if not na or not nb:
        return False
    if na == nb:
        return True
    shorter = min(len(na), len(nb))
    if shorter >= 4 and (na in nb or nb in na):
        return True
    if not (ba & bb):
        return False
    lc = lcs_len(na, nb)
    if lc >= 5 or (lc >= 4 and lc / shorter >= 0.45):
        return True
    inter = ba & bb
    return len(inter) >= 2 and len(inter) / len(ba | bb) >= 0.34


def merge_and_rank(raw_items: list[dict]) -> tuple[list[dict], int]:
    """跨平台聚类去重（bigram 倒排索引加速）、合并全部平台直达链接、自动主题分类与综合热度排序。"""
    clusters: list[dict] = []
    exact_idx: dict[str, int] = {}
    bg_idx: dict[str, list[int]] = defaultdict(list)
    merged_dups = 0

    for item in raw_items:
        na = normalize_for_dedup(item["title"])
        ba = char_bigrams(na)
        matched_i: int | None = exact_idx.get(na) if na else None

        if matched_i is None and ba:
            cand_ids: set[int] = set()
            for bg in ba:
                lst = bg_idx.get(bg)
                if lst:
                    cand_ids.update(lst)
            for ci in sorted(cand_ids):
                cl = clusters[ci]
                if any(_is_same_normalized(na, pna, ba, pba) for pna, pba in cl["_sigs"]):
                    matched_i = ci
                    break

        if matched_i is None:
            ci = len(clusters)
            clusters.append({
                "sources_raw": [item],
                "_sigs": [(na, ba)],
            })
            if na:
                exact_idx[na] = ci
            for bg in ba:
                bg_idx[bg].append(ci)
        else:
            merged_dups += 1
            cl = clusters[matched_i]
            cl["sources_raw"].append(item)
            cl["_sigs"].append((na, ba))
            if na and na not in exact_idx:
                exact_idx[na] = matched_i
            for bg in ba:
                lst = bg_idx[bg]
                if not lst or lst[-1] != matched_i:
                    lst.append(matched_i)

    results: list[dict] = []
    for cl in clusters:
        raws = cl["sources_raw"]
        # 主标题优先选最清晰、信息量更完整的表述（兼顾榜单排名靠前的知乎/微博/抖音/B站）
        def title_priority(x: dict) -> tuple[int, int, int]:
            plat_bonus = 1 if x["platform"] in ("知乎", "抖音", "微博") else 0
            return (1 if 8 <= len(x["title"]) <= 44 else 0, plat_bonus, -x["rank"])

        primary = max(raws, key=title_priority)
        summary = next((x["summary"] for x in raws if x.get("summary")), "")
        tname = next((x["tname"] for x in raws if x.get("tname")), "")

        # 每平台仅保留排名最靠前的一条代表链接，防止同平台刷屏
        by_plat: dict[str, dict] = {}
        for x in sorted(raws, key=lambda r: r["rank"]):
            if x["platform"] not in by_plat:
                by_plat[x["platform"]] = {
                    "platform": x["platform"],
                    "rank": x["rank"],
                    "url": x["url"],
                    "hot_text": x["hot_text"],
                }
        sources = sorted(by_plat.values(), key=lambda s: s["rank"])
        best_base = max(x["base_score"] for x in raws)
        # 跨平台共同上榜加权（每多 1 个平台 +18，封顶 100）
        score = round(min(100.0, best_base + 18.0 * (len(sources) - 1)), 1)
        cat = classify_topic(primary["title"], summary, tname)
        results.append({
            "title": primary["title"],
            "category": cat,
            "score": score,
            "summary": summary,
            "sources": sources,
            "primary_url": primary["url"],
            "cross_platform": len(sources) > 1,
        })

    results.sort(key=lambda r: (-int(r["cross_platform"]), -len(r["sources"]), -r["score"], r["sources"][0]["rank"]))
    for i, r in enumerate(results, 1):
        r["rank"] = i
    return results, merged_dups


def format_report(results: list[dict], raw_count: int, merged_dups: int, active_platforms: list[str]) -> str:
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    cat_cnt = Counter(r["category"] for r in results)
    cat_summary = " / ".join(f"{k}({v})" for k, v in cat_cnt.most_common())
    cross_cnt = sum(1 for r in results if r["cross_platform"])
    same_cnt = max(0, merged_dups - cross_cnt)
    lines = [
        "=" * 60,
        "全网热点汇总总榜（B站 / 抖音 / 微博 / 知乎 · 免登录去重）",
        f"平台数: {len(active_platforms)} ({', '.join(active_platforms)}) | 原始条目: {raw_count} | 去重后: {len(results)} | 合并重复: {merged_dups}（跨平台共热 {cross_cnt} / 同平台去重 {same_cnt}） | 生成时间: {now}",
        f"分类分布: {cat_summary}",
        "=" * 60,
        "",
    ]
    for r in results:
        cross_tag = " [跨平台共热]" if r["cross_platform"] else ""
        lines.append(f"#{r['rank']}  [{r['score']:.1f} 分]  [{r['category']}]{cross_tag}  {r['title']}")
        if r["summary"]:
            lines.append(f"    摘要: {r['summary']}")
        for s in r["sources"]:
            lines.append(f"    ↳ 来源: {s['platform']} #{s['rank']} ({s['hot_text']}) | {s['url']}")
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def run_self_test() -> int:
    sample = [
        {"platform": "微博", "rank": 1, "title": "后会友期 耍我", "url": "https://s.weibo.com/weibo?q=a", "hot_text": "热榜 #1", "summary": "", "tname": "", "base_score": rank_base_score(1)},
        {"platform": "知乎", "rank": 3, "title": "后会友期大结局播出，马天宇张萌没和好，怎么看？", "url": "https://www.zhihu.com/question/1", "hot_text": "311万热度", "summary": "大结局讨论", "tname": "", "base_score": rank_base_score(3)},
        {"platform": "抖音", "rank": 1, "title": "鸣潮二创已经卷到做电影了", "url": "https://www.douyin.com/search/m", "hot_text": "1194.1万热度", "summary": "", "tname": "", "base_score": rank_base_score(1)},
        {"platform": "微博", "rank": 2, "title": "三十项举措护航民营经济高质量发展", "url": "https://s.weibo.com/weibo?q=b", "hot_text": "热榜 #2", "summary": "", "tname": "", "base_score": rank_base_score(2)},
    ]
    merged, dups = merge_and_rank(sample)
    assert dups == 1 and len(merged) == 3, (dups, merged)
    top = merged[0]
    assert top["cross_platform"] and len(top["sources"]) == 2
    assert {s["platform"] for s in top["sources"]} == {"微博", "知乎"}
    assert all(s["url"].startswith("https://") for s in top["sources"])
    assert any(r["category"] == "游戏二次元" for r in merged)
    assert any(r["category"] == "财经商业" for r in merged)
    assert not is_fresh_iso("2026-10-27T07:16:45.661Z", 48)
    assert not is_same_topic("查看你的抖音2026年度回忆", "京东2026年年终奖发放计划通知")
    wb_sample = {
        "ok": 1,
        "data": {"realtime": [
            {"word": "广告词条", "num": 999999, "is_ad": 1},
            {"word": "AI开源新进展", "num": 500000},
        ]},
    }
    wb_parsed = parse_weibo_direct_payload(wb_sample, 10)
    assert len(wb_parsed) == 1 and wb_parsed[0]["title"] == "AI开源新进展"
    assert classify_topic("How to lower cost of main action") == "综合热点"
    assert classify_topic("76人大胜湖人") == "体育生活"
    assert classify_topic("詹姆斯布朗尼首次父子对决") == "体育生活"
    assert classify_topic("OpenAI 发布 GPT-Ada 模型") == "科技数码"
    print("hotboard self-test passed")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="全网热点汇总总榜（B站 / 抖音 / 微博 / 知乎）")
    ap.add_argument("--per-platform", type=int, default=25, help="每个平台抓取条数")
    ap.add_argument("-o", "--output", default=None, help="输出 TXT 路径")
    ap.add_argument("--self-test", action="store_true", help="运行去重、分类与保鲜自检")
    args = ap.parse_args()

    if args.self_test:
        return run_self_test()

    raw_items: list[dict] = []
    active_platforms: list[str] = []
    direct_fetchers = {
        "B站": fetch_bili_direct,
        "抖音": fetch_douyin_direct,
        "微博": fetch_weibo_direct,
        "知乎": fetch_zhihu_direct,
    }

    def fetch_plat(spec: tuple[str, str]) -> tuple[str, list[dict]]:
        api_type, label = spec
        got: list[dict] = []
        with httpx.Client(headers=UA_HEADERS, follow_redirects=True) as client:
            try:
                got = direct_fetchers[label](client, args.per_platform)
                if not got:
                    raise RuntimeError("返回为空")
                print(f"[{label}] 获取 {len(got)} 条（直连）", flush=True)
            except Exception as exc:
                print(f"[{label}] 直连失败({exc})，尝试 uapis 备源…", flush=True)
                try:
                    got = fetch_uapis_platform(client, api_type, label, args.per_platform)
                    if got:
                        print(f"[{label}] 备源成功获取 {len(got)} 条（uapis）", flush=True)
                except Exception as exc2:
                    print(f"[{label}] 备源失败: {exc2}", flush=True)
        return label, got

    with ThreadPoolExecutor(max_workers=len(PLATFORMS)) as pool:
        for label, got in pool.map(fetch_plat, PLATFORMS):
            if got:
                active_platforms.append(label)
                raw_items.extend(got)

    if not raw_items:
        print("错误: 全部平台均未获取到有效实时热点")
        return 1

    results, merged_dups = merge_and_rank(raw_items)
    report = format_report(results, len(raw_items), merged_dups, active_platforms)

    out_path = Path(args.output) if args.output else (Path(__file__).resolve().parent / "daily" / datetime.now().strftime("%Y-%m-%d") / "全网_热点汇总.txt")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(report, encoding="utf-8")
    print(f"汇总完成: {len(active_platforms)} 平台 / 原始 {len(raw_items)} 条 -> 去重 {len(results)} 条 (合并 {merged_dups} 组)")
    print(f"输出: {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
