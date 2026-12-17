(function () {
  // --- Chart 1: 今日全站最高赞评论 TOP 10 (sync_to_github.py 兼容数组) ---
  var topComments = [
    {"name": "水课是最好状态就是相互尊重，老师应该知道自己上的是个水课，不要为难学生。学生在老…", "value": 16841, "platform": "B站", "url": "https://www.bilibili.com/video/BV1vEUNzLEhv"},
    {"name": "教学相掌也", "value": 4084, "platform": "B站", "url": "https://www.bilibili.com/video/BV1vEUNzLEhv"},
    {"name": "好小子，头都不抬一下，是个人物[doge_金箍]", "value": 3929, "platform": "B站", "url": "https://www.bilibili.com/video/BV1vEUNzLEhv"},
    {"name": "主力机难道不是用来生活的吗？[汗颜R]我备用机里才有办公app", "value": 3703, "platform": "小红书", "url": "https://www.xiaohongshu.com/explore/68bc4d3b000000001d002244?xsec_token=ABn_i7G-eMUa4DSWmT7-_MramzptTL5I1a4U1jJqV9tlI=&xsec_source=pc_search"},
    {"name": "果然，复联还是要有我才好看", "value": 3653, "platform": "B站", "url": "https://www.bilibili.com/video/BV1xNm2zGEAD"},
    {"name": "[doge_金箍]复联五的结局我可以用一个大家看过的东西总结一下", "value": 3327, "platform": "B站", "url": "https://www.bilibili.com/video/BV1xNm2zGEAD"},
    {"name": "通关五六而不剧透之人[doge]", "value": 3144, "platform": "B站", "url": "https://www.bilibili.com/video/BV1xNm2zGEAD"},
    {"name": "佳能，感动常在[脱单doge]", "value": 3114, "platform": "B站", "url": "https://www.bilibili.com/video/BV1DLmmzWEoo"},
    {"name": "把这个视频给六年前的人看告诉他这是ai做的[笑哭]", "value": 2652, "platform": "B站", "url": "https://www.bilibili.com/video/BV1E5UTzoEoC"},
    {"name": "[星星眼]", "value": 2103, "platform": "B站", "url": "https://www.bilibili.com/video/BV1DLmmzWEoo"}
  ].reverse();

  // --- Chart 2: B站热门弹幕频次 TOP 12 ---
  var danmaku = [
    {"name": "又过一年", "value": 852},
    {"name": "（不复制这条弹幕的是给）", "value": 662},
    {"name": "冰神不歪，玩到关服！", "value": 339},
    {"name": "还真是", "value": 208},
    {"name": "女皇大人美貌盖世无双。", "value": 176},
    {"name": "打卡", "value": 156},
    {"name": "明年见", "value": 112},
    {"name": "唯吾皇安娜丝塔夏将带来无垢的黎明！", "value": 89},
    {"name": "永远怀念", "value": 89},
    {"name": "啊？", "value": 62},
    {"name": "快来结尾参加抽奖", "value": 53},
    {"name": "整段垮掉", "value": 48}
  ].reverse();

  // --- Chart 3: GitHub Trending 今日新增星数 TOP 10 ---
  var ghTrending = [
    {"name": "BitterSecurity/Decepticon", "value": 2614, "lang": "Python", "total": "17,981"},
    {"name": "heygen-com/hyperframes", "value": 2118, "lang": "TypeScript", "total": "108,618"},
    {"name": "mattpocock/skills", "value": 1313, "lang": "Shell", "total": "349,634"},
    {"name": "horizon-rust/horizon", "value": 1040, "lang": "Rust", "total": "14,832"},
    {"name": "danieldaeschle/rusty-teams", "value": 825, "lang": "Rust", "total": "2,621"},
    {"name": "shanraisshan/claude-code-best-practice", "value": 753, "lang": "HTML", "total": "71,336"},
    {"name": "openai/plugins", "value": 620, "lang": "JavaScript", "total": "10,117"},
    {"name": "Zaneris/passenger", "value": 523, "lang": "C#", "total": "1,903"},
    {"name": "jamwithai/production-agentic-rag-course", "value": 173, "lang": "Python", "total": "10,910"},
    {"name": "aquasecurity/trivy", "value": 48, "lang": "Go", "total": "40,493"}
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
