(function () {
  var D = window.__DAILY_DATA__;
  if (!D) return;

  function esc(s) {
    return String(s || '').replace(/[&<>'"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c];
    });
  }

  function cut(s, n) {
    return s.length > n ? s.slice(0, n) + '…' : s;
  }

  function fmtWan(v) {
    return v >= 10000 ? (v / 10000).toFixed(1) + '万' : String(v);
  }

  function sparkSvg(vals) {
    if (!vals || vals.length < 2) return '';
    var w = 48, h = 14;
    var mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals);
    var span = Math.max(1, mx - mn);
    var pts = vals.map(function (v, idx) {
      var x = Math.round((idx / (vals.length - 1)) * (w - 4) + 2);
      var y = Math.round((h - 3) - ((v - mn) / span) * (h - 6));
      return x + ',' + y;
    }).join(' ');
    return '<svg class="gh-spark" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-label="近7日星标走势"><polyline fill="none" stroke="currentColor" stroke-width="1.6" points="' + pts + '"/></svg>';
  }

  var SAVED_KEY = 'comments_daily_gh_saved';
  function loadSaved() {
    try {
      var arr = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]');
      var map = {};
      if (Array.isArray(arr)) arr.forEach(function (r) { map[String(r).toLowerCase()] = true; });
      return map;
    } catch (e) { return {}; }
  }
  function saveSaved(map) {
    try { localStorage.setItem(SAVED_KEY, JSON.stringify(Object.keys(map))); } catch (e) {}
  }

  var DEFAULTS = { theme: 'light', fontScale: 15, density: '5' };
  function loadTweaks() {
    try {
      var saved = JSON.parse(localStorage.getItem('comments_daily_tweaks') || '{}');
      var legacy = localStorage.getItem('comments_daily_theme');
      var out = Object.assign({}, DEFAULTS, saved);
      if (!saved.theme && legacy) out.theme = legacy;
      return out;
    } catch (e) { return Object.assign({}, DEFAULTS); }
  }

  var tweaks = loadTweaks();
  var savedMap = loadSaved();
  var state = {
    query: '',
    xhsTab: 'classic',
    xhsExpanded: tweaks.density === 'all',
    biliExpanded: tweaks.density === 'all',
    dmExpanded: false,
    ghExpanded: false,
    curBucket: '全部',
    curCat: '全部领域',
    curLang: '全部',
    onlyNew: false,
    onlyCn: false,
    onlyImg: false,
    onlyFav: false,
    ghSort: 'mix'
  };

  function toggleFav(repo) {
    var k = String(repo || '').toLowerCase();
    if (!k) return;
    if (savedMap[k]) delete savedMap[k];
    else savedMap[k] = true;
    saveSaved(savedMap);
    renderGithub();
  }

  function applyTweaks(save) {
    document.documentElement.setAttribute('data-theme', tweaks.theme);
    document.documentElement.style.setProperty('--body-size', tweaks.fontScale + 'px');
    if (save) {
      try {
        localStorage.setItem('comments_daily_tweaks', JSON.stringify(tweaks));
        localStorage.setItem('comments_daily_theme', tweaks.theme === 'dark' ? 'dark' : 'light');
      } catch (e) {}
    }
    var tBtn = document.getElementById('theme-toggle');
    if (tBtn) tBtn.textContent = tweaks.theme === 'dark' ? '纸本模式' : '暗室模式';
    document.querySelectorAll('[data-tw-theme]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-tw-theme') === tweaks.theme));
    });
    document.querySelectorAll('[data-tw-size]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(Number(b.getAttribute('data-tw-size')) === Number(tweaks.fontScale)));
    });
    document.querySelectorAll('[data-tw-density]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-tw-density') === String(tweaks.density)));
    });
    if (window.renderDailyCharts) window.renderDailyCharts();
  }

  function renderHeaderAndMatrix() {
    var issueEl = document.getElementById('run-issue');
    if (issueEl) issueEl.textContent = 'COMMENT SECTION DAILY / 数据日期 ' + D.date + (D.weekday ? ' ' + D.weekday : '');
    var mDate = document.getElementById('matrix-date');
    if (mDate) mDate.textContent = D.date + ' 实时口径';
    var fNote = document.getElementById('footer-note');
    if (fNote) fNote.textContent = '评论区日报 / 数据日期 ' + D.date + ' / 采集底座 MediaCrawler + GitHub / HelloGitHub / HN，仅供学习研究';

    var allC = [].concat(
      (D.xhs || []).map(function (e) { return { plat: '小红书', likes: e.likes, user: e.user, content: e.content, title: e.note, url: e.url, extra: '笔记赞 ' + e.note_likes }; }),
      (D.bili || []).map(function (e) { return { plat: 'B站', likes: e.likes, user: e.user, content: e.content, title: e.video, url: e.url, extra: '播放 ' + fmtWan(e.view) }; })
    );
    allC.sort(function (a, b) { return b.likes - a.likes; });
    var topC = allC[0];
    var topGh = (D.github || []).slice().sort(function (a, b) {
      return (b.stars_today || b.stars_avg || 0) - (a.stars_today || a.stars_avg || 0);
    })[0];
    var topGhRate = topGh ? (topGh.stars_today || topGh.stars_avg || 0) : 0;
    var hgTotal = (D.github || []).filter(function (g) {
      return (g.buckets || []).some(function (b) { return b.indexOf('HelloGitHub') === 0; });
    }).length;
    var topDm = (D.danmaku || [])[0];
    var topXhs = (D.xhs || [])[0];

    var heroEl = document.getElementById('hero-spread');
    if (heroEl && topC) {
      var txt = topC.content;
      var splitIdx = Math.max(txt.lastIndexOf('，'), txt.lastIndexOf('。'), txt.lastIndexOf('？'));
      var headHtml = splitIdx > 4 && splitIdx < txt.length - 3
        ? esc(txt.slice(0, splitIdx + 1)) + '<span class="hl-mark">' + esc(txt.slice(splitIdx + 1)) + '</span>'
        : '<span class="hl-mark">' + esc(txt) + '</span>';
      var badgeCls = topC.plat === '小红书' ? 'badge xhs' : 'badge';
      var ghNote = topGh ? '；开源雷达由 ' + esc(topGh.repo) + '（+' + topGhRate.toLocaleString() + ' ★）领跑' : '';
      heroEl.innerHTML =
        '<div class="spread-tag"><span class="' + badgeCls + '">头版高赞</span> ' + esc(topC.plat) + '热门内容评论区摘编</div>' +
        '<h1 class="spread-headline">「' + headHtml + '」</h1>' +
        '<p class="editor-note">编者手记：' + esc(D.date) + ' 全网最高赞落在 ' + esc(topC.plat) + '《' + esc(cut(topC.title, 26)) + '》（' + esc(topC.extra) + '），' + esc(topC.user) + ' 收获 ' + topC.likes.toLocaleString() + ' 次共鸣' + ghNote + '。</p>' +
        '<div class="spread-meta">' +
          '<span>作者：<strong>' + esc(topC.user) + '</strong> / 出自 <a href="' + esc(topC.url) + '" target="_blank" rel="noopener">《' + esc(cut(topC.title, 28)) + '》</a></span>' +
          '<span class="spread-likes">♥ ' + topC.likes.toLocaleString() + ' 赞</span>' +
        '</div>';
    }

    var cells = [
      { idx: '#1', cls: 'is-ink', num: topC ? topC.likes.toLocaleString() : '—', lbl: '全场单评最高赞（' + (topC ? topC.plat : '') + '）' },
      { idx: '#2', cls: 'is-marker', num: Number(D.dm_total || 0).toLocaleString(), lbl: 'B站弹幕采集总量' },
      { idx: '#3', cls: '', num: Number(D.xhs_total || 0).toLocaleString(), lbl: '小红书采集评论数' },
      { idx: '#4', cls: '', num: String((D.xhs_selected || 0) + (D.bili_selected || 0)), lbl: '入选高赞总条数（' + (D.xhs_selected || 0) + '+' + (D.bili_selected || 0) + '）' },
      { idx: '#5', cls: 'is-marker', href: '#sec-github', num: topGh ? '+' + topGhRate.toLocaleString() : '—', lbl: 'GitHub 领跑增速 ★ ↗' },
      { idx: '#6', cls: '', href: '#sec-github', num: String(D.gh_count || (D.github || []).length), lbl: '开源雷达收录（含 HG ' + hgTotal + '）↗' },
      { idx: '#7', cls: '', num: topDm ? topDm.count.toLocaleString() : '—', lbl: topDm ? '头号弹幕「' + cut(topDm.text, 6) + '」频次' : '头号弹幕频次' },
      { idx: '#8', cls: '', num: String(D.dm_videos || D.bili_videos || 0), lbl: '聚合扫描 B 站热门视频' },
      { idx: '#9', cls: '', num: topXhs ? topXhs.likes.toLocaleString() : '—', lbl: '小红书单评最高赞' }
    ];
    document.getElementById('matrix-grid').innerHTML = cells.map(function (c) {
      var tag = c.href ? 'a href="' + c.href + '"' : 'div';
      var endTag = c.href ? 'a' : 'div';
      return '<' + tag + ' class="m-cell ' + c.cls + '">' +
        '<span class="m-idx">' + c.idx + '</span>' +
        '<div class="m-num">' + esc(c.num) + '</div>' +
        '<div class="m-lbl">' + esc(c.lbl) + '</div>' +
      '</' + endTag + '>';
    }).join('');
  }

  function renderTracks() {
    var q = state.query.trim().toLowerCase();
    var defaultLimit = tweaks.density === 'all' ? 999 : (Number(tweaks.density) || 5);

    var xClassic = D.xhs || [];
    var xToday = D.xhs_today || [];
    document.getElementById('tab-xhs-classic').textContent = '经典高赞 (' + xClassic.length + ')';
    document.getElementById('tab-xhs-today').textContent = '今日最新 (' + xToday.length + ')';
    document.getElementById('tab-xhs-classic').setAttribute('aria-pressed', String(state.xhsTab === 'classic'));
    document.getElementById('tab-xhs-today').setAttribute('aria-pressed', String(state.xhsTab === 'today'));

    var xSource = state.xhsTab === 'today' ? xToday : xClassic;
    document.getElementById('xhs-meta').textContent = state.xhsTab === 'today'
      ? '时间排序新笔记 / 入选 ' + xToday.length + ' 条（≥' + (D.xhs_today_min_likes || 10) + ' 赞）'
      : Number(D.xhs_total || 0).toLocaleString() + ' 条入池 / 入选 ' + (D.xhs_selected || xClassic.length) + ' 条（≥' + (D.xhs_min_likes || 50) + ' 赞）';

    var xList = xSource.filter(function (e) {
      if (!q) return true;
      return e.content.toLowerCase().indexOf(q) !== -1 || e.note.toLowerCase().indexOf(q) !== -1 || e.user.toLowerCase().indexOf(q) !== -1;
    });

    var xFeatEl = document.getElementById('xhs-featured');
    var xListEl = document.getElementById('xhs-list');
    var xMoreBtn = document.getElementById('xhs-more');

    if (!xList.length) {
      xFeatEl.innerHTML = '';
      xListEl.innerHTML = '<li class="status-callout">' + (state.xhsTab === 'today' && !q
        ? '24 小时新帖观察窗：' + esc(D.date) + ' 符合点赞门槛的新增评论为 0 条，此处诚实保留空态，不混入陈旧缓存。'
        : '当前检索关键词下无匹配的小红书热评。') + '</li>';
      xMoreBtn.style.display = 'none';
    } else {
      var x0 = xList[0];
      xFeatEl.innerHTML =
        '<div class="featured-pick">' +
          '<div class="fp-top"><span>#' + x0.rank + ' / ' + esc(x0.user) + '</span><span class="fp-likes">♥ ' + x0.likes.toLocaleString() + '</span></div>' +
          '<p class="fp-quote">「' + esc(x0.content) + '」</p>' +
          '<div class="fp-src"><a href="' + esc(x0.url) + '" target="_blank" rel="noopener">出自《' + esc(cut(x0.note, 26)) + '》</a> / 笔记赞 ' + esc(x0.note_likes) + '</div>' +
        '</div>';
      var xLimit = state.xhsExpanded ? xList.length : Math.min(1 + defaultLimit, xList.length);
      xListEl.innerHTML = xList.slice(1, xLimit).map(function (e) {
        return '<li class="rank-item">' +
          '<span class="rank-no">#' + e.rank + '</span>' +
          '<div class="rank-body">' +
            '<p class="rank-quote">' + esc(e.content) + '</p>' +
            '<div class="rank-info"><span class="rank-likes">♥ ' + e.likes.toLocaleString() + '</span><span>' + esc(e.user) + '</span><a href="' + esc(e.url) + '" target="_blank" rel="noopener">《' + esc(cut(e.note, 22)) + '》</a></div>' +
          '</div>' +
        '</li>';
      }).join('');
      if (xList.length > 1 + defaultLimit) {
        xMoreBtn.style.display = 'inline-block';
        xMoreBtn.textContent = state.xhsExpanded ? '收起小红书列表' : '展开全部 ' + xList.length + ' 条小红书热评';
      } else {
        xMoreBtn.style.display = 'none';
      }
    }

    document.getElementById('bili-meta').textContent = (D.bili_videos || 50) + ' 个热门视频 / 入选 ' + (D.bili_selected || (D.bili || []).length) + ' 条（≥' + (D.bili_min_likes || 30) + ' 赞）';
    var bList = (D.bili || []).filter(function (e) {
      if (!q) return true;
      return e.content.toLowerCase().indexOf(q) !== -1 || e.video.toLowerCase().indexOf(q) !== -1 || e.user.toLowerCase().indexOf(q) !== -1;
    });
    var bFeatEl = document.getElementById('bili-featured');
    var bListEl = document.getElementById('bili-list');
    var bMoreBtn = document.getElementById('bili-more');

    if (!bList.length) {
      bFeatEl.innerHTML = '';
      bListEl.innerHTML = '<li class="status-callout">当前检索关键词下无匹配的 B 站热评。</li>';
      bMoreBtn.style.display = 'none';
    } else {
      var b0 = bList[0];
      bFeatEl.innerHTML =
        '<div class="featured-pick">' +
          '<div class="fp-top"><span>#' + b0.rank + ' / ' + esc(b0.user) + '</span><span class="fp-likes">♥ ' + b0.likes.toLocaleString() + '</span></div>' +
          '<p class="fp-quote">「' + esc(b0.content) + '」</p>' +
          '<div class="fp-src"><a href="' + esc(b0.url) + '" target="_blank" rel="noopener">出自《' + esc(cut(b0.video, 26)) + '》</a> / 播放 ' + fmtWan(b0.view) + '</div>' +
        '</div>';
      var bLimit = state.biliExpanded ? bList.length : Math.min(1 + defaultLimit, bList.length);
      bListEl.innerHTML = bList.slice(1, bLimit).map(function (e) {
        return '<li class="rank-item">' +
          '<span class="rank-no">#' + e.rank + '</span>' +
          '<div class="rank-body">' +
            '<p class="rank-quote">' + esc(e.content) + '</p>' +
            '<div class="rank-info"><span class="rank-likes">♥ ' + e.likes.toLocaleString() + '</span><span>' + esc(e.user) + '</span><a href="' + esc(e.url) + '" target="_blank" rel="noopener">《' + esc(cut(e.video, 22)) + '》</a></div>' +
          '</div>' +
        '</li>';
      }).join('');
      if (bList.length > 1 + defaultLimit) {
        bMoreBtn.style.display = 'inline-block';
        bMoreBtn.textContent = state.biliExpanded ? '收起 B 站列表' : '展开全部 ' + bList.length + ' 条 B 站热评';
      } else {
        bMoreBtn.style.display = 'none';
      }
    }
  }

  function renderHeatmap() {
    var q = state.query.trim().toLowerCase();
    var allDm = (D.danmaku || []).filter(function (d) { return !q || d.text.toLowerCase().indexOf(q) !== -1; });
    var shown = state.dmExpanded ? allDm : allDm.slice(0, 24);
    var grid = document.getElementById('heat-grid');
    if (!shown.length) {
      grid.innerHTML = '<div class="status-callout" style="grid-column:1/-1">无匹配弹幕记录。</div>';
    } else {
      grid.innerHTML = shown.map(function (d) {
        var lv = d.count >= 500 ? 'lv4' : (d.count >= 150 ? 'lv3' : (d.count >= 60 ? 'lv2' : 'lv1'));
        return '<button type="button" class="heat-brick ' + lv + '" data-rank="' + d.rank + '" data-count="' + d.count + '" data-text="' + esc(d.text) + '">' +
          '<span class="hb-txt">' + esc(cut(d.text, 14)) + '</span>' +
          '<span class="hb-cnt">#' + d.rank + ' / ' + d.count + ' 次</span>' +
        '</button>';
      }).join('');
      grid.querySelectorAll('.heat-brick').forEach(function (btn) {
        btn.addEventListener('click', function () {
          document.getElementById('dm-inspect').innerHTML =
            '第 <strong>' + btn.dataset.rank + '</strong> 名弹幕：「<strong>' + esc(btn.dataset.text) + '</strong>」—— 跨 ' + (D.dm_videos || 50) + ' 个热门视频累计出现 <strong>' + btn.dataset.count + '</strong> 次';
        });
      });
    }
    var dmMore = document.getElementById('dm-more');
    if (allDm.length > 24) {
      dmMore.style.display = 'inline-block';
      dmMore.textContent = state.dmExpanded ? '收起至前 24 条' : '展开全部 ' + allDm.length + ' 条弹幕';
    } else {
      dmMore.style.display = 'none';
    }
  }

  function renderGithub() {
    var q = state.query.trim().toLowerCase();
    var repos = (D.github || []).map(function (g) {
      return Object.assign({
        buckets: ['今日热榜'], category: '', created: '', pushed: '', license: '', topics: [],
        stars_avg: g.stars_today || 0, title_zh: '', highlights: '',
        has_chinese: false, image_url: '', homepage: '',
        is_new_entry: false, star_delta: 0, streak_days: 1, rank_delta: 0,
        hg_7d: 0, hg_spark: [], hg_score: '', hg_vol: 0, hg_votes: 0,
        hn_points: 0, hn_comments: 0, hn_url: ''
      }, g);
    });

    // 1. 编辑部四象限头牌推荐
    var spotHost = document.getElementById('gh-spotlights');
    if (spotHost) {
      var used = {};
      function pickSpot(list, scoreFn) {
        var cands = list.filter(function (x) { return !used[x.repo.toLowerCase()]; });
        cands.sort(function (a, b) { return scoreFn(b) - scoreFn(a); });
        if (!cands.length) return null;
        used[cands[0].repo.toLowerCase()] = true;
        return cands[0];
      }
      var sHg = pickSpot(repos.filter(function (r) {
        return r.buckets.some(function (b) { return b.indexOf('HelloGitHub') === 0 && b !== 'HelloGitHub投稿'; });
      }), function (r) {
        return (r.image_url ? 1000 : 0) + (r.hg_votes || 0) * 10 + (r.hg_7d || 0) * 0.2;
      });
      var sIssue = pickSpot(repos.filter(function (r) {
        return r.buckets.indexOf('HelloGitHub投稿') !== -1;
      }), function (r) {
        return (r.image_url ? 300 : 0) + (r.total_stars || 0);
      }) || pickSpot(repos.filter(function (r) {
        return r.buckets.indexOf('HelloGitHub月刊') !== -1;
      }), function (r) {
        return (r.image_url ? 500 : 0) + (r.total_stars || 0) * 0.01;
      });
      var sHn = pickSpot(repos.filter(function (r) {
        return (r.hn_points || 0) > 0 || r.buckets.indexOf('Hacker News') !== -1;
      }), function (r) {
        return r.hn_points || 0;
      });
      var sRise = pickSpot(repos.filter(function (r) {
        return r.buckets.indexOf('7天新锐') !== -1 || r.buckets.indexOf('今日热榜') !== -1;
      }), function (r) {
        return (r.stars_today || r.stars_avg || 0);
      });

      var spotItems = [
        sHg && { label: 'HelloGitHub · 编辑严选', item: sHg },
        sIssue && { label: sIssue.buckets.indexOf('HelloGitHub投稿') !== -1 ? 'HelloGitHub · 每日投稿新星' : 'HelloGitHub · 最新月刊精选', item: sIssue },
        sHn && { label: 'Hacker News · 极客热议', item: sHn },
        sRise && { label: 'GitHub · 增速领跑', item: sRise }
      ].filter(Boolean);

      spotHost.innerHTML = spotItems.map(function (sp) {
        var g = sp.item;
        var thumbSrc = g.image_url || ('https://opengraph.githubassets.com/1/' + g.repo);
        var rateVal = g.stars_today > 0 ? g.stars_today : g.stars_avg;
        var rateTxt = g.stars_today > 0
          ? '+' + rateVal.toLocaleString() + ' 今日★'
          : (rateVal > 0 ? '日均 +' + rateVal.toLocaleString() + '★' : (g.hg_7d ? '7日 +' + g.hg_7d + '★' : '人工精选'));
        var desc = g.desc_zh || g.desc || '暂无简介';
        var links = '<a href="' + esc(g.url) + '" target="_blank" rel="noopener">GitHub →</a>';
        if (g.homepage) links += '<a href="' + esc(g.homepage) + '" target="_blank" rel="noopener">官网/体验 →</a>';
        if (g.hn_url) links += '<a href="' + esc(g.hn_url) + '" target="_blank" rel="noopener">HN ' + g.hn_points + '▲ →</a>';

        return '<article class="gh-spot">' +
          '<div class="gh-sp-media"><img src="' + esc(thumbSrc) + '" alt="' + esc(g.repo) + ' 预览图" onerror="var m=this.parentElement;if(m)m.remove();"></div>' +
          '<div class="gh-sp-body">' +
            '<div>' +
              '<div class="gh-sp-kicker"><span class="gh-sp-slot">' + esc(sp.label) + '</span>' +
                (g.category ? '<span class="gh-badge is-cat">' + esc(g.category) + '</span>' : '') +
                '<span class="gh-sp-rate">' + sparkSvg(g.hg_spark) + esc(rateTxt) + '</span></div>' +
              '<div style="margin-top:6px"><a class="gh-sp-repo" href="' + esc(g.url) + '" target="_blank" rel="noopener">' + esc(g.repo) + '</a></div>' +
              (g.title_zh ? '<div class="gh-sp-hook">' + esc(g.title_zh) + '</div>' : '') +
              '<p class="gh-sp-desc">' + esc(desc) + '</p>' +
              (g.highlights ? '<p class="gh-sp-hl">' + esc(g.highlights) + '</p>' : '') +
            '</div>' +
            '<div class="gh-sp-foot">' +
              '<span>' + esc(g.lang || '—') + ' · ★ ' + (g.total_stars > 0 ? g.total_stars.toLocaleString() : '—') + (g.created ? ' · 建库 ' + esc(g.created) : '') + '</span>' +
              '<span class="gh-sp-links">' + links + '</span>' +
            '</div>' +
          '</div>' +
        '</article>';
      }).join('');
    }

    // 2. 通道胶囊
    var bucketOrder = ['全部', '今日热榜', '本周热榜', 'HelloGitHub精选', 'HelloGitHub月刊', 'HelloGitHub投稿', 'HelloGitHub往期', 'HelloGitHub', 'Hacker News', '7天新锐', '14天潜质', '30天黑马', '效率自托管', '极客硬件', '近期飙升'];
    var bucketCounts = { '全部': repos.length };
    repos.forEach(function (g) {
      (g.buckets || []).forEach(function (b) { bucketCounts[b] = (bucketCounts[b] || 0) + 1; });
    });
    if (!bucketCounts[state.curBucket] && state.curBucket !== '全部') state.curBucket = '全部';
    var bPills = document.getElementById('bucket-pills');
    bPills.innerHTML = bucketOrder.filter(function (b) { return b === '全部' || bucketCounts[b]; }).map(function (b) {
      return '<button type="button" class="lang-pill" aria-pressed="' + (b === state.curBucket) + '" data-bucket="' + esc(b) + '">' + esc(b) + ' (' + (bucketCounts[b] || 0) + ')</button>';
    }).join('');
    bPills.querySelectorAll('[data-bucket]').forEach(function (btn) {
      btn.addEventListener('click', function () { state.curBucket = btn.dataset.bucket; state.ghExpanded = false; renderGithub(); });
    });

    // 3. 领域赛道胶囊
    var catOrder = ['全部领域', 'AI · Agent', '效率 · 桌面', '开发 · 底层', '前端 · 创意', '硬件 · 极客', '教程 · 指南'];
    var catCounts = { '全部领域': repos.length };
    repos.forEach(function (g) {
      if (g.category) catCounts[g.category] = (catCounts[g.category] || 0) + 1;
    });
    var cPills = document.getElementById('cat-pills');
    if (cPills) {
      cPills.innerHTML = catOrder.filter(function (c) { return c === '全部领域' || catCounts[c]; }).map(function (c) {
        return '<button type="button" class="lang-pill" aria-pressed="' + (c === state.curCat) + '" data-cat="' + esc(c) + '">' + esc(c) + ' (' + (catCounts[c] || 0) + ')</button>';
      }).join('');
      cPills.querySelectorAll('[data-cat]').forEach(function (btn) {
        btn.addEventListener('click', function () { state.curCat = btn.dataset.cat; state.ghExpanded = false; renderGithub(); });
      });
    }

    // 4. 语言胶囊（Top 8）与收藏计数字
    var langFreq = {};
    repos.forEach(function (g) { if (g.lang && g.lang !== '—') langFreq[g.lang] = (langFreq[g.lang] || 0) + 1; });
    var topLangs = Object.keys(langFreq).sort(function (a, b) { return langFreq[b] - langFreq[a]; }).slice(0, 8);
    if (state.curLang !== '全部' && topLangs.indexOf(state.curLang) === -1) state.curLang = '全部';
    var langs = ['全部'].concat(topLangs);
    var pills = document.getElementById('lang-pills');
    pills.innerHTML = '<span class="gh-filter-lbl">语言</span>' + langs.map(function (l) {
      return '<button type="button" class="lang-pill" aria-pressed="' + (l === state.curLang) + '" data-lang="' + esc(l) + '">' + esc(l) + '</button>';
    }).join('');
    pills.querySelectorAll('.lang-pill').forEach(function (b) {
      b.addEventListener('click', function () { state.curLang = b.dataset.lang; state.ghExpanded = false; renderGithub(); });
    });

    var favBtn = document.getElementById('gh-only-fav');
    if (favBtn) {
      var savedCnt = repos.filter(function (g) { return savedMap[g.repo.toLowerCase()]; }).length;
      favBtn.textContent = '★ 收藏 (' + savedCnt + ')';
      favBtn.setAttribute('aria-pressed', String(state.onlyFav));
    }

    // 5. 过滤与排序
    var list = repos.filter(function (g) {
      if (state.curBucket !== '全部' && (g.buckets || []).indexOf(state.curBucket) === -1) return false;
      if (state.curCat !== '全部领域' && g.category !== state.curCat) return false;
      if (state.curLang !== '全部' && g.lang !== state.curLang) return false;
      if (state.onlyNew && !g.is_new_entry) return false;
      if (state.onlyCn && !g.has_chinese) return false;
      if (state.onlyImg && !g.image_url) return false;
      if (state.onlyFav && !savedMap[g.repo.toLowerCase()]) return false;
      if (!q) return true;
      var haystack = [g.repo, g.title_zh || '', g.highlights || '', g.desc_zh || '', g.desc || '', g.lang || '', g.category || ''].concat(g.topics || [], g.buckets || []).join(' ').toLowerCase();
      return haystack.indexOf(q) !== -1;
    });

    if (state.ghSort === 'mix') {
      list.sort(function (a, b) { return (a.rank || 999) - (b.rank || 999); });
    } else if (state.ghSort === 'rate') {
      list.sort(function (a, b) { return (b.stars_today || b.stars_avg) - (a.stars_today || a.stars_avg); });
    } else if (state.ghSort === 'newest') {
      list.sort(function (a, b) { return (b.created || '').localeCompare(a.created || '') || b.total_stars - a.total_stars; });
    } else {
      list.sort(function (a, b) { return b.total_stars - a.total_stars; });
    }

    var ghGrid = document.getElementById('gh-grid');
    var ghMore = document.getElementById('gh-more');
    if (!list.length) {
      ghGrid.innerHTML = '<div class="status-callout" style="grid-column:1/-1">当前筛选条件下无匹配仓库。</div>';
      ghMore.style.display = 'none';
      return;
    }

    var isDefaultView = !q && state.curBucket === '全部' && state.curCat === '全部领域' && state.curLang === '全部' && !state.onlyNew && !state.onlyCn && !state.onlyImg && !state.onlyFav;
    var showAll = state.ghExpanded || !isDefaultView;
    var shown = showAll ? list : list.slice(0, 12);

    ghGrid.innerHTML = shown.map(function (g, idx) {
      var desc = g.desc_zh || g.desc || '暂无简介';
      var rateVal = g.stars_today > 0 ? g.stars_today : g.stars_avg;
      var rateLabel = g.stars_today > 0
        ? '+' + rateVal.toLocaleString() + ' 今日 ★'
        : (rateVal > 0 ? '日均 +' + rateVal.toLocaleString() + ' ★' : (g.hg_7d > 0 ? '7日 +' + g.hg_7d + ' ★' : '人工精选'));

      var badges = (g.buckets || []).map(function (b) {
        var cls = (b === '7天新锐' || b === '14天潜质') ? 'gh-badge is-new'
          : (b.indexOf('HelloGitHub') === 0 ? 'gh-badge is-hg'
          : (b === 'Hacker News' ? 'gh-badge is-hn'
          : (b === '30天黑马' || b === '本周热榜' ? 'gh-badge is-dark' : 'gh-badge')));
        return '<span class="' + cls + '">' + esc(b) + '</span>';
      }).join('');
      if (g.is_new_entry) badges += '<span class="gh-badge is-delta">新入榜</span>';
      if (g.star_delta > 0) badges += '<span class="gh-badge is-delta">较前日+' + g.star_delta.toLocaleString() + '★</span>';
      if (g.category) badges += '<span class="gh-badge is-cat">' + esc(g.category) + '</span>';
      if (g.created) badges += '<span class="gh-badge">建库 ' + esc(g.created) + '</span>';
      if (g.has_chinese) badges += '<span class="gh-badge">中文</span>';
      (g.topics || []).slice(0, 2).forEach(function (t) {
        if (t !== '精选' && t !== '社区投稿') badges += '<span class="gh-badge">' + esc(t) + '</span>';
      });

      var isSaved = Boolean(savedMap[g.repo.toLowerCase()]);
      var canExpand = desc.length > 96 || Boolean(g.highlights) || Boolean(g.image_url);
      var inlineLinks = '';
      if (g.homepage) inlineLinks += '<a href="' + esc(g.homepage) + '" target="_blank" rel="noopener">体验/主页 ↗</a>';
      if (g.hn_url) inlineLinks += '<a href="' + esc(g.hn_url) + '" target="_blank" rel="noopener">HN ' + g.hn_points + '▲ ↗</a>';

      return '<article class="gh-entry">' +
        '<div class="gh-entry-top">' +
          '<a class="gh-entry-name" href="' + esc(g.url) + '" target="_blank" rel="noopener">#' + (idx + 1) + ' ' + esc(g.repo) + '</a>' +
          '<span class="gh-entry-right">' +
            sparkSvg(g.hg_spark) +
            '<span class="gh-entry-star">' + rateLabel + '</span>' +
            '<button type="button" class="gh-fav-btn" aria-pressed="' + isSaved + '" data-fav="' + esc(g.repo) + '" title="收藏到本地清单">' + (isSaved ? '★' : '☆') + '</button>' +
          '</span>' +
        '</div>' +
        '<div class="gh-badges">' + badges + '</div>' +
        (g.title_zh ? '<div class="gh-entry-hook">' + esc(g.title_zh) + '</div>' : '') +
        '<p class="gh-entry-desc">' + esc(desc) + '</p>' +
        (canExpand ? '<div class="gh-inline-preview">' +
          (g.highlights ? '<p class="gh-sp-hl"><strong>亮点：</strong>' + esc(g.highlights) + '</p>' : '') +
          (g.image_url ? '<img loading="lazy" src="' + esc(g.image_url) + '" alt="' + esc(g.repo) + '" onerror="this.remove()">' : '') +
        '</div><button type="button" class="gh-expand-btn">' + (g.image_url ? '展开完整解读与预览图 ▾' : '展开完整解读 ▾') + '</button>' : '') +
        '<div class="gh-entry-foot"><span>语言 ' + esc(g.lang) + '</span><span>总星 ' + (g.total_stars > 0 ? g.total_stars.toLocaleString() : '—') + '</span><span>Fork ' + (g.forks > 0 ? g.forks.toLocaleString() : '—') + '</span>' +
          (g.license ? '<span>' + esc(g.license) + '</span>' : '') + inlineLinks +
        '</div>' +
      '</article>';
    }).join('');

    ghGrid.querySelectorAll('.gh-expand-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var card = btn.closest('.gh-entry');
        if (!card) return;
        var open = card.classList.toggle('is-open');
        btn.textContent = open ? '收起详情 ▴' : (card.querySelector('.gh-inline-preview img') ? '展开完整解读与预览图 ▾' : '展开完整解读 ▾');
      });
    });
    ghGrid.querySelectorAll('[data-fav]').forEach(function (btn) {
      btn.addEventListener('click', function () { toggleFav(btn.dataset.fav); });
    });

    if (isDefaultView && list.length > 12) {
      ghMore.style.display = 'inline-block';
      ghMore.textContent = state.ghExpanded ? '收起至前 12 个项目' : '展开全部 ' + list.length + ' 个开源项目';
    } else {
      ghMore.style.display = 'none';
    }
  }

  document.getElementById('global-search').addEventListener('input', function (e) {
    state.query = e.target.value;
    renderTracks();
    renderHeatmap();
    renderGithub();
  });

  document.getElementById('tab-xhs-classic').addEventListener('click', function () {
    state.xhsTab = 'classic'; state.xhsExpanded = tweaks.density === 'all'; renderTracks();
  });
  document.getElementById('tab-xhs-today').addEventListener('click', function () {
    state.xhsTab = 'today'; state.xhsExpanded = tweaks.density === 'all'; renderTracks();
  });
  document.getElementById('xhs-more').addEventListener('click', function () {
    state.xhsExpanded = !state.xhsExpanded; renderTracks();
  });
  document.getElementById('bili-more').addEventListener('click', function () {
    state.biliExpanded = !state.biliExpanded; renderTracks();
  });
  document.getElementById('dm-more').addEventListener('click', function () {
    state.dmExpanded = !state.dmExpanded; renderHeatmap();
  });
  document.getElementById('gh-more').addEventListener('click', function () {
    state.ghExpanded = !state.ghExpanded; renderGithub();
  });
  document.getElementById('gh-sort-btn').addEventListener('click', function () {
    var order = ['mix', 'rate', 'newest', 'total'];
    var labels = { mix: '当前排序：综合推荐', rate: '当前排序：增长速度', newest: '当前排序：最新建库', total: '当前排序：全网总星数' };
    state.ghSort = order[(order.indexOf(state.ghSort) + 1) % order.length];
    this.textContent = labels[state.ghSort];
    renderGithub();
  });
  document.getElementById('gh-only-new').addEventListener('click', function () {
    state.onlyNew = !state.onlyNew; this.setAttribute('aria-pressed', String(state.onlyNew)); state.ghExpanded = false; renderGithub();
  });
  document.getElementById('gh-only-cn').addEventListener('click', function () {
    state.onlyCn = !state.onlyCn; this.setAttribute('aria-pressed', String(state.onlyCn)); state.ghExpanded = false; renderGithub();
  });
  document.getElementById('gh-only-img').addEventListener('click', function () {
    state.onlyImg = !state.onlyImg; this.setAttribute('aria-pressed', String(state.onlyImg)); state.ghExpanded = false; renderGithub();
  });
  document.getElementById('gh-only-fav').addEventListener('click', function () {
    state.onlyFav = !state.onlyFav; state.ghExpanded = false; renderGithub();
  });

  document.getElementById('theme-toggle').addEventListener('click', function () {
    tweaks.theme = tweaks.theme === 'dark' ? 'light' : 'dark';
    applyTweaks(true);
  });

  var twOpen = document.getElementById('tweaks-open');
  var twPanel = document.getElementById('tweaks-panel');
  var twClose = document.getElementById('tweaks-close');
  twOpen.addEventListener('click', function () { twOpen.hidden = true; twPanel.hidden = false; });
  twClose.addEventListener('click', function () { twPanel.hidden = true; twOpen.hidden = false; });

  document.querySelectorAll('[data-tw-theme]').forEach(function (btn) {
    btn.addEventListener('click', function () { tweaks.theme = btn.getAttribute('data-tw-theme'); applyTweaks(true); });
  });
  document.querySelectorAll('[data-tw-size]').forEach(function (btn) {
    btn.addEventListener('click', function () { tweaks.fontScale = Number(btn.getAttribute('data-tw-size')); applyTweaks(true); });
  });
  document.querySelectorAll('[data-tw-density]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      tweaks.density = btn.getAttribute('data-tw-density');
      state.xhsExpanded = tweaks.density === 'all';
      state.biliExpanded = tweaks.density === 'all';
      applyTweaks(true);
      renderTracks();
    });
  });
  document.getElementById('tweaks-reset').addEventListener('click', function () {
    tweaks = Object.assign({}, DEFAULTS);
    state.xhsExpanded = false;
    state.biliExpanded = false;
    try { localStorage.removeItem('comments_daily_tweaks'); } catch (e) {}
    applyTweaks(false);
    renderTracks();
  });

  renderHeaderAndMatrix();
  renderTracks();
  renderHeatmap();
  renderGithub();
  applyTweaks(false);
})();
