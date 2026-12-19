(function () {
  var chart1 = null, chart2 = null, chart3 = null;

  function escHtml(s) {
    return String(s || '').replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function cut(s, n) {
    return s.length > n ? s.slice(0, n) + '…' : s;
  }

  function getChartSources() {
    var dd = window.__DAILY_DATA__;
    if (!dd) return { top10: [], dm12: [], ghList: [] };

    var merged = [];
    (dd.xhs || []).forEach(function (e) {
      merged.push({ name: e.content, value: e.likes, platform: '小红书', url: e.url || '' });
    });
    (dd.bili || []).forEach(function (e) {
      merged.push({ name: e.content, value: e.likes, platform: 'B站', url: e.url || '' });
    });
    merged.sort(function (a, b) { return b.value - a.value; });

    return {
      top10: merged.slice(0, 10).reverse(),
      dm12: (dd.danmaku || []).slice(0, 12).map(function (d) { return { name: d.text, value: d.count }; }),
      ghList: (dd.github || []).slice()
    };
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

    // Chart 1: 全站高赞评论 TOP 10
    var el1 = document.getElementById('chart-top-comments');
    if (el1 && src.top10.length) {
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

    // Chart 2: B站热门弹幕面积占比 (Treemap)
    var el2 = document.getElementById('chart-danmaku');
    if (el2 && src.dm12.length) {
      if (!chart2) chart2 = echarts.init(el2, null, { renderer: 'svg' });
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
          width: '100%', height: '100%', roam: false, nodeClick: false, breadcrumb: { show: false },
          itemStyle: { borderColor: card, borderWidth: 2, gapWidth: 3 },
          label: { show: true, fontSize: 12, lineHeight: 16, padding: [4, 5], overflow: 'truncate', ellipsis: '…' },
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
              name: cut(d.name, 9), full: d.name, value: d.value,
              itemStyle: { color: bg },
              label: { color: tc, fontWeight: idx < 4 ? 700 : 500, formatter: idx < 6 ? '{b}\n{c}次' : '{b}' }
            };
          })
        }]
      }, true);
    }

    // Chart 3: GitHub 开源热度双对数象限
    var el3 = document.getElementById('chart-github');
    if (el3 && src.ghList.length) {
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
              (d.starDelta > 0 ? ' (较前日 +' + d.starDelta.toLocaleString() + ')' : '') +
              (d.forks ? ' / Fork ' + d.forks.toLocaleString() : '') +
              (d.hnPoints ? '<br>Hacker News ' + d.hnPoints + '▲' : '') +
              (d.created ? (d.hnPoints ? ' · ' : '<br>') + '建库 ' + escHtml(d.created) : '') +
              (d.buckets && d.buckets.length ? '<br>' + escHtml(d.buckets.join(' / ')) : '');
          }
        }),
        grid: { left: isMobile ? 44 : 58, right: 24, top: 28, bottom: 44 },
        xAxis: {
          type: 'log', min: 30, name: '全网总星数（对数坐标）', nameLocation: 'middle', nameGap: 26,
          nameTextStyle: { color: muted, fontSize: 12 },
          axisLabel: { color: muted, fontFamily: labelFont, fontSize: 12, formatter: function (v) { return v >= 10000 ? (v / 10000) + '万' : v.toLocaleString(); } },
          splitLine: { lineStyle: { color: ruleLight } }
        },
        yAxis: {
          type: 'log', min: 1, name: '日增 / 日均 ★（对数）', nameTextStyle: { color: muted, fontSize: 12 },
          axisLabel: { color: muted, fontFamily: labelFont, fontSize: 12, formatter: function (v) { return v >= 10000 ? (v / 10000) + '万' : v.toLocaleString(); } },
          splitLine: { lineStyle: { color: ruleLight } }
        },
        series: [{
          type: 'scatter',
          labelLayout: { hideOverlap: true, moveOverlap: 'shiftY' },
          markLine: {
            silent: true, symbol: 'none',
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
              rawStars: g.total_stars, rawRate: rawRate, starDelta: g.star_delta || 0,
              ptCol: isHn && !isFresh && !isHg ? ink : ptCol,
              repo: g.repo, titleZh: g.title_zh || '', lang: g.lang || '—',
              forks: forks, created: g.created || '', buckets: buckets,
              hnPoints: g.hn_points || 0, hgVotes: g.hg_votes || 0, isToday: g.stars_today > 0,
              url: g.url || ('https://github.com/' + g.repo),
              symbolSize: Math.max(9, Math.min(34, Math.sqrt(forks) * 0.22 + 7)),
              itemStyle: { color: ptCol, opacity: 0.86, borderColor: ink, borderWidth: 1.1 }
            };
          }),
          label: {
            show: true, position: 'top', fontSize: 11.5, fontFamily: labelFont, color: ink,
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
      if (m.attributeName === 'data-theme' || m.attributeName === 'data-font-scale') renderCharts();
    });
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-font-scale'] });
  window.addEventListener('themeChanged', renderCharts);
})();
