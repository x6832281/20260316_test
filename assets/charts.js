(function () {
  // --- Chart 1: 今日全站最高赞评论 TOP 10 (sync_to_github.py 兼容数组) ---
  var topComments = [
    {"name": "谢谢你们，愿意为素未谋面的孩子，认真写下回信。那些分享的经历、知识、勇气与热爱，…", "value": 12367, "platform": "B站", "url": "https://www.bilibili.com/video/BV1vjkXzhEKC"},
    {"name": "孩子们，我观测了114514种未来，无论在哪种未来，网易的运营都会带给我们无比的…", "value": 9255, "platform": "B站", "url": "https://www.bilibili.com/video/BV1QWkXzdEAe"},
    {"name": "内置网易云[思考]", "value": 6147, "platform": "B站", "url": "https://www.bilibili.com/video/BV1QWkXzdEAe"},
    {"name": "我每次遇到装货，都会学他说话语气和动作，周围人都会跟着一起笑", "value": 5942, "platform": "B站", "url": "https://www.bilibili.com/video/BV1wdkmzbENz"},
    {"name": "踏马的怎么期期都这么会写剧情，真踏马的好看卧槽了", "value": 4889, "platform": "B站", "url": "https://www.bilibili.com/video/BV1TACczGEoD"},
    {"name": "给信 （给信，谐音Genshin，也就是原神的英文名，令人忍俊不禁）", "value": 4609, "platform": "B站", "url": "https://www.bilibili.com/video/BV1vjkXzhEKC"},
    {"name": "主力机难道不是用来生活的吗？[汗颜R]我备用机里才有办公app", "value": 3703, "platform": "小红书", "url": "https://www.xiaohongshu.com/explore/68bc4d3b000000001d002244?xsec_token=ABn_i7G-eMUa4DSWmT7-_MramzptTL5I1a4U1jJqV9tlI=&xsec_source=pc_search"},
    {"name": "看见这个能忍住不选[doge]", "value": 3174, "platform": "B站", "url": "https://www.bilibili.com/video/BV1dPkxz9EKa"},
    {"name": "这个哈气的样子做的也太像了，up主真是提示词大王", "value": 2828, "platform": "B站", "url": "https://www.bilibili.com/video/BV1TACczGEoD"},
    {"name": "你们环字辈和无限字辈是什么两大宗门吗？ 火环、异环、归环、虚环 无限大，无限速，…", "value": 2686, "platform": "B站", "url": "https://www.bilibili.com/video/BV1QWkXzdEAe"}
  ].reverse();

  // --- Chart 2: B站热门弹幕频次 TOP 12 ---
  var danmaku = [
    {"name": "晚安", "value": 2091},
    {"name": "谢谢", "value": 229},
    {"name": "完全中国GTA", "value": 228},
    {"name": "你要好好长大，不要输给风，不要输给雨，不要输给冬…", "value": 208},
    {"name": "0115 上线期待", "value": 189},
    {"name": "rip", "value": 159},
    {"name": "麻枝準さん、ありがとう　麻枝準さん、ありがとう　…", "value": 158},
    {"name": "一路走好", "value": 50},
    {"name": "啊？", "value": 48},
    {"name": "牢大快公测了，1128815802本群氛围和谐友…", "value": 48},
    {"name": "留不住？", "value": 48},
    {"name": "我必须立刻开饭", "value": 47}
  ].reverse();

  // --- Chart 3: GitHub Trending 今日新增星数 TOP 10 ---
  var ghTrending = [
    {"name": "RinDig/icm-architect", "value": 2723, "lang": "Python", "total": "7,339"},
    {"name": "Niko1221/Strata", "value": 1170, "lang": "C++", "total": "53,937"},
    {"name": "thesysdev/openui", "value": 1056, "lang": "TypeScript", "total": "19,340"},
    {"name": "Infisical/infisical", "value": 702, "lang": "TypeScript", "total": "32,603"},
    {"name": "unslothai/unsloth", "value": 476, "lang": "Python", "total": "81,680"},
    {"name": "andrewyng/openworker", "value": 427, "lang": "Python", "total": "21,383"},
    {"name": "ChromeDevTools/chrome-devtools-mcp", "value": 405, "lang": "TypeScript", "total": "61,357"},
    {"name": "ArnasDon/wacrm", "value": 357, "lang": "TypeScript", "total": "3,590"},
    {"name": "jundot/omlx", "value": 306, "lang": "Python", "total": "24,763"},
    {"name": "jesdga95/basalt", "value": 304, "lang": "C++", "total": "3,429"}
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
