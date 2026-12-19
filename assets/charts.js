(function () {
  var chart1 = null, chart2 = null, chart3 = null;
  var EMOTE_RE = /\[[^\[\]]{1,20}\]/g;

  function escHtml(s) {
    return String(s || '').replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function cut(s, n) {
    return s.length > n ? s.slice(0, n) + '…' : s;
  }

  function cleanComment(s) {
    return String(s || '').replace(EMOTE_RE, '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
  }

  function getChartSources() {
    var dd = window.__DAILY_DATA__;
    if (!dd) return { top10: [], dm12: [], ghList: [] };

    var merged = [];
    (dd.xhs || []).forEach(function (e) {
      var txt = cleanComment(e.content);
      if (txt.length >= 4) merged.push({ name: txt, value: e.likes, platform: '小红书', url: e.url || '' });
    });
    (dd.bili || []).forEach(function (e) {
      var txt = cleanComment(e.content);
      if (txt.length >= 4) merged.push({ name: txt, value: e.likes, platform: 'B站', url: e.url || '' });
    });
    merged.sort(function (a, b) { return b.value - a.value; });

    return {
      top10: merged.slice(0, 10).reverse(),
      dm12: (dd.danmaku || []).slice(0, 12).map(function (d) { return { name: d.text, value: d.count }; }),
      ghList: (dd.github || []).slice()
    };
  }

  function pickLabelRepos(items) {
    var keep = {};
    function markTop(list, keyFn, n) {
      list.slice().sort(function (a, b) { return keyFn(b) - keyFn(a); }).slice(0, n).forEach(function (d) {
        if (keyFn(d) > 0) keep[d.repo] = true;
      });
    }
    markTop(items, function (d) { return d.rawRate; }, 2);
    markTop(items, function (d) { return d.rawStars; }, 2);
    markTop(items, function (d) { return d.hnPoints; }, 2);
    markTop(items, function (d) { return d.hgVotes; }, 2);
    return keep;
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
    var isDark = theme === 'dark';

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

    function showEmptyChart(chart, el, text) {
      if (!el) return;
      if (!chart) chart = echarts.init(el, null, { renderer: 'svg' });
      chart.setOption({
        animation: false,
        graphic: [{
          type: 'text', left: 'center', top: 'middle', silent: true,
          style: { text: text, fill: muted, font: '600 13.5px ' + labelFont }
        }]
      }, true);
      return chart;
    }

    // Chart 1: 精选高赞评论 TOP 10
    var el1 = document.getElementById('chart-top-comments');
    if (el1 && !src.top10.length) {
      chart1 = showEmptyChart(chart1, el1, '本期无评论排行数据');
    } else if (el1 && src.top10.length) {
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
          splitNumber: isMobile ? 3 : 5,
          axisLabel: {
            color: muted, fontFamily: labelFont, fontSize: 12,
            formatter: function (v) { return isMobile && v >= 1000 ? (v / 1000) + 'k' : v.toLocaleString(); }
          },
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
              value: d.value, full: d.name, platform: d.platform, url: d.url || '',
              itemStyle: { color: d.platform === '小红书' ? xhs : bili }
            };
          }),
          label: {
            show: true, position: 'right', color: ink, fontFamily: labelFont, fontSize: 12,
            formatter: function (p) { return p.value.toLocaleString(); }
          }
        }]
      }, true);
    }

    // Chart 2: B站去噪弹幕面积占比 (Treemap)
    var el2 = document.getElementById('chart-danmaku');
    if (el2 && !src.dm12.length) {
      chart2 = showEmptyChart(chart2, el2, '本期无弹幕数据');
    } else if (el2 && src.dm12.length) {
      if (!chart2) chart2 = echarts.init(el2, null, { renderer: 'svg' });
      chart2.setOption({
        animation: false,
        tooltip: Object.assign({ trigger: 'item' }, tooltipStyle, {
          formatter: function (p) {
            return '弹幕「<b>' + escHtml(p.data.full) + '</b>」<br>出现 <b>' + p.value.toLocaleString() + '</b> 次';
          }
        }),
        series: [{
          type: 'treemap',
          width: '100%', height: '100%', roam: false, nodeClick: false, breadcrumb: { show: false },
          itemStyle: { borderColor: card, borderWidth: 2, gapWidth: 3 },
          label: { show: true, fontSize: 12, lineHeight: 16, padding: [4, 5], overflow: 'truncate', ellipsis: '…' },
          data: src.dm12.map(function (d, idx) {
            var bg, tc;
            if (isDark) {
              bg = idx === 0 ? '#343E4F' : (idx < 4 ? marker : (idx < 8 ? '#2A303C' : '#1F242E'));
              tc = (idx >= 1 && idx < 4) ? '#131518' : '#EAECE8';
            } else {
              bg = idx === 0 ? '#181A1C' : (idx < 4 ? marker : (idx < 8 ? '#E7DFC6' : '#DCE4EC'));
              tc = idx === 0 ? '#FAFAF6' : '#181A1C';
            }
            return {
              name: cut(d.name, 9), full: d.name, value: d.value,
              itemStyle: { color: bg },
              label: { color: tc, fontWeight: idx < 4 ? 700 : 500, formatter: idx < 6 ? '{b}\n{c}次' : '{b}' }
            };
          })
        }]
      }, true);
    }

    // Chart 3: GitHub 开源热度双对数象限（分渠道独立系列 + 零碰撞标注 + 交互图例）
    var el3 = document.getElementById('chart-github');
    if (el3 && !src.ghList.filter(function (g) { return (g.total_stars || 0) > 0; }).length) {
      chart3 = showEmptyChart(chart3, el3, '本期无 GitHub 星标象限数据');
    } else if (el3 && src.ghList.length) {
      if (!chart3) {
        chart3 = echarts.init(el3, null, { renderer: 'svg' });
        chart3.on('click', function (p) {
          if (p.data && p.data.url) window.open(p.data.url, '_blank', 'noopener');
        });
      }
      var hgRegex = /^HelloGitHub/;
      var groups = { '新锐黑马': [], 'HelloGitHub': [], 'HN 热议': [], 'Trending': [] };
      var colorMap = {
        '新锐黑马': xhs,
        'HelloGitHub': bili,
        'HN 热议': marker,
        'Trending': gh
      };
      var allPts = [];

      src.ghList.filter(function (g) { return (g.total_stars || 0) > 0; }).forEach(function (g) {
        var forks = g.forks || 100;
        var rawRate = g.stars_today > 0 ? g.stars_today : (g.stars_avg || 0);
        var buckets = g.buckets || [];
        var isFresh = buckets.indexOf('7天新锐') !== -1 || buckets.indexOf('14天潜质') !== -1 ||
          buckets.indexOf('30天黑马') !== -1 || buckets.indexOf('极客硬件') !== -1;
        var isHg = buckets.some(function (b) { return hgRegex.test(b); });
        var isHn = buckets.indexOf('Hacker News') !== -1 || (g.hn_points || 0) > 0;
        var cat = isFresh ? '新锐黑马' : (isHg ? 'HelloGitHub' : (isHn ? 'HN 热议' : 'Trending'));
        var pt = {
          value: [Math.max(30, g.total_stars), Math.max(1, rawRate)],
          rawStars: g.total_stars, rawRate: rawRate, starDelta: g.star_delta || 0,
          group: cat, ptCol: (cat === 'HN 热议' && !isDark) ? ink : colorMap[cat],
          repo: g.repo, shortName: (g.repo.split('/')[1] || g.repo),
          titleZh: g.title_zh || '', lang: g.lang || '—',
          forks: forks, created: g.created || '', buckets: buckets,
          hnPoints: g.hn_points || 0, hgVotes: g.hg_votes || 0, isToday: g.stars_today > 0,
          url: g.url || ('https://github.com/' + g.repo),
          symbolSize: Math.max(9, Math.min(32, Math.sqrt(forks) * 0.21 + 7)),
          itemStyle: { color: colorMap[cat], opacity: 0.88, borderColor: card, borderWidth: 1.3 }
        };
        groups[cat].push(pt);
        allPts.push(pt);
      });

      var labelKeep = pickLabelRepos(allPts);
      var seriesNames = ['新锐黑马', 'HelloGitHub', 'HN 热议', 'Trending'];
      var seriesList = seriesNames.map(function (name, sIdx) {
        return {
          name: name,
          type: 'scatter',
          color: colorMap[name],
          labelLayout: { hideOverlap: true },
          markLine: sIdx === 0 ? {
            silent: true, symbol: 'none',
            lineStyle: { color: muted, type: 'dashed', opacity: 0.45 },
            label: { show: false },
            data: [{ xAxis: 5000 }, { yAxis: 200 }]
          } : undefined,
          data: groups[name],
          label: {
            show: !isMobile, position: 'top', distance: 5, fontSize: 11.5, fontFamily: labelFont, color: ink,
            formatter: function (p) { return labelKeep[p.data.repo] ? p.data.shortName : ''; }
          },
          emphasis: {
            scale: 1.25,
            itemStyle: { borderColor: ink, borderWidth: 2, opacity: 1 },
            label: {
              show: true, position: 'top', distance: 6,
              backgroundColor: card, borderColor: ink, borderWidth: 1, padding: [2, 6],
              color: ink, fontWeight: 700, fontSize: 11.5,
              formatter: function (p) { return p.data.shortName; }
            }
          }
        };
      });

      var gLeft = isMobile ? 44 : 58;
      var qGraphics = isMobile ? [] : [
        { type: 'text', left: gLeft + 10, top: 68, silent: true, style: { text: '新锐黑马区（低星高速）', fill: muted, opacity: 0.65, font: '600 11.5px ' + labelFont } },
        { type: 'text', right: 34, top: 68, silent: true, style: { text: '霸榜明星区（高星高速）', fill: muted, opacity: 0.65, font: '600 11.5px ' + labelFont } },
        { type: 'text', left: gLeft + 10, bottom: 52, silent: true, style: { text: '独立宝藏区（稳态精选）', fill: muted, opacity: 0.65, font: '600 11.5px ' + labelFont } },
        { type: 'text', right: 34, bottom: 52, silent: true, style: { text: '长青基石区（高星稳态）', fill: muted, opacity: 0.65, font: '600 11.5px ' + labelFont } }
      ];

      chart3.setOption({
        animation: false,
        legend: {
          top: 4, left: 'center', itemWidth: 11, itemHeight: 11, itemGap: isMobile ? 10 : 20,
          data: seriesNames,
          textStyle: { color: ink, fontSize: isMobile ? 11.5 : 12.5, fontFamily: labelFont }
        },
        tooltip: Object.assign({ trigger: 'item' }, tooltipStyle, {
          formatter: function (p) {
            var d = p.data;
            var rateTxt = d.rawRate <= 0
              ? '人工精选（稳态）'
              : (d.isToday ? '今日新增 +' + d.rawRate.toLocaleString() + ' ★' : '日均 +' + d.rawRate.toLocaleString() + ' ★');
            return '<b style="color:' + d.ptCol + '">' + escHtml(d.repo) + '</b> (' + escHtml(d.lang) + ')<br>' +
              (d.titleZh ? '<span style="font-weight:700">' + escHtml(d.titleZh) + '</span><br>' : '') +
              rateTxt + ' / 总星 ' + d.rawStars.toLocaleString() +
              (d.starDelta > 0 ? ' (较前日 +' + d.starDelta.toLocaleString() + ')' : '') +
              (d.forks ? ' / Fork ' + d.forks.toLocaleString() : '') +
              (d.hnPoints ? '<br>Hacker News ' + d.hnPoints + '▲' : '') +
              (d.created ? (d.hnPoints ? ' · ' : '<br>') + '建库 ' + escHtml(d.created) : '') +
              (d.buckets && d.buckets.length ? '<br>' + escHtml(d.buckets.join(' / ')) : '');
          }
        }),
        grid: { left: gLeft, right: 24, top: isMobile ? 76 : 58, bottom: 44 },
        graphic: qGraphics,
        xAxis: {
          type: 'log', min: 30, name: '全网总星数（对数坐标）', nameLocation: 'middle', nameGap: 26,
          nameTextStyle: { color: muted, fontSize: 12 },
          axisLabel: { color: muted, fontFamily: labelFont, fontSize: 12, formatter: function (v) { return v >= 10000 ? (v / 10000) + '万' : v.toLocaleString(); } },
          splitLine: { lineStyle: { color: ruleLight } }
        },
        yAxis: {
          type: 'log', min: 1, name: isMobile ? '日增★' : '日增 / 日均 ★（对数）', nameGap: isMobile ? 12 : 16,
          nameTextStyle: { color: muted, fontSize: isMobile ? 11.5 : 12, align: isMobile ? 'left' : 'center' },
          axisLabel: { color: muted, fontFamily: labelFont, fontSize: 12, formatter: function (v) { return v >= 10000 ? (v / 10000) + '万' : v.toLocaleString(); } },
          splitLine: { lineStyle: { color: ruleLight } }
        },
        series: seriesList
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
      if (m.attributeName === 'data-theme' || m.attributeName === 'data-font-scale') renderCharts();
    });
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-font-scale'] });
  window.addEventListener('themeChanged', renderCharts);
})();
