(function () {
  // --- Chart 1: 今日全站最高赞评论 TOP 10 (sync_to_github.py 兼容数组) ---
  var topComments = [
    {"name": "注意：机器人的三个部分是可以独立操纵移动的，也就是说你宏哥的雷霆大脑能同时开三线…", "value": 17616, "platform": "B站", "url": "https://www.bilibili.com/video/BV1KikCzdEk1"},
    {"name": "谢谢你们，愿意为素未谋面的孩子，认真写下回信。那些分享的经历、知识、勇气与热爱，…", "value": 16362, "platform": "B站", "url": "https://www.bilibili.com/video/BV1vjkXzhEKC"},
    {"name": "孩子们，我观测了114514种未来，无论在哪种未来，网易的运营都会带给我们无比的…", "value": 10802, "platform": "B站", "url": "https://www.bilibili.com/video/BV1QWkXzdEAe"},
    {"name": "这位是真可以在简历上写精通Excel[doge]", "value": 9522, "platform": "B站", "url": "https://www.bilibili.com/video/BV1bGC8zZEyL"},
    {"name": "这个哈气的样子做的也太像了，up主真是提示词大王", "value": 8090, "platform": "B站", "url": "https://www.bilibili.com/video/BV1TACczGEoD"},
    {"name": "如果村民真的这样，史蒂夫就要启动村支书模式了", "value": 7777, "platform": "B站", "url": "https://www.bilibili.com/video/BV1WGkSziEtC"},
    {"name": "影视飓风可以开一辑「回了一趟」系列，就去各位同事的家乡，回故乡看一看本土的人文风…", "value": 7608, "platform": "B站", "url": "https://www.bilibili.com/video/BV1BUCiztE9z"},
    {"name": "内置网易云[思考]", "value": 6805, "platform": "B站", "url": "https://www.bilibili.com/video/BV1QWkXzdEAe"},
    {"name": "以后只剩UP孤独的住在冰冷的大房子里，没人敢在上门[笑哭]", "value": 5994, "platform": "B站", "url": "https://www.bilibili.com/video/BV13zCvz1E9S"},
    {"name": "给信 （给信，谐音Genshin，也就是原神的英文名，令人忍俊不禁）", "value": 5330, "platform": "B站", "url": "https://www.bilibili.com/video/BV1vjkXzhEKC"}
  ].reverse();

  // --- Chart 2: B站热门弹幕频次 TOP 12 ---
  var danmaku = [
    {"name": "晚安", "value": 2292},
    {"name": "辛苦了，达妮卡", "value": 514},
    {"name": "我要玩归环", "value": 323},
    {"name": "达妮卡不歪，玩到关服！", "value": 276},
    {"name": "出必还愿", "value": 214},
    {"name": "给我资格", "value": 208},
    {"name": "你要好好长大，不要输给风，不要输给雨，不要输给冬…", "value": 185},
    {"name": "来支持了", "value": 181},
    {"name": "完全中国GTA", "value": 165},
    {"name": "这次一定", "value": 133},
    {"name": "麻枝準さん、ありがとう　麻枝準さん、ありがとう　…", "value": 129},
    {"name": "0115 上线期待", "value": 116}
  ].reverse();

  // --- Chart 3: GitHub Trending 今日新增星数 TOP 10 ---
  var ghTrending = [
    {"name": "magnitudedev/magnitude", "value": 1598, "lang": "Rust", "total": "14,852"},
    {"name": "hindsightai/hindsight", "value": 1573, "lang": "Python", "total": "68,376"},
    {"name": "BitterSecurity/Decepticon", "value": 601, "lang": "Python", "total": "9,973"},
    {"name": "PurpleDoubleD/locally-uncensored", "value": 504, "lang": "TypeScript", "total": "6,356"},
    {"name": "ruvnet/ruflo", "value": 465, "lang": "TypeScript", "total": "83,813"},
    {"name": "unslothai/unsloth", "value": 344, "lang": "Python", "total": "82,883"},
    {"name": "langbot-app/LangBot", "value": 265, "lang": "Python", "total": "20,637"},
    {"name": "ethanplusai/sellbird", "value": 264, "lang": "Python", "total": "9,819"},
    {"name": "XiaomingX/ai-money-maker-handbook", "value": 232, "lang": "CSS", "total": "9,732"},
    {"name": "elastic/elasticsearch", "value": 202, "lang": "Java", "total": "79,230"}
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
          label: { show: true, fontSize: 12.5, overflow: 'truncate', ellipsis: '…' },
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
                formatter: idx < 8 ? '{b}\n{c}次' : '{b}'
              }
            };
          })
        }]
      }, true);
    }

    // --- Chart 3: GitHub Trending 今日新增 × 总星数象限 ---
    var el3 = document.getElementById('chart-github');
    if (el3) {
      if (!chart3) {
        chart3 = echarts.init(el3, null, { renderer: 'svg' });
        chart3.on('click', function (p) {
          if (p.data && p.data.url) window.open(p.data.url, '_blank', 'noopener');
        });
      }
      chart3.setOption({
        animation: false,
        tooltip: Object.assign({ trigger: 'item' }, tooltipStyle, {
          formatter: function (p) {
            var d = p.data;
            return '<b style="color:' + gh + '">' + escHtml(d.repo) + '</b> (' + escHtml(d.lang) + ')<br>' +
              '今日新增 <b>+' + d.value[1].toLocaleString() + ' ★</b> / 总星 ' + d.value[0].toLocaleString() +
              (d.forks ? ' / Fork ' + d.forks.toLocaleString() : '');
          }
        }),
        grid: { left: isMobile ? 46 : 56, right: 24, top: 28, bottom: 44 },
        xAxis: {
          type: 'log',
          name: '全网总星数（对数坐标）',
          nameLocation: 'middle',
          nameGap: 26,
          nameTextStyle: { color: muted, fontSize: 12 },
          axisLabel: {
            color: muted,
            fontFamily: labelFont,
            fontSize: 12,
            formatter: function (v) { return v >= 10000 ? (v / 10000) + '万' : v; }
          },
          splitLine: { lineStyle: { color: ruleLight } }
        },
        yAxis: {
          type: 'value',
          name: '今日 +Star',
          nameTextStyle: { color: muted, fontSize: 12 },
          axisLabel: { color: muted, fontFamily: labelFont, fontSize: 12 },
          splitLine: { lineStyle: { color: ruleLight } }
        },
        series: [{
          type: 'scatter',
          labelLayout: { hideOverlap: true, moveOverlap: 'shiftY' },
          data: src.ghList.map(function (g) {
            var forks = g.forks || 1000;
            return {
              value: [Math.max(100, g.total_stars), g.stars_today],
              repo: g.repo,
              lang: g.lang || '—',
              forks: forks,
              url: g.url || ('https://github.com/' + g.repo),
              symbolSize: Math.max(12, Math.min(38, Math.sqrt(forks) * 0.25 + 8)),
              itemStyle: {
                color: g.stars_today >= 800 ? xhs : gh,
                opacity: 0.86,
                borderColor: ink,
                borderWidth: 1.2
              }
            };
          }),
          label: {
            show: true,
            position: 'top',
            fontSize: 12,
            fontFamily: labelFont,
            color: ink,
            formatter: function (p) {
              return p.data.value[1] >= 810 || p.data.value[0] >= 200000 ? p.data.repo.split('/')[1] : '';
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
