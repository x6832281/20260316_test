(function () {
  var INITIAL_DATA = window.__DAILY_DATA__;
  if (!INITIAL_DATA) return;
  var INITIAL_DATE = INITIAL_DATA.date;
  var ARCHIVE_INDEX = Array.isArray(INITIAL_DATA.archive) ? INITIAL_DATA.archive : [];
  var D = INITIAL_DATA;
  var issueCache = {};
  if (INITIAL_DATE) issueCache[INITIAL_DATE] = INITIAL_DATA;
  var pendingIssueDate = '';

  var EMOTE_RE = /\[[^\[\]]{1,20}\]/g;
  var FRESH_BUCKETS = { '7天新锐': 1, '14天潜质': 1, '30天黑马': 1, '效率自托管': 1, '极客硬件': 1, '近期飙升': 1 };

  function esc(s) {
    return String(s || '').replace(/[&<>'"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c];
    });
  }

  function cut(s, n) {
    return s.length > n ? s.slice(0, n) + '…' : s;
  }

  function cleanComment(s) {
    return String(s || '').replace(EMOTE_RE, '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
  }

  function fmtDateShort(timeStr, baseDate) {
    var t = String(timeStr || '');
    if (t.length < 10) return '';
    return (baseDate && t.slice(0, 4) === baseDate.slice(0, 4)) ? t.slice(5, 10) : t.slice(0, 10);
  }

  function heroScore(likes, text, timeStr, dateStr) {
    var clean = cleanComment(text);
    if (clean.length < 10 || clean.length > 95 || String(text || '').toLowerCase().indexOf('http') !== -1) return -1;
    if (/正片吧|点击链接|求带|盖楼/.test(clean)) return -1;
    var ageFactor = 0.5;
    if (dateStr && timeStr && timeStr.length >= 10) {
      var dNow = Date.parse(dateStr.slice(0, 10) + 'T00:00:00Z');
      var dCmt = Date.parse(timeStr.slice(0, 10) + 'T00:00:00Z');
      if (!isNaN(dNow) && !isNaN(dCmt)) {
        var ageDays = Math.max(0, Math.round((dNow - dCmt) / 86400000));
        ageFactor = ageDays <= 14 ? 1.0 : (ageDays <= 45 ? 0.75 : 0.35);
      }
    }
    var lenBonus = (clean.length >= 14 && clean.length <= 58) ? 1.15 : 0.9;
    return likes * ageFactor * lenBonus;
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

  function matchBucket(g, bucket) {
    if (bucket === '全部') return true;
    var bs = g.buckets || [];
    if (bucket === 'HelloGitHub') return bs.some(function (b) { return b.indexOf('HelloGitHub') === 0; });
    if (bucket === 'Hacker News') return bs.indexOf('Hacker News') !== -1 || (g.hn_points || 0) > 0;
    if (bucket === '近30天新锐') return bs.some(function (b) { return Boolean(FRESH_BUCKETS[b]); });
    return bs.indexOf(bucket) !== -1;
  }

  function buildTypoCover(g, rateVal, rateTxt) {
    var shortName = g.repo.split('/')[1] || g.repo;
    var starsTxt = g.total_stars > 0 ? g.total_stars.toLocaleString() : '—';
    var rateShort = g.stars_today > 0 ? '+' + rateVal.toLocaleString() : (rateVal > 0 ? '+' + rateVal.toLocaleString() + '/日' : (g.hg_7d ? '+' + g.hg_7d : '精选'));
    var thirdStat = g.hn_points > 0
      ? '<div><span>HN 热度</span><strong>' + g.hn_points + '▲</strong></div>'
      : (g.forks > 0 ? '<div><span>FORKS</span><strong>' + g.forks.toLocaleString() + '</strong></div>' : '<div><span>来源</span><strong>策展</strong></div>');
    return '<div class="gh-sp-typo">' +
      '<div class="gh-sp-typo-top"><span>' + esc(g.lang || 'CODE') + '</span><span>' + esc(g.created ? '建库 ' + g.created : (g.license || 'OPEN SOURCE')) + '</span></div>' +
      '<div class="gh-sp-typo-name">' + esc(shortName) + '</div>' +
      '<div class="gh-sp-typo-stats">' +
        '<div><span>STARS</span><strong>' + esc(starsTxt) + '</strong></div>' +
        '<div><span>' + esc(g.stars_today > 0 ? '今日增速' : '日均增速') + '</span><strong>' + esc(rateShort) + '</strong></div>' +
        thirdStat +
      '</div>' +
    '</div>';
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
    var tcMeta = document.querySelector('meta[name="theme-color"]');
    if (tcMeta) tcMeta.setAttribute('content', tweaks.theme === 'dark' ? '#131518' : (tweaks.theme === 'warm' ? '#F3ECE0' : '#F4F4EF'));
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
      (D.xhs || []).map(function (e) { return { plat: '小红书', likes: e.likes, user: e.user, content: e.content, time: e.time, title: e.note, url: e.url, extra: '笔记赞 ' + e.note_likes }; }),
      (D.bili || []).map(function (e) { return { plat: 'B站', likes: e.likes, user: e.user, content: e.content, time: e.time, title: e.video, url: e.url, extra: '播放 ' + fmtWan(e.view) }; })
    );
    var heroC = allC.slice().sort(function (a, b) {
      return heroScore(b.likes, b.content, b.time, D.date) - heroScore(a.likes, a.content, a.time, D.date);
    })[0];
    var ghList = D.github || [];
    var topGh = ghList.slice().sort(function (a, b) {
      return (b.stars_today || b.stars_avg || 0) - (a.stars_today || a.stars_avg || 0);
    })[0];
    var topGhRate = topGh ? (topGh.stars_today || topGh.stars_avg || 0) : 0;
    var hgTotal = ghList.filter(function (g) { return matchBucket(g, 'HelloGitHub'); }).length;
    var newEntryCnt = ghList.filter(function (g) { return Boolean(g.is_new_entry); }).length;
    var topDm = (D.danmaku || [])[0];

    var heroEl = document.getElementById('hero-spread');
    if (heroEl && heroC) {
      var txt = cleanComment(heroC.content) || heroC.content;
      var splitIdx = Math.max(txt.lastIndexOf('，'), txt.lastIndexOf('。'), txt.lastIndexOf('？'));
      var headHtml = splitIdx > 4 && splitIdx < txt.length - 3
        ? esc(txt.slice(0, splitIdx + 1)) + '<span class="hl-mark">' + esc(txt.slice(splitIdx + 1)) + '</span>'
        : '<span class="hl-mark">' + esc(txt) + '</span>';
      var badgeCls = heroC.plat === '小红书' ? 'badge xhs' : 'badge';
      var ghNote = topGh ? '；开源雷达由 ' + esc(topGh.repo) + '（+' + topGhRate.toLocaleString() + ' ★）领跑' : '';
      var heroDate = fmtDateShort(heroC.time, D.date);
      heroEl.innerHTML =
        '<div class="spread-tag"><span class="' + badgeCls + '">编辑部头条</span> ' + esc(heroC.plat) + '近期高赞精选' + (heroDate ? ' · ' + esc(heroDate) : '') + '</div>' +
        '<h1 class="spread-headline">「' + headHtml + '」</h1>' +
        '<p class="editor-note">编者手记：' + esc(D.date) + ' 精选近期高共鸣评论来自 ' + esc(heroC.plat) + '《' + esc(cut(heroC.title, 26)) + '》（' + esc(heroC.extra) + '），作者 ' + esc(heroC.user) + ' 获 ' + heroC.likes.toLocaleString() + ' 赞' + ghNote + '。</p>' +
        '<div class="spread-meta">' +
          '<span>作者：<strong>' + esc(heroC.user) + '</strong> / 出自 <a href="' + esc(heroC.url) + '" target="_blank" rel="noopener">《' + esc(cut(heroC.title, 28)) + '》</a></span>' +
          '<span class="spread-likes">♥ ' + heroC.likes.toLocaleString() + ' 赞</span>' +
        '</div>';
    } else if (heroEl && topGh) {
      heroEl.innerHTML =
        '<div class="spread-tag"><span class="badge">开源专刊</span> ' + esc(D.date) + ' 仅收录开源雷达数据</div>' +
        '<h1 class="spread-headline"><span class="hl-mark">' + esc(topGh.repo) + '</span></h1>' +
        '<p class="editor-note">编者手记：' + esc(D.date) + ' 未收录小红书与 B 站评论，本期以开源雷达领跑项目为主封面。' + esc(topGh.title_zh || topGh.desc_zh || topGh.desc || '') + '</p>' +
        '<div class="spread-meta">' +
          '<span><a href="' + esc(topGh.url) + '" target="_blank" rel="noopener">前往 GitHub 仓库 →</a></span>' +
          '<span class="spread-likes">+' + topGhRate.toLocaleString() + ' ★</span>' +
        '</div>';
    } else if (heroEl) {
      heroEl.innerHTML =
        '<div class="spread-tag"><span class="badge">归档提示</span> ' + esc(D.date) + '</div>' +
        '<h1 class="spread-headline">本期暂无头条记录</h1>' +
        '<p class="editor-note">请通过页眉期号下拉框切换其他归档日期。</p>';
    }

    var xhsSel = (D.xhs || []).length ? (D.xhs_selected || D.xhs.length) : 0;
    var biliSel = (D.bili || []).length ? (D.bili_selected || D.bili.length) : 0;
    var hasDm = (D.danmaku || []).length > 0;
    var hasXhs = (D.xhs || []).length > 0 || Number(D.xhs_total || 0) > 0;
    var cells = [
      { idx: '#1', cls: 'is-ink', num: heroC ? heroC.likes.toLocaleString() : '—', lbl: heroC ? '头条精选获赞（' + heroC.plat + '）' : '本期无评论头条' },
      { idx: '#2', cls: 'is-marker', num: hasDm ? Number(D.dm_total || 0).toLocaleString() : '—', lbl: 'B站去噪弹幕总量' },
      { idx: '#3', cls: '', num: hasXhs ? Number(D.xhs_total || 0).toLocaleString() : '—', lbl: '小红书入池评论数' },
      { idx: '#4', cls: '', num: (xhsSel + biliSel) > 0 ? String(xhsSel + biliSel) : '—', lbl: '入选精选（' + xhsSel + '+' + biliSel + '）' },
      { idx: '#5', cls: 'is-marker', href: '#sec-github', num: topGh ? '+' + topGhRate.toLocaleString() : '—', lbl: 'GitHub 增速领跑 ★ ↗' },
      { idx: '#6', cls: '', href: '#sec-github', num: ghList.length ? String(D.gh_count || ghList.length) : '—', lbl: '开源雷达（HG ' + hgTotal + '）↗' },
      { idx: '#7', cls: '', numCls: 'is-word', num: topDm ? cut(topDm.text, 6) : '—', lbl: topDm ? '头号弹幕（' + topDm.count.toLocaleString() + ' 次）' : '头号弹幕' },
      { idx: '#8', cls: '', num: ghList.length ? String(newEntryCnt) : '—', lbl: '本期新入榜仓库' },
      { idx: '#9', cls: '', num: (hasDm || (D.bili || []).length) ? String(D.dm_videos || D.bili_videos || 0) : '—', lbl: '扫描 B 站热门视频' }
    ];
    document.getElementById('matrix-grid').innerHTML = cells.map(function (c) {
      var tag = c.href ? 'a href="' + c.href + '"' : 'div';
      var endTag = c.href ? 'a' : 'div';
      return '<' + tag + ' class="m-cell ' + c.cls + '">' +
        '<span class="m-idx">' + c.idx + '</span>' +
        '<div class="m-num ' + (c.numCls || '') + '">' + esc(c.num) + '</div>' +
        '<div class="m-lbl">' + esc(c.lbl) + '</div>' +
      '</' + endTag + '>';
    }).join('');
  }

  function renderTracks() {
    var q = state.query.trim().toLowerCase();
    var defaultLimit = tweaks.density === 'all' ? 999 : (Number(tweaks.density) || 5);

    var xClassic = D.xhs || [];
    var xToday = D.xhs_today || [];
    document.getElementById('tab-xhs-classic').textContent = '精选高赞 (' + xClassic.length + ')';
    document.getElementById('tab-xhs-today').textContent = '24 小时最新 (' + xToday.length + ')';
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
        : (!xSource.length && !q ? esc(D.date) + ' 本期未收录小红书高赞评论数据。' : '当前检索关键词下无匹配的小红书热评。')) + '</li>';
      xMoreBtn.style.display = 'none';
    } else {
      var x0 = xList[0];
      var x0Txt = cleanComment(x0.content) || x0.content;
      var x0Date = fmtDateShort(x0.time, D.date);
      xFeatEl.innerHTML =
        '<div class="featured-pick">' +
          '<div class="fp-top"><span>#' + x0.rank + ' / ' + esc(x0.user) + (x0Date ? ' · ' + esc(x0Date) : '') + '</span><span class="fp-likes">♥ ' + x0.likes.toLocaleString() + '</span></div>' +
          '<p class="fp-quote">「' + esc(x0Txt) + '」</p>' +
          '<div class="fp-src"><a href="' + esc(x0.url) + '" target="_blank" rel="noopener">出自《' + esc(cut(x0.note, 26)) + '》</a> / 笔记赞 ' + esc(x0.note_likes) + '</div>' +
        '</div>';
      var xLimit = state.xhsExpanded ? xList.length : Math.min(1 + defaultLimit, xList.length);
      xListEl.innerHTML = xList.slice(1, xLimit).map(function (e) {
        var cDate = fmtDateShort(e.time, D.date);
        return '<li class="rank-item">' +
          '<span class="rank-no">#' + e.rank + '</span>' +
          '<div class="rank-body">' +
            '<p class="rank-quote">' + esc(cleanComment(e.content) || e.content) + '</p>' +
            '<div class="rank-info"><span class="rank-likes">♥ ' + e.likes.toLocaleString() + '</span><span>' + esc(e.user) + '</span>' +
              (cDate ? '<span>' + esc(cDate) + '</span>' : '') +
              '<a href="' + esc(e.url) + '" target="_blank" rel="noopener">《' + esc(cut(e.note, 22)) + '》</a></div>' +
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

    document.getElementById('bili-meta').textContent = (D.bili || []).length
      ? (D.bili_videos || 50) + ' 个热门视频 / 入选 ' + (D.bili_selected || D.bili.length) + ' 条（≥' + (D.bili_min_likes || 30) + ' 赞）'
      : '本期未收录';
    var bList = (D.bili || []).filter(function (e) {
      if (!q) return true;
      return e.content.toLowerCase().indexOf(q) !== -1 || e.video.toLowerCase().indexOf(q) !== -1 || e.user.toLowerCase().indexOf(q) !== -1;
    });
    var bFeatEl = document.getElementById('bili-featured');
    var bListEl = document.getElementById('bili-list');
    var bMoreBtn = document.getElementById('bili-more');

    if (!bList.length) {
      bFeatEl.innerHTML = '';
      bListEl.innerHTML = '<li class="status-callout">' + (!(D.bili || []).length && !q
        ? esc(D.date) + ' 本期未收录 B 站高赞评论数据。'
        : '当前检索关键词下无匹配的 B 站热评。') + '</li>';
      bMoreBtn.style.display = 'none';
    } else {
      var b0 = bList[0];
      var b0Txt = cleanComment(b0.content) || b0.content;
      var b0Date = fmtDateShort(b0.time, D.date);
      bFeatEl.innerHTML =
        '<div class="featured-pick">' +
          '<div class="fp-top"><span>#' + b0.rank + ' / ' + esc(b0.user) + (b0Date ? ' · ' + esc(b0Date) : '') + '</span><span class="fp-likes">♥ ' + b0.likes.toLocaleString() + '</span></div>' +
          '<p class="fp-quote">「' + esc(b0Txt) + '」</p>' +
          '<div class="fp-src"><a href="' + esc(b0.url) + '" target="_blank" rel="noopener">出自《' + esc(cut(b0.video, 26)) + '》</a> / 播放 ' + fmtWan(b0.view) + '</div>' +
        '</div>';
      var bLimit = state.biliExpanded ? bList.length : Math.min(1 + defaultLimit, bList.length);
      bListEl.innerHTML = bList.slice(1, bLimit).map(function (e) {
        var cDate = fmtDateShort(e.time, D.date);
        return '<li class="rank-item">' +
          '<span class="rank-no">#' + e.rank + '</span>' +
          '<div class="rank-body">' +
            '<p class="rank-quote">' + esc(cleanComment(e.content) || e.content) + '</p>' +
            '<div class="rank-info"><span class="rank-likes">♥ ' + e.likes.toLocaleString() + '</span><span>' + esc(e.user) + '</span>' +
              (cDate ? '<span>' + esc(cDate) + '</span>' : '') +
              '<a href="' + esc(e.url) + '" target="_blank" rel="noopener">《' + esc(cut(e.video, 22)) + '》</a></div>' +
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
      grid.innerHTML = '<div class="status-callout" style="grid-column:1/-1">' + (!(D.danmaku || []).length && !q
        ? esc(D.date) + ' 本期未收录弹幕数据。'
        : '无匹配弹幕记录。') + '</div>';
      var insp = document.getElementById('dm-inspect');
      if (insp && !(D.danmaku || []).length) insp.textContent = '本期无弹幕样本。';
    } else {
      grid.innerHTML = shown.map(function (d) {
        var lv = d.count >= 100 ? 'lv4' : (d.count >= 40 ? 'lv3' : (d.count >= 20 ? 'lv2' : 'lv1'));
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

    // 1. 编辑部四象限头牌推荐（绝不使用丑白 GitHub OpenGraph 默认图）
    var spotHead = document.querySelector('.gh-spot-head');
    var spotHost = document.getElementById('gh-spotlights');
    if (spotHead) spotHead.hidden = !repos.length;
    if (spotHost) {
      spotHost.hidden = !repos.length;
      if (!repos.length) spotHost.innerHTML = '';
    }
    if (spotHost && repos.length) {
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
        return (r.image_url ? 260 : 0) + (r.hg_votes || 0) * 12 + (r.hg_7d || 0) * 0.45 + Math.min(250, (r.total_stars || 0) / 60);
      });
      var sIssue = pickSpot(repos.filter(function (r) {
        return r.buckets.indexOf('HelloGitHub月刊') !== -1 || r.buckets.indexOf('HelloGitHub投稿') !== -1;
      }), function (r) {
        var recentBonus = (r.created || '') >= '2026-06' ? 220 : ((r.created || '') >= '2025-06' ? 80 : 0);
        return recentBonus + (r.image_url ? 180 : 0) + (r.stars_avg || 0) * 2 + Math.min(450, (r.total_stars || 0) * 0.04);
      });
      var sHn = pickSpot(repos.filter(function (r) {
        return (r.hn_points || 0) > 0 || r.buckets.indexOf('Hacker News') !== -1;
      }), function (r) {
        return r.hn_points || 0;
      });
      var sRise = pickSpot(repos.filter(function (r) {
        return r.buckets.indexOf('7天新锐') !== -1 || r.buckets.indexOf('今日热榜') !== -1;
      }), function (r) {
        return r.stars_today || r.stars_avg || 0;
      });

      var spotItems = [
        sHg && { label: 'HelloGitHub · 编辑严选', item: sHg },
        sIssue && { label: sIssue.buckets.indexOf('HelloGitHub投稿') !== -1 ? 'HelloGitHub · 社区投稿精选' : 'HelloGitHub · 最新月刊精选', item: sIssue },
        sHn && { label: 'Hacker News · 极客热议', item: sHn },
        sRise && { label: 'GitHub · 增速领跑', item: sRise }
      ].filter(Boolean);

      spotHost.innerHTML = spotItems.map(function (sp, spIdx) {
        var g = sp.item;
        var rateVal = g.stars_today > 0 ? g.stars_today : g.stars_avg;
        var rateTxt = g.stars_today > 0
          ? '+' + rateVal.toLocaleString() + ' 今日★'
          : (rateVal > 0 ? '日均 +' + rateVal.toLocaleString() + '★' : (g.hg_7d ? '7日 +' + g.hg_7d + '★' : '人工精选'));
        var desc = g.desc_zh || g.desc || '暂无简介';
        var links = '<a href="' + esc(g.url) + '" target="_blank" rel="noopener">GitHub →</a>';
        if (g.homepage) links += '<a href="' + esc(g.homepage) + '" target="_blank" rel="noopener">官网/体验 →</a>';
        if (g.hn_url) links += '<a href="' + esc(g.hn_url) + '" target="_blank" rel="noopener">HN ' + g.hn_points + '▲ →</a>';

        var mediaHtml = g.image_url
          ? '<img data-sp-idx="' + spIdx + '" src="' + esc(g.image_url) + '" alt="' + esc(g.repo) + ' 预览图">'
          : buildTypoCover(g, rateVal, rateTxt);

        return '<article class="gh-spot">' +
          '<div class="gh-sp-media">' + mediaHtml + '</div>' +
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

      spotHost.querySelectorAll('img[data-sp-idx]').forEach(function (img) {
        img.addEventListener('error', function () {
          var sp = spotItems[Number(img.getAttribute('data-sp-idx'))];
          if (sp && img.parentElement) {
            var g = sp.item;
            var rv = g.stars_today > 0 ? g.stars_today : g.stars_avg;
            img.parentElement.innerHTML = buildTypoCover(g, rv, '');
          }
        });
      });
    }

    // 2. 精简 6 项通道胶囊（单行清晰可读）
    var bucketGroups = ['全部', '今日热榜', '本周热榜', 'HelloGitHub', 'Hacker News', '近30天新锐'];
    var bucketCounts = {};
    bucketGroups.forEach(function (b) {
      bucketCounts[b] = repos.filter(function (g) { return matchBucket(g, b); }).length;
    });
    if (bucketGroups.indexOf(state.curBucket) === -1) state.curBucket = '全部';
    var bPills = document.getElementById('bucket-pills');
    bPills.innerHTML = bucketGroups.filter(function (b) { return b === '全部' || bucketCounts[b]; }).map(function (b) {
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

    // 4. 语言胶囊（Top 6，保持单行整洁）与收藏计数
    var langFreq = {};
    repos.forEach(function (g) { if (g.lang && g.lang !== '—') langFreq[g.lang] = (langFreq[g.lang] || 0) + 1; });
    var topLangs = Object.keys(langFreq).sort(function (a, b) { return langFreq[b] - langFreq[a]; }).slice(0, 6);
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
      if (!matchBucket(g, state.curBucket)) return false;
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

    var hasActiveFilter = Boolean(q) || state.curBucket !== '全部' || state.curCat !== '全部领域' || state.curLang !== '全部' || state.onlyNew || state.onlyCn || state.onlyImg || state.onlyFav;
    var resetBtn = document.getElementById('gh-reset-btn');
    if (resetBtn) resetBtn.hidden = !hasActiveFilter;

    var ghGrid = document.getElementById('gh-grid');
    var ghMore = document.getElementById('gh-more');
    if (!repos.length) {
      ghGrid.innerHTML = '<div class="status-callout" style="grid-column:1/-1">' + esc(D.date) + ' 本期未收录 GitHub 开源项目数据。</div>';
      ghMore.style.display = 'none';
      return;
    }
    if (!list.length) {
      ghGrid.innerHTML = '<div class="status-callout" style="grid-column:1/-1">当前筛选条件下无匹配仓库。<button type="button" class="inline-reset-btn" id="inline-reset-gh">重置全部筛选</button></div>';
      var irb = document.getElementById('inline-reset-gh');
      if (irb) irb.addEventListener('click', resetFilters);
      ghMore.style.display = 'none';
      return;
    }

    var isDefaultView = !hasActiveFilter;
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

  function resetFilters() {
    state.query = '';
    var si = document.getElementById('global-search');
    if (si) si.value = '';
    state.curBucket = '全部';
    state.curCat = '全部领域';
    state.curLang = '全部';
    state.onlyNew = false;
    state.onlyCn = false;
    state.onlyImg = false;
    state.onlyFav = false;
    state.ghExpanded = false;
    ['gh-only-new', 'gh-only-cn', 'gh-only-img'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.setAttribute('aria-pressed', 'false');
    });
    renderTracks();
    renderHeatmap();
    renderGithub();
  }

  function renderAll() {
    var archBadge = document.getElementById('archive-badge');
    if (archBadge) archBadge.hidden = (D.date === INITIAL_DATE);
    renderHeaderAndMatrix();
    renderTracks();
    renderHeatmap();
    renderGithub();
    applyTweaks(false);
  }

  function initIssueSelector() {
    var sel = document.getElementById('issue-select');
    if (!sel || ARCHIVE_INDEX.length <= 1) return;
    sel.innerHTML = ARCHIVE_INDEX.map(function (item) {
      var tags = [];
      if (item.date === INITIAL_DATE) tags.push('本期');
      if (item.xhs || item.bili) tags.push('评论' + ((item.xhs || 0) + (item.bili || 0)));
      if (item.gh) tags.push('开源' + item.gh);
      var suffix = tags.length ? ' · ' + tags.join(' / ') : '';
      return '<option value="' + esc(item.date) + '">' + esc(item.date + (item.weekday ? ' ' + item.weekday.slice(2) : '') + suffix) + '</option>';
    }).join('');
    sel.value = INITIAL_DATE;
    sel.hidden = false;
    sel.addEventListener('change', function () {
      switchIssue(sel.value);
    });
  }

  function applyIssuePayload(dateStr, payload) {
    D = payload;
    window.__DAILY_DATA__ = payload;
    state.xhsTab = 'classic';
    state.xhsExpanded = tweaks.density === 'all';
    state.biliExpanded = tweaks.density === 'all';
    state.dmExpanded = false;
    state.ghExpanded = false;
    var insp = document.getElementById('dm-inspect');
    if (insp) insp.textContent = '点击上方任意弹幕砖块，查看跨视频频次详情。';
    renderAll();
  }

  window.__receiveIssue = function (dateStr, payload) {
    if (!payload) return;
    issueCache[dateStr] = payload;
    if (pendingIssueDate === dateStr) {
      pendingIssueDate = '';
      applyIssuePayload(dateStr, payload);
    }
  };

  function switchIssue(dateStr) {
    if (!dateStr) return;
    if (issueCache[dateStr]) {
      pendingIssueDate = '';
      applyIssuePayload(dateStr, issueCache[dateStr]);
      return;
    }
    pendingIssueDate = dateStr;
    var sc = document.createElement('script');
    sc.src = './assets/issues/' + encodeURIComponent(dateStr) + '.js';
    sc.async = true;
    sc.onerror = function () {
      if (pendingIssueDate !== dateStr) return;
      pendingIssueDate = '';
      var sel = document.getElementById('issue-select');
      if (sel) sel.value = D.date;
    };
    document.head.appendChild(sc);
  }

  var ghResetBtn = document.getElementById('gh-reset-btn');
  if (ghResetBtn) ghResetBtn.addEventListener('click', resetFilters);

  document.getElementById('global-search').addEventListener('input', function (e) {
    state.query = e.target.value;
    renderTracks();
    renderHeatmap();
    renderGithub();
  });

  document.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
    var isTyping = tag === 'input' || tag === 'textarea' || tag === 'select';
    if (e.key === '/' && !isTyping && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      var si = document.getElementById('global-search');
      if (si) si.focus();
    } else if (e.key === 'Escape' && e.target && e.target.id === 'global-search') {
      if (e.target.value) {
        e.target.value = '';
        state.query = '';
        renderTracks();
        renderHeatmap();
        renderGithub();
      } else {
        e.target.blur();
      }
    }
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
    var labels = { mix: '排序：综合推荐', rate: '排序：增长速度', newest: '排序：最新建库', total: '排序：全网总星数' };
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

  // 页眉下拉式版式菜单
  var twWrap = document.querySelector('.header-tweaks-wrap');
  var twOpen = document.getElementById('tweaks-open');
  var twPanel = document.getElementById('tweaks-panel');
  var twClose = document.getElementById('tweaks-close');
  function setTwOpen(open) {
    twPanel.hidden = !open;
    twOpen.setAttribute('aria-expanded', String(open));
  }
  twOpen.addEventListener('click', function (e) {
    e.stopPropagation();
    setTwOpen(twPanel.hidden);
  });
  twClose.addEventListener('click', function () { setTwOpen(false); });
  document.addEventListener('click', function (e) {
    if (!twPanel.hidden && twWrap && !twWrap.contains(e.target)) setTwOpen(false);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !twPanel.hidden) setTwOpen(false);
  });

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

  initIssueSelector();
  renderAll();
})();
