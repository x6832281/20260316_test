(function () {
  // --- Chart 1: 今日全站最高赞评论 TOP 10 (sync_to_github.py 兼容数组) ---
  var topComments = [
    {"name": "来都来了，那就看看正片吧~https://www.bilibili.com/ba…", "value": 5507, "platform": "B站", "url": "https://www.bilibili.com/video/BV16EmUz3EH1"},
    {"name": "放这里", "value": 5404, "platform": "B站", "url": "https://www.bilibili.com/video/BV1QumRzrEja"},
    {"name": "可以教凡凡用豆包了[吃瓜]", "value": 4765, "platform": "B站", "url": "https://www.bilibili.com/video/BV1yUmZzrEgh"},
    {"name": "人类和妖精开战 小黑：站对的一边 鹿野：站妖精这边 无限：站中间，抽两边", "value": 4655, "platform": "B站", "url": "https://www.bilibili.com/video/BV16XmdzcE5L"},
    {"name": "我想发", "value": 4600, "platform": "B站", "url": "https://www.bilibili.com/video/BV1QVUhzyEVs"},
    {"name": "我是灵巧、远见、奥术、精准、奇迹五灵根，我是不是废了？", "value": 4270, "platform": "B站", "url": "https://www.bilibili.com/video/BV1coUazNE1U"},
    {"name": "没丢份儿[热]", "value": 4100, "platform": "B站", "url": "https://www.bilibili.com/video/BV1hGmoz7Ewa"},
    {"name": "昨天重温了一遍，之前都以为看到现在的小黑想到无线对自己小时候的照顾，昨天看才明白…", "value": 3806, "platform": "B站", "url": "https://www.bilibili.com/video/BV16XmdzcE5L"},
    {"name": "他在隐秘的角落真的是本色出演", "value": 3320, "platform": "B站", "url": "https://www.bilibili.com/video/BV1yUmZzrEgh"},
    {"name": "我了解现在的娱乐明星，一般通过两个渠道，一是舆情，二是警情[笑哭]", "value": 2620, "platform": "B站", "url": "https://www.bilibili.com/video/BV1yUmZzrEgh"}
  ].reverse();

  // --- Chart 2: B站热门弹幕频次 TOP 12 ---
  var danmaku = [
    {"name": "古人", "value": 635},
    {"name": "甜甜甜", "value": 489},
    {"name": "拜登", "value": 228},
    {"name": "哔哩哔哩 - ( ゜- ゜)つロ 乾杯~", "value": 224},
    {"name": "哔哩哔哩(゜-゜)つロ干杯~-bilibili", "value": 169},
    {"name": "未识别到人脸", "value": 113},
    {"name": "火钳刘明", "value": 61},
    {"name": "难说", "value": 55},
    {"name": "反弹", "value": 54},
    {"name": "这是好事啊", "value": 47},
    {"name": "系统识别你的操作环境存在风险，为保证账号安全，请…", "value": 43},
    {"name": "哔哩哔哩（゜-゜）つロ 干杯~bilibili", "value": 41}
  ].reverse();

  // --- Chart 3: GitHub Trending 今日新增星数 TOP 10 ---
  var ghTrending = [
    {"name": "walidboulanouar/freefall", "value": 7776, "lang": "Python", "total": "31,104"},
    {"name": "anthropics/rattle", "value": 5428, "lang": "Rust", "total": "10,857"},
    {"name": "jonathanmuller/NoModem", "value": 1388, "lang": "C", "total": "2,776"},
    {"name": "mattpocock/skills", "value": 1243, "lang": "Shell", "total": "352,180"},
    {"name": "shanraisshan/claude-code-best-practice", "value": 1184, "lang": "HTML", "total": "73,684"},
    {"name": "saadkamal/opensky", "value": 1152, "lang": "JavaScript", "total": "5,758"},
    {"name": "openai/plugins", "value": 1136, "lang": "JavaScript", "total": "12,061"},
    {"name": "stefaniaeth2/uncensored-ai-photo-video-generator", "value": 960, "lang": "—", "total": "960"},
    {"name": "lymvista/DeskDive", "value": 860, "lang": "Rust", "total": "3,438"},
    {"name": "commaai/openpilot", "value": 719, "lang": "Python", "total": "65,879"}
  ].reverse();

  var chart1 = null, chart2 = null, chart3 = null;

  function escHtml(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function cut(s, n) {
    return s.length > n ? s.slice(0, n) + '…' : s;
  }

  function getChartSources() {
    var dd = window.__DAILY_DATA__;
    if (!dd) {
      return {
        top10: topComments.slice(),
        dm12: danmaku.slice().reverse(),
        ghList: ghTrending.slice().map(function (g) {
          return {
            repo: g.name,
            stars_today: g.value,
            total_stars: Number(String(g.total || '0').replace(/,/g, '')) || 1000,
            forks: 1000,
            lang: g.lang,
            url: 'https://github.com/' + g.name
          };
        })
      };
    }

    var merged = [];
    (dd.xhs || []).forEach(function (e) {
      merged.push({ name: e.content, value: e.likes, platform: '小红书', url: e.url || '' });
    });
    (dd.bili || []).forEach(function (e) {
      merged.push({ name: e.content, value: e.likes, platform: 'B站', url: e.url || '' });
    });
    merged.sort(function (a, b) { return b.value - a.value; });
    var top10 = merged.slice(0, 10).reverse();

    var dm12 = (dd.danmaku || []).slice(0, 12).map(function (d) {
      return { name: d.text, value: d.count };
    });

    var ghList = (dd.github || []).slice();
    return { top10: top10, dm12: dm12, ghList: ghList };
  }

  function renderCharts() {
    if (typeof echarts === 'undefined') return;
    var cs = getComputedStyle(document.documentElement);
    var ink = (cs.getPropertyValue('--ink') || '#181A1C').trim();
    var muted = (cs.getPropertyValue('--muted') || '#4A4E54').trim();
    var card = (cs.getPropertyValue('--card') || '#FAFAF6').trim();
    var ruleLight = (cs.getPropertyValue('--rule-light') || '#D7D7CE').trim();
    var xhs = (cs.getPropertyValue('--xhs') || '#B42318').trim();
    var bili = (cs.getPropertyValue('--bili') || '#1D5C96').trim();
    var gh = (cs.getPropertyValue('--gh') || '#5A459C').trim();
    var marker = (cs.getPropertyValue('--marker') || '#F2CC3D').trim();
    var theme = document.documentElement.getAttribute('data-theme') || 'light';

    var src = getChartSources();
    var isMobile = window.innerWidth < 600;
    var labelFont = "-apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif";
    var tooltipStyle = {
      backgroundColor: card,
      borderColor: ink,
      borderWidth: 1,
      padding: [10, 14],
      textStyle: { color: ink, fontSize: 13 }
    };

    // --- Chart 1: 全站高赞评论 TOP 10 ---
    var el1 = document.getElementById('chart-top-comments');
    if (el1) {
      if (!chart1) {
        chart1 = echarts.init(el1, null, { renderer: 'svg' });
        chart1.on('click', function (p) {
          if (p.data && p.data.url) window.open(p.data.url, '_blank', 'noopener');
        });
      }
      chart1.setOption({
        animation: false,
        tooltip: Object.assign({ trigger: 'axis' }, tooltipStyle, {
          formatter: function (ps) {
            var p = ps[0];
            var col = p.data.platform === '小红书' ? xhs : bili;
            return '<b style="color:' + col + '">' + escHtml(p.data.platform) + ' · ♥ ' + p.value.toLocaleString() + '</b><br>' +
              '<span style="display:inline-block;max-width:320px;white-space:normal;line-height:1.5;margin-top:4px">' + escHtml(p.data.full) + '</span>';
          }
        }),
        grid: { left: 8, right: isMobile ? 54 : 64, top: 10, bottom: 20, containLabel: true },
        xAxis: {
          type: 'value',
          axisLabel: { color: muted, fontFamily: labelFont, fontSize: 12 },
          splitLine: { lineStyle: { color: ruleLight } }
        },
        yAxis: {
          type: 'category',
          data: src.top10.map(function (d) { return cut(d.name, isMobile ? 11 : 20); }),
          axisLabel: { color: ink, fontSize: 12.5, fontFamily: labelFont },
          axisLine: { lineStyle: { color: ink } },
          axisTick: { show: false }
        },
        series: [{
          type: 'bar',
          barMaxWidth: 18,
          data: src.top10.map(function (d) {
            return {
              value: d.value,
              full: d.name,
              platform: d.platform,
              url: d.url || '',
              itemStyle: { color: d.platform === '小红书' ? xhs : bili }
            };
          }),
          label: {
            show: true,
            position: 'right',
            color: ink,
            fontFamily: labelFont,
            fontSize: 12,
            formatter: function (p) { return p.value.toLocaleString(); }
          }
        }]
      }, true);
    }

    // --- Chart 2: B站热门弹幕面积占比 (Treemap) ---
    var el2 = document.getElementById('chart-danmaku');
    if (el2) {
      if (!chart2) {
        chart2 = echarts.init(el2, null, { renderer: 'svg' });
      }
      var isDark = theme === 'dark';
      chart2.setOption({
        animation: false,
        tooltip: Object.assign({ trigger: 'item' }, tooltipStyle, {
          formatter: function (p) {
            return '弹幕「<b>' + escHtml(p.data.full) + '</b>」<br>出现 <b>' + p.value.toLocaleString() + '</b> 次';
          }
        }),
        series: [{
          type: 'treemap',
          width: '100%',
          height: '100%',
          roam: false,
          nodeClick: false,
          breadcrumb: { show: false },
          itemStyle: { borderColor: card, borderWidth: 2, gapWidth: 2 },
          label: { show: true, fontSize: 12, lineHeight: 16, padding: [4, 5], overflow: 'truncate', ellipsis: '…' },
          itemStyle: { borderColor: card, borderWidth: 2, gapWidth: 3 },
          data: src.dm12.map(function (d, idx) {
            var bg, tc;
            if (isDark) {
              bg = idx === 0 ? '#EAECE8' : (idx < 4 ? marker : (idx < 8 ? '#2A303C' : '#1F242E'));
              tc = idx < 4 ? '#131518' : '#EAECE8';
            } else {
              bg = idx === 0 ? '#181A1C' : (idx < 4 ? marker : (idx < 8 ? '#E7DFC6' : '#DCE4EC'));
              tc = idx === 0 ? '#FAFAF6' : '#181A1C';
            }
            return {
              name: cut(d.name, 9),
              full: d.name,
              value: d.value,
              itemStyle: { color: bg },
              label: {
                color: tc,
                fontWeight: idx < 4 ? 700 : 500,
                formatter: idx < 6 ? '{b}\n{c}次' : '{b}'
              }
            };
          })
        }]
      }, true);
    }

    // --- Chart 3: GitHub 开源热度双对数象限（总星数 × 增长速度） ---
    var el3 = document.getElementById('chart-github');
    if (el3) {
      if (!chart3) {
        chart3 = echarts.init(el3, null, { renderer: 'svg' });
        chart3.on('click', function (p) {
          if (p.data && p.data.url) window.open(p.data.url, '_blank', 'noopener');
        });
      }
      var hgRegex = /^HelloGitHub/;
      chart3.setOption({
        animation: false,
        tooltip: Object.assign({ trigger: 'item' }, tooltipStyle, {
          formatter: function (p) {
            var d = p.data;
            var rateTxt = d.rawRate <= 0
              ? '人工精选（稳态）'
              : (d.isToday ? '今日新增 +' + d.rawRate.toLocaleString() + ' ★' : '日均 +' + d.rawRate.toLocaleString() + ' ★');
            return '<b style="color:' + d.ptCol + '">' + escHtml(d.repo) + '</b> (' + escHtml(d.lang) + ')<br>' +
              (d.titleZh ? '<span style="font-weight:700">' + escHtml(d.titleZh) + '</span><br>' : '') +
              rateTxt + ' / 总星 ' + d.rawStars.toLocaleString() +
              (d.forks ? ' / Fork ' + d.forks.toLocaleString() : '') +
              (d.hnPoints ? '<br>Hacker News ' + d.hnPoints + '▲' : '') +
              (d.created ? (d.hnPoints ? ' · ' : '<br>') + '建库 ' + escHtml(d.created) : '') +
              (d.buckets && d.buckets.length ? '<br>' + escHtml(d.buckets.join(' / ')) : '');
          }
        }),
        grid: { left: isMobile ? 44 : 58, right: 24, top: 28, bottom: 44 },
        xAxis: {
          type: 'log',
          min: 30,
          name: '全网总星数（对数坐标）',
          nameLocation: 'middle',
          nameGap: 26,
          nameTextStyle: { color: muted, fontSize: 12 },
          axisLabel: {
            color: muted,
            fontFamily: labelFont,
            fontSize: 12,
            formatter: function (v) { return v >= 10000 ? (v / 10000) + '万' : v.toLocaleString(); }
          },
          splitLine: { lineStyle: { color: ruleLight } }
        },
        yAxis: {
          type: 'log',
          min: 1,
          name: '日增 / 日均 ★（对数）',
          nameTextStyle: { color: muted, fontSize: 12 },
          axisLabel: {
            color: muted,
            fontFamily: labelFont,
            fontSize: 12,
            formatter: function (v) { return v >= 10000 ? (v / 10000) + '万' : v.toLocaleString(); }
          },
          splitLine: { lineStyle: { color: ruleLight } }
        },
        series: [{
          type: 'scatter',
          labelLayout: { hideOverlap: true, moveOverlap: 'shiftY' },
          markLine: {
            silent: true,
            symbol: 'none',
            lineStyle: { color: muted, type: 'dashed', opacity: 0.45 },
            label: { show: false },
            data: [{ xAxis: 5000 }, { yAxis: 200 }]
          },
          data: src.ghList.filter(function (g) { return (g.total_stars || 0) > 0; }).map(function (g) {
            var forks = g.forks || 100;
            var rawRate = g.stars_today > 0 ? g.stars_today : (g.stars_avg || 0);
            var buckets = g.buckets || [];
            var isHg = buckets.some(function (b) { return hgRegex.test(b); });
            var isFresh = buckets.indexOf('7天新锐') !== -1 || buckets.indexOf('14天潜质') !== -1 || buckets.indexOf('30天黑马') !== -1 || buckets.indexOf('极客硬件') !== -1;
            var isHn = buckets.indexOf('Hacker News') !== -1 || (g.hn_points || 0) > 0;
            var ptCol = isFresh ? xhs : (isHg ? bili : (isHn ? marker : gh));
            return {
              value: [Math.max(30, g.total_stars), Math.max(1, rawRate)],
              rawStars: g.total_stars,
              rawRate: rawRate,
              ptCol: isHn && !isFresh && !isHg ? ink : ptCol,
              repo: g.repo,
              titleZh: g.title_zh || '',
              lang: g.lang || '—',
              forks: forks,
              created: g.created || '',
              buckets: buckets,
              hnPoints: g.hn_points || 0,
              hgVotes: g.hg_votes || 0,
              isToday: g.stars_today > 0,
              url: g.url || ('https://github.com/' + g.repo),
              symbolSize: Math.max(9, Math.min(34, Math.sqrt(forks) * 0.22 + 7)),
              itemStyle: {
                color: ptCol,
                opacity: 0.86,
                borderColor: ink,
                borderWidth: 1.1
              }
            };
          }),
          label: {
            show: true,
            position: 'top',
            fontSize: 11.5,
            fontFamily: labelFont,
            color: ink,
            formatter: function (p) {
              var d = p.data;
              return (d.rawRate >= 1500 || d.rawStars >= 250000 || d.hnPoints >= 600 || d.hgVotes >= 40) ? d.repo.split('/')[1] : '';
            }
          }
        }]
      }, true);
    }
  }

  window.renderDailyCharts = renderCharts;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderCharts);
  } else {
    renderCharts();
  }

  window.addEventListener('resize', function () {
    if (chart1) chart1.resize();
    if (chart2) chart2.resize();
    if (chart3) chart3.resize();
  });

  var observer = new MutationObserver(function (mutations) {
    mutations.forEach(function (m) {
      if (m.attributeName === 'data-theme' || m.attributeName === 'data-font-scale') {
        renderCharts();
      }
    });
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-font-scale'] });
  window.addEventListener('themeChanged', renderCharts);
})();
