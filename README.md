# 评论区日报 · 跨平台热评与开源雷达

每日自动采集 **小红书** 热门笔记评论、**B站** 热门视频高赞评论与去噪弹幕，联动 **GitHub Trending · 细分赛道 · HelloGitHub（精选 / 月刊 / 投稿 / 馆藏反查）· Hacker News** 四路开源情报，生成 TXT 日报与杂志级静态站点（兼容 GitHub Pages 与本地双击 `file:///`），并支持**往期归档翻阅**。

## 每日产出（`data/YYYY-MM-DD/`）

| 日报 | 内容 | 当前筛选标准 |
|---|---|---|
| `全网_热点汇总.txt` | B站 / 抖音 / 微博 / 知乎 免登录热榜汇总 | 跨平台聚类去重、7+1 主题分类、合并保留全部直达链接 |
| `小红书_经典高赞.txt` | 热度排序爆款笔记评论（默认跳过，`--with-xhs` 手动启用） | `≥50 赞`，清理表情码、截短多行标题、单帖限 2 条 |
| `小红书_今日最新.txt` | 时间排序新笔记评论（默认跳过，`--with-xhs` 手动启用） | `≥10 赞` + 近 24 小时，缺失当日文件时拒绝复用陈旧缓存 |
| `B站_热门弹幕.txt` | 50 个热门/榜视频弹幕聚合 | `≥10 次`，繁简/标点归一化，过滤干杯模板、风控提示及刷屏词 |
| `B站_高赞评论.txt` | 50 个热门/榜视频热评 | `≥30 赞`，屏蔽推广链接与超短灌水，单视频限 2 条 |
| `GitHub_热门项目.txt` | 四路开源雷达（默认 Top 100） | Trending + Search + HelloGitHub 全辑 + HN + 7 日曲线与历史增量 |

## 仓库结构

```text
daily_run.py           # 每日采集编排入口（默认全免登录；--with-xhs 手动补采小红书）
hotboard.py            # 全网热点汇总总榜（B站 / 抖音 / 微博 / 知乎，去重+分类+多链）
mc_comment_filter.py   # 小红书评论清洗与日期护栏（--expected-date）
bili_danmaku.py        # B站热门视频弹幕采集、归一化聚合与去噪
bili_comments.py       # B站高赞评论采集与推广过滤
github_trending.py     # 多源开源雷达（Trending / Search / HelloGitHub / HN / 历史增量）
sync_to_github.py      # 日报解析 → 注入 index.html + 导出往期归档 → 镜像 → commit/push
gh_desc_zh.json        # 可选中文简介覆盖映射
index.html             # 杂志式主页面（含 SYNC:HERO / SYNC:DATA 锚点与往期切换）
assets/app.css         # 银石纸 / 暖宣纸 / 暗室三色温排版样式
assets/app.js          # 状态渲染、筛选搜索、编辑部头条、收藏清单与往期切换
assets/charts.js       # ECharts SVG 图表（高赞对比 / 弹幕占比 / 双对数开源象限）
assets/issues/*.js     # 近 30 期归档静态脚本（兼容 file:/// 零 CORS 加载）
data/YYYY-MM-DD/       # 每日原始 TXT 归档
.nojekyll              # 防止 GitHub Pages Jekyll 忽略 _shared/ 资源目录
```

## 快速开始

```bash
# 1. 安装依赖
pip install -r requirements.txt

# 2. 小红书依赖 MediaCrawler（单独 clone，不入库）
git clone https://github.com/NanmiCoder/MediaCrawler.git
pip install -r MediaCrawler/requirements.txt

# 3. 执行每日采集并自动同步上线（默认 0 登录、0 弹窗）
python daily_run.py

# 如需手动扫码补采小红书评论
python daily_run.py --with-xhs --keywords "手机"

# 4. 仅同步当日数据（不推送）或运行自检
python sync_to_github.py --date 2026-12-25 --no-push
python hotboard.py --self-test
python github_trending.py --self-test
python sync_to_github.py --self-test
```

## 核心特性

- **零构建与双端可用**：纯静态 HTML/CSS/JS，无打包器、无 ES Module、无 `fetch`，直接双击 `index.html` 或部署 GitHub Pages 均可完整运行（包含图表与近 30 期归档切换）。
- **四路开源雷达**：聚合 GitHub Trending、细分赛道搜索、HelloGitHub（精选 / 月刊 / 投稿 / 馆藏反查与预览图）以及 Hacker News 热议，支持通道、领域、语言、新入榜、中文、有图览、本地收藏筛选与排序。
- **诚实空态与去噪**：小红书当日无符合阈值新帖时保留空态说明，不混入旧缓存；所有推广链接、原始表情码和干杯刷屏弹幕在入库与展示双层清理。
- **快捷交互**：页眉右上角内置 `Google` 快捷入口、`版式` 阅读下拉（纸张色温 / 字号 / 默认条数）与暗室切换；按 `/` 直达全站检索，筛选为空时支持一键重置。

## 声明

数据经由公开接口采集，仅供学习研究，请遵守各平台服务条款。
