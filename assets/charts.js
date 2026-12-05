(function () {
  // --- Chart 1: 今日全站最高赞评论 TOP 10 (sync_to_github.py 兼容数组) ---
  var topComments = [
    {"name": "冷知识：神之心将交由摩拉克斯使用，是怕我们过不了海灯节", "value": 13223, "platform": "B站", "url": "https://www.bilibili.com/video/BV1eTkxzQEo7"},
    {"name": "你现在的当务之急是给这个纸壳子套个这个皮肤，然后让它在水上转起来[doge]", "value": 6516, "platform": "B站", "url": "https://www.bilibili.com/video/BV1GEkrz8EJo"},
    {"name": "出来以后以为网贷是免费领钱的地方[笑哭]", "value": 5347, "platform": "B站", "url": "https://www.bilibili.com/video/BV1EJ1ez4E5G"},
    {"name": "那个高跷和下一个接衣服的镜头真的好搭,这个视频思路天才来的", "value": 4273, "platform": "B站", "url": "https://www.bilibili.com/video/BV1tRkyzaEgi"},
    {"name": "意气风发啊用的新模型就是[doge_金箍]", "value": 4024, "platform": "B站", "url": "https://www.bilibili.com/video/BV1eTkxzQEo7"},
    {"name": "一开始没有火神之心，会不会真的是靠反主和空执的帮助，在另外一个时空找到了火神之心", "value": 3857, "platform": "B站", "url": "https://www.bilibili.com/video/BV1eTkxzQEo7"},
    {"name": "男子出来后看到房东", "value": 3774, "platform": "B站", "url": "https://www.bilibili.com/video/BV1EJ1ez4E5G"},
    {"name": "完美的解决了兄弟在河中间上厕所没纸的问题[思考][思考][思考]", "value": 2571, "platform": "B站", "url": "https://www.bilibili.com/video/BV1GEkrz8EJo"},
    {"name": "各位指挥官、漂泊者、燃烧者报道[鸣潮2周年同人绘画_对的]来见证历史辣[鸣潮·致…", "value": 2457, "platform": "B站", "url": "https://www.bilibili.com/video/BV1Y11kzrEMd"},
    {"name": "摇滚不死，但是玲珑死了，玲珑还是不够摇滚[OK]", "value": 2022, "platform": "B站", "url": "https://www.bilibili.com/video/BV1c3kpzpEFx"}
  ].reverse();

  // --- Chart 2: B站热门弹幕频次 TOP 12 ---
  var danmaku = [
    {"name": "谢谢老师", "value": 996},
    {"name": "合影", "value": 978},
    {"name": "《 起 飞 》", "value": 720},
    {"name": "哔哩哔哩(゜-゜)つロ干杯~-bilibili", "value": 607},
    {"name": "哔哩哔哩 (゜-゜)つロ 干杯~-bilibil…", "value": 457},
    {"name": "我们终将重逢", "value": 388},
    {"name": "哔哩哔哩 ( ゜- ゜)つロ 乾杯~", "value": 345},
    {"name": "吓哭了", "value": 320},
    {"name": "助力百万", "value": 184},
    {"name": "逝者安息", "value": 164},
    {"name": "下一季见！", "value": 83},
    {"name": "rip", "value": 81}
  ].reverse();

  // --- Chart 3: GitHub Trending 今日新增星数 TOP 10 ---
  var ghTrending = [
    {"name": "Niko1221/Strata", "value": 787, "lang": "C++", "total": "51,402"},
    {"name": "mattpocock/skills", "value": 694, "lang": "Shell", "total": "339,970"},
    {"name": "VoltAgent/awesome-design-md", "value": 687, "lang": "—", "total": "133,960"},
    {"name": "Alishahryar1/free-claude-code", "value": 388, "lang": "Python", "total": "76,847"},
    {"name": "cursor/plugins", "value": 276, "lang": "TypeScript", "total": "21,767"},
    {"name": "thesysdev/openui", "value": 231, "lang": "TypeScript", "total": "17,640"},
    {"name": "unslothai/unsloth", "value": 175, "lang": "Python", "total": "80,950"},
    {"name": "ggml-org/llama.cpp", "value": 169, "lang": "C++", "total": "137,379"},
    {"name": "ChromeDevTools/chrome-devtools-mcp", "value": 158, "lang": "TypeScript", "total": "60,770"},
    {"name": "ArnasDon/wacrm", "value": 156, "lang": "TypeScript", "total": "3,050"}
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
