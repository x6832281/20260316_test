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
  var ADULT_BUCKET = '18+ / 无审查';
  var ADULT_RE = /(?:\b(?:hentai|porn|nsfw|onlyfans|nude|xxx|erotic|jav|uncensored|r18|abliterated|ai[- ]girlfriend|ai[- ]waifu)\b|\b(?:ai|llm|gpt|claude|codex|deepseek|prompt)[-_ ]*jailbreak\b|\bjailbreak[-_ ]*(?:prompt|guide|skill|llm)\b|\brefusal[-_ ]?(?:removal|preamble)\b|\bremove\s+refusals\b|(?<!\w)18\+(?!\w)|\(18\+\)|\badult[\s\-]+(?:content|only|ai|image|video|game|18|site)\b|\bfor\s+adults\b|成人向|无审查|未审查|18禁|里番|涩图|色情|破甲|破限)/i;

  function safeUrl(u) {
    var s = String(u || '').trim();
    return /^https?:\/\//i.test(s) ? s : '';
  }

  function isAdultRepo(g) {
    if (!g) return false;
    if (g.is_adult) return true;
    var hay = [g.repo || '', g.title_zh || '', g.desc || ''].concat(g.topics || []).join(' ');
    return ADULT_RE.test(hay);
  }
  window.safeUrl = safeUrl;
  window.isAdultRepo = isAdultRepo;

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
    if (bucket === ADULT_BUCKET) return Boolean(g.is_adult);
    var bs = g.buckets || [];
    if (bucket === 'HelloGitHub') return bs.some(function (b) { return b.indexOf('HelloGitHub') === 0; });
    if (bucket === 'Hacker News') return bs.indexOf('Hacker News') !== -1 || (g.hn_points || 0) > 0;
    if (bucket === '近30天新锐') return bs.some(function (b) { return Boolean(FRESH_BUCKETS[b]); });
    return bs.indexOf(bucket) !== -1;
  }

  function buildTypoCover(g, isSmall) {
    var shortName = g.repo.split('/')[1] || g.repo;
    var rateVal = g.stars_today > 0 ? g.stars_today : (g.stars_avg || 0);
    var rateShort = g.stars_today > 0 ? '+' + rateVal.toLocaleString() : (rateVal > 0 ? '+' + rateVal.toLocaleString() + '/日' : '精选');
    var starsTxt = g.total_stars > 0 ? g.total_stars.toLocaleString() : '—';
    return '<div class="typo-cover' + (isSmall ? ' is-sm' : '') + '">' +
      '<div class="tc-top"><span>' + esc(g.lang || 'CODE') + '</span><span>' + esc(g.created ? '建库 ' + g.created : (g.license || 'OPEN SOURCE')) + '</span></div>' +
      '<div class="tc-name">' + esc(shortName) + '</div>' +
      '<div class="tc-stats">' +
        '<div><strong>' + esc(starsTxt) + '</strong><span>总星标</span></div>' +
        '<div><strong>' + esc(rateShort) + '</strong><span>' + (g.stars_today > 0 ? '今日新增' : '日均增速') + '</span></div>' +
        (g.hn_points > 0 ? '<div><strong>' + g.hn_points + '</strong><span>HN 热度</span></div>' : '') +
      '</div>' +
    '</div>';
  }

  function attachImgFallback(root, repoMap) {
    if (!root) return;
    root.querySelectorAll('img[data-fb-repo]').forEach(function (img) {
      img.addEventListener('error', function () {
        var r = repoMap[img.getAttribute('data-fb-repo')];
        var isSmall = img.getAttribute('data-fb-sm') === '1';
        if (r && img.parentElement) img.parentElement.innerHTML = buildTypoCover(r, isSmall);
      });
    });
  }

  var _splitCacheKey = null;
  var _splitCacheVal = null;

  function normalizeRepos() {
    return (D.github || []).map(function (g) {
      var item = Object.assign({
        buckets: ['今日热榜'], category: '', created: '', pushed: '', license: '', topics: [],
        stars_avg: g.stars_today || 0, title_zh: '', highlights: '',
        has_chinese: false, is_adult: false, image_url: '', homepage: '',
        is_new_entry: false, star_delta: 0, streak_days: 1, rank_delta: 0,
        hg_7d: 0, hg_spark: [], hg_score: '', hg_vol: 0, hg_votes: 0,
        hn_points: 0, hn_comments: 0, hn_url: ''
      }, g);
      item.is_adult = isAdultRepo(item);
      item._hay = [item.repo, item.title_zh || '', item.highlights || '', item.desc_zh || '', item.desc || '', item.lang || '', item.category || ''].concat(item.topics || [], item.buckets || []).join(' ').toLowerCase();
      return item;
    });
  }

  function splitRepos() {
    if (_splitCacheKey === D && _splitCacheVal) return _splitCacheVal;
    var all = normalizeRepos();
    _splitCacheKey = D;
    _splitCacheVal = {
      main: all.filter(function (g) { return !g.is_adult; }),
      adult: all.filter(function (g) { return g.is_adult; }),
      all: all
    };
    return _splitCacheVal;
  }

  function pickCoverAndGallery(repos) {
    var used = {};
    function take(list, scoreFn) {
      var cands = list.filter(function (x) { return !used[x.repo.toLowerCase()]; });
      cands.sort(function (a, b) { return scoreFn(b) - scoreFn(a); });
      if (!cands.length) return null;
      used[cands[0].repo.toLowerCase()] = true;
      return cands[0];
    }
    var cover = take(repos, function (r) {
      var hasImg = r.image_url ? 100000 : 0;
      var isToday = r.stars_today > 0 ? 450 : 0;
      var hgBonus = matchBucket(r, 'HelloGitHub') ? 220 : 0;
      return hasImg + isToday + hgBonus + (r.hg_7d || 0) * 0.25 + (r.hg_votes || 0) * 8 + (r.stars_today || r.stars_avg || 0) * 0.08;
    });
    var gallery = [];
    for (var i = 0; i < 3; i++) {
      var next = take(repos, function (r) {
        var hasImg = r.image_url ? 100000 : 0;
        var recent = (r.created || '') >= '2026-07' ? 180 : 0;
        var vol = r.buckets.indexOf('HelloGitHub月刊') !== -1 ? 140 : 0;
        return hasImg + recent + vol + (r.hg_7d || 0) * 0.3 + (r.hg_votes || 0) * 12 + (r.stars_avg || 0) * 1.2 + Math.min(200, (r.total_stars || 0) * 0.005);
      });
      if (next) gallery.push(next);
    }
    return { cover: cover, gallery: gallery };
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

  var DEFAULTS = { theme: 'light', fontScale: 15, density: '6' };
  function loadTweaks() {
    try {
      var saved = JSON.parse(localStorage.getItem('comments_daily_tweaks') || '{}');
      var legacy = localStorage.getItem('comments_daily_theme');
      var out = Object.assign({}, DEFAULTS, saved);
      if (!saved.theme && legacy) out.theme = legacy;
      if (out.theme === 'warm') out.theme = 'tint';
      return out;
    } catch (e) { return Object.assign({}, DEFAULTS); }
  }

  var tweaks = loadTweaks();
  var savedMap = loadSaved();
  var state = {
    query: '',
    biliTab: 'videos',
    voicesExpanded: tweaks.density === 'all',
    dmExpanded: false,
    dmSelected: '',
    ghExpanded: false,
    curBucket: '全部',
    curCat: '全部领域',
    curLang: '全部',
    onlyNew: false,
    onlyCn: false,
    onlyImg: false,
    onlyFav: false,
    ghSort: 'mix',
    hbCat: '全部',
    hbPlat: '全部',
    hbExpanded: false
  };

  function toggleFav(repo) {
    var k = String(repo || '').toLowerCase();
    if (!k) return;
    if (savedMap[k]) delete savedMap[k];
    else savedMap[k] = true;
    saveSaved(savedMap);
    renderDirectory();
  }

  function applyTweaks(save) {
    document.documentElement.setAttribute('data-theme', tweaks.theme);
    document.documentElement.style.setProperty('--body-size', tweaks.fontScale + 'px');
    var tcMeta = document.querySelector('meta[name="theme-color"]');
    if (tcMeta) tcMeta.setAttribute('content', tweaks.theme === 'dark' ? '#0D0F12' : (tweaks.theme === 'tint' ? '#F3F4F6' : '#FFFFFF'));
    if (save) {
      try {
        localStorage.setItem('comments_daily_tweaks', JSON.stringify(tweaks));
        localStorage.setItem('comments_daily_theme', tweaks.theme === 'dark' ? 'dark' : 'light');
      } catch (e) {}
    }
    var tBtn = document.getElementById('theme-toggle');
    if (tBtn) tBtn.textContent = tweaks.theme === 'dark' ? '纯白' : '暗房';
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

  function renderHeaderAndHero(repos, picks) {
    var issueEl = document.getElementById('run-issue');
    if (issueEl) issueEl.textContent = '数据日期 ' + D.date + (D.weekday ? ' ' + D.weekday : '');
    var fNote = document.getElementById('footer-note');
    if (fNote) fNote.textContent = '评论区日报 ' + D.date + ' / 数据经由公开接口采集，仅供学习研究';

    var heroEl = document.getElementById('hero-spread');
    if (!heroEl) return;

    var repoMap = {};
    repos.forEach(function (r) { repoMap[r.repo] = r; });

    if (picks.cover) {
      var g = picks.cover;
      var rateVal = g.stars_today > 0 ? g.stars_today : (g.stars_avg || 0);
      var rateLbl = g.stars_today > 0 ? '今日新增' : '日均增速';
      var headline = g.title_zh ? (g.title_zh + '：' + g.repo) : g.repo;
      var desc = g.desc_zh || g.desc || '暂无简介';
      var gImg = safeUrl(g.image_url);
      var gUrl = safeUrl(g.url);
      var gHp = safeUrl(g.homepage);
      var gHn = safeUrl(g.hn_url);
      var media = gImg
        ? '<img data-fb-repo="' + esc(g.repo) + '" src="' + esc(gImg) + '" alt="' + esc(g.repo) + ' 产品界面">'
        : buildTypoCover(g, false);
      heroEl.innerHTML =
        '<div class="wrap lead-grid">' +
          '<div>' +
            '<div class="lead-kicker">' + (matchBucket(g, 'HelloGitHub') ? '今日封面开源项目' : '今日增速领跑项目') + '</div>' +
            '<h1 class="lead-title">' + esc(headline) + '</h1>' +
            '<p class="lead-sub">' + esc(desc) + '</p>' +
            '<div class="lead-metrics num">' +
              '<div><span class="lm-val">' + (g.total_stars > 0 ? g.total_stars.toLocaleString() : '—') + '</span><span class="lm-lbl">总星标</span></div>' +
              '<div><span class="lm-val is-up">' + (rateVal > 0 ? '+' + rateVal.toLocaleString() : '—') + '</span><span class="lm-lbl">' + rateLbl + '</span></div>' +
              '<div><span class="lm-val">' + (g.forks > 0 ? g.forks.toLocaleString() : '—') + '</span><span class="lm-lbl">Fork</span></div>' +
            '</div>' +
            '<div class="lead-actions">' +
              (gUrl ? '<a class="btn-solid" href="' + esc(gUrl) + '" target="_blank" rel="noopener">打开仓库</a>' : '') +
              (gHp ? '<a class="btn-link" href="' + esc(gHp) + '" target="_blank" rel="noopener">访问官网</a>' : '') +
              (gHn ? '<a class="btn-link" href="' + esc(gHn) + '" target="_blank" rel="noopener">Hacker News 讨论</a>' : '') +
            '</div>' +
          '</div>' +
          '<div class="lead-frame">' + media + '</div>' +
        '</div>';
      attachImgFallback(heroEl, repoMap);
      return;
    }

    var allC = [].concat(D.bili || [], D.xhs || []);
    allC.sort(function (a, b) { return b.likes - a.likes; });
    if (allC.length) {
      var c0 = allC[0];
      var c0Url = safeUrl(c0.url);
      heroEl.innerHTML =
        '<div class="wrap lead-grid">' +
          '<div>' +
            '<div class="lead-kicker">本期精选热评</div>' +
            '<h1 class="lead-title">' + esc(cleanComment(c0.content) || c0.content) + '</h1>' +
            '<p class="lead-sub">作者 ' + esc(c0.user) + '，获 ' + c0.likes.toLocaleString() + ' 赞。</p>' +
            '<div class="lead-actions">' +
              (c0Url ? '<a class="btn-solid" href="' + esc(c0Url) + '" target="_blank" rel="noopener">查看原文</a>' : '') +
            '</div>' +
          '</div>' +
          '<div class="lead-frame"><div class="typo-cover"><div class="tc-top"><span>' + esc(D.date) + '</span><span>社区声音</span></div><div class="tc-name">' + c0.likes.toLocaleString() + ' 赞</div><div class="tc-stats"><div><strong>' + allC.length + '</strong><span>本期入选热评</span></div></div></div></div>' +
        '</div>';
    } else {
      heroEl.innerHTML = '<div class="wrap"><h1 class="lead-title">' + esc(D.date) + ' 暂无封面数据</h1></div>';
    }
  }

  function renderGalleryAndSummary(repos, picks, totalGhCount) {
    var sec = document.getElementById('sec-gallery');
    var grid = document.getElementById('gallery-grid');
    var band = document.getElementById('summary-band');
    var repoMap = {};
    repos.forEach(function (r) { repoMap[r.repo] = r; });

    if (!picks.gallery.length) {
      grid.innerHTML = '<p class="empty-block">本期未收录 GitHub 开源图览数据。</p>';
    } else {
      grid.innerHTML = picks.gallery.map(function (g) {
        var shortName = g.repo.split('/')[1] || g.repo;
        var rateVal = g.stars_today > 0 ? g.stars_today : (g.stars_avg || 0);
        var rateTxt = g.stars_today > 0 ? '+' + rateVal.toLocaleString() + ' 今日' : (rateVal > 0 ? '+' + rateVal.toLocaleString() + ' / 日' : '精选');
        var desc = g.desc_zh || g.desc || '暂无简介';
        var gImg = safeUrl(g.image_url);
        var gUrl = safeUrl(g.url);
        var media = gImg
          ? '<img data-fb-repo="' + esc(g.repo) + '" data-fb-sm="1" src="' + esc(gImg) + '" alt="' + esc(g.repo) + ' 界面截图">'
          : buildTypoCover(g, true);
        return '<article class="g-card">' +
          (gUrl ? '<a class="g-media" href="' + esc(gUrl) + '" target="_blank" rel="noopener">' + media + '</a>' : '<div class="g-media">' + media + '</div>') +
          '<div class="g-top">' +
            (gUrl ? '<a class="g-name" href="' + esc(gUrl) + '" target="_blank" rel="noopener">' + esc(shortName) + '</a>' : '<span class="g-name">' + esc(shortName) + '</span>') +
            '<span class="g-rate">' + esc(rateTxt) + '</span>' +
          '</div>' +
          (g.title_zh ? '<div class="g-hook">' + esc(g.title_zh) + '</div>' : '') +
          '<p class="g-desc">' + esc(desc) + '</p>' +
          '<div class="g-foot"><span>' + esc(g.lang || '—') + '</span><span class="g-foot-right">' + sparkSvg(g.hg_spark) + '<span>' + (g.total_stars > 0 ? g.total_stars.toLocaleString() + ' 星标' : '人工精选') + '</span></span></div>' +
        '</article>';
      }).join('');
      attachImgFallback(grid, repoMap);
    }

    var hgTotal = repos.filter(function (g) { return matchBucket(g, 'HelloGitHub'); }).length;
    var hasDm = (D.danmaku || []).length > 0;
    var xhsCnt = (D.xhs || []).length;
    var biliCnt = (D.bili || []).length;
    var cmtLbl = (xhsCnt && biliCnt) ? '精选热评（' + xhsCnt + '+' + biliCnt + '）' : (biliCnt ? 'B站高赞热评入选' : '小红书高赞入选');
    var hbCnt = (D.hotboard || []).length;
    var hbPlatCnt = (D.hb_platforms && D.hb_platforms.length) ? D.hb_platforms.length : 4;
    var ghSumCnt = (typeof totalGhCount === 'number' && totalGhCount >= 0) ? totalGhCount : repos.length;
    var sumItems = hbCnt > 0 ? [
      { v: String(hbCnt), l: '全网去重热点（' + hbPlatCnt + ' 平台）' },
      { v: ghSumCnt ? String(ghSumCnt) : '—', l: '今日收录开源项目' },
      { v: ghSumCnt ? String(hgTotal) : '—', l: 'HelloGitHub 交叉收录' },
      { v: hasDm ? Number(D.dm_total || 0).toLocaleString() : '—', l: 'B站去噪弹幕样本' }
    ] : [
      { v: ghSumCnt ? String(ghSumCnt) : '—', l: '今日收录开源项目' },
      { v: repos.length ? String(hgTotal) : '—', l: 'HelloGitHub 交叉收录' },
      { v: hasDm ? Number(D.dm_total || 0).toLocaleString() : '—', l: 'B站去噪弹幕样本' },
      { v: (xhsCnt + biliCnt) > 0 ? String(xhsCnt + biliCnt) : '—', l: cmtLbl }
    ];
    band.innerHTML = sumItems.map(function (it) {
      return '<div><span class="sum-val">' + esc(it.v) + '</span><span class="sum-lbl">' + esc(it.l) + '</span></div>';
    }).join('');
    renderBriefStrip(repos, picks);
    if (sec) sec.hidden = false;
  }

  function renderBriefStrip(mainRepos, picks) {
    var box = document.getElementById('brief-strip');
    if (!box) return;
    var cards = [];
    var usedRepos = {};
    if (picks.cover) usedRepos[picks.cover.repo.toLowerCase()] = true;
    (picks.gallery || []).forEach(function (g) { usedRepos[g.repo.toLowerCase()] = true; });

    // 01 跨平台焦点 + 平台温差
    var hb = D.hotboard || [];
    if (hb.length) {
      var crossList = hb.filter(function (x) { return x.cross_platform; });
      var h0 = crossList[0] || hb[0];
      var plats = (h0.sources || []).map(function (s) { return s.platform; }).join(' + ');
      var divNote = crossList.length <= 3
        ? ' · 仅 ' + crossList.length + ' 组共热，平台分化明显'
        : ' · 今日 ' + crossList.length + ' 组跨平台共热';
      cards.push({
        k: '01 跨平台焦点',
        title: h0.title,
        url: safeUrl(h0.primary_url || ''),
        note: plats + (h0.streak_days > 1 ? ' · 连热 ' + h0.streak_days + ' 天' : '') + divNote
      });
    }

    // 02 开源风向（非 18+、非可疑仓、优先 HN 或高增速）
    var trendCand = mainRepos.filter(function (r) {
      return !usedRepos[r.repo.toLowerCase()] && !getSuspectFlag(r);
    }).sort(function (a, b) {
      return (b.hn_points || 0) * 1.5 + (b.stars_today || b.stars_avg || 0) * 0.25 - ((a.hn_points || 0) * 1.5 + (a.stars_today || a.stars_avg || 0) * 0.25);
    })[0];
    if (trendCand) {
      usedRepos[trendCand.repo.toLowerCase()] = true;
      var tNote = trendCand.desc_zh || trendCand.title_zh || trendCand.desc || '';
      cards.push({
        k: '02 开源风向',
        title: trendCand.repo,
        url: safeUrl(trendCand.url),
        note: cut(tNote, 36) + (trendCand.streak_days > 1 ? ' · 连榜 ' + trendCand.streak_days + ' 天' : '')
      });
    }

    // 03 值得动手（精选 HelloGitHub 实用工具）
    var toolCand = mainRepos.filter(function (r) {
      return !usedRepos[r.repo.toLowerCase()] && !getSuspectFlag(r) && matchBucket(r, 'HelloGitHub') && (r.title_zh || r.desc_zh || r.desc);
    }).sort(function (a, b) {
      return (b.hg_votes || 0) * 10 + (b.hg_7d || 0) * 0.3 - ((a.hg_votes || 0) * 10 + (a.hg_7d || 0) * 0.3);
    })[0];
    if (toolCand) {
      cards.push({
        k: '03 值得动手',
        title: toolCand.title_zh || toolCand.repo,
        url: safeUrl(toolCand.url),
        note: toolCand.repo + (toolCand.total_stars > 0 ? ' · ' + toolCand.total_stars.toLocaleString() + ' 星标' : '')
      });
    }

    // 04 社区情绪切片（优先多视频共现弹幕，避免把单视频刷屏当成全站共识）
    var dm = D.danmaku || [];
    if (dm.length) {
      var multi = dm.filter(function (d) { return (d.video_count || 0) >= 2 && (d.top_share || 100) < 75; });
      var d0 = multi[0] || dm[0];
      var dNote = multi.length
        ? '跨 ' + d0.video_count + ' 个热门视频共现 · 共 ' + Number(d0.count || 0).toLocaleString() + ' 次'
        : (d0.top_share ? '单视频占比 ' + d0.top_share + '% · 共 ' + Number(d0.count || 0).toLocaleString() + ' 次' : '共出现 ' + Number(d0.count || 0).toLocaleString() + ' 次');
      cards.push({
        k: '04 弹幕情绪切片',
        title: '「' + d0.text + '」',
        url: safeUrl(d0.top_url || ''),
        note: dNote
      });
    }

    if (!cards.length) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    box.innerHTML = cards.map(function (c, idx) {
      var num = (idx + 1 < 10 ? '0' : '') + (idx + 1);
      var lbl = num + ' ' + c.k.replace(/^\d+\s*/, '');
      var tHtml = c.url
        ? '<a class="brief-title" href="' + esc(c.url) + '" target="_blank" rel="noopener">' + esc(cut(c.title, 34)) + '</a>'
        : '<span class="brief-title">' + esc(cut(c.title, 34)) + '</span>';
      return '<article class="brief-card"><span class="brief-kicker">' + esc(lbl) + '</span>' + tHtml + '<span class="brief-note">' + esc(c.note) + '</span></article>';
    }).join('');
  }

  function getSuspectFlag(g) {
    if (g.suspect_flag) return g.suspect_flag;
    var st = g.total_stars || 0, fk = g.forks || 0;
    if (st >= 500 && fk <= 10) return '低 Fork 慎辨';
    var noLang = !g.lang || g.lang === '—';
    var promo = /(?:\b(?:start free|try it|choose the best generator)\b|dchai\.in|aicompaniondesk\.com|bit\.ly\/|tinyurl\.com\/|t\.co\/)/i.test((g.desc || '') + ' ' + (g.homepage || ''));
    if (st >= 300 && fk * 100 < st && (noLang || promo)) return '疑似导流';
    return '';
  }

  function renderFooterHealth() {
    var el = document.getElementById('footer-health');
    if (!el) return;
    var hbP = (D.hb_platforms || []).length;
    var bv = (D.bili_hot_videos || []).length;
    var bc = (D.bili || []).length;
    var gh = (D.github || []).length;
    var items = [
      { txt: '全网热榜 ' + hbP + '/4', warn: D.date >= '2026-12-25' && hbP < 4 },
      { txt: 'B站视频 ' + bv, warn: bv === 0 },
      { txt: 'B站热评 ' + bc, warn: bc === 0 },
      { txt: 'GitHub ' + gh, warn: gh === 0 },
      { txt: '归档 ' + ARCHIVE_INDEX.length + ' 期', warn: false }
    ];
    el.innerHTML = '源健康：' + items.map(function (it) {
      return it.warn ? '<span class="health-warn">' + esc(it.txt) + '</span>' : esc(it.txt);
    }).join(' · ');
  }

  function renderHotboard() {
    var sec = document.getElementById('sec-hotboard');
    if (!sec) return;
    var q = state.query.trim().toLowerCase();
    var all = D.hotboard || [];
    var subEl = document.getElementById('hb-sub');
    var cntEl = document.getElementById('hb-count');
    var catPills = document.getElementById('hb-cat-pills');
    var platSel = document.getElementById('hb-plat-select');
    var resetBtn = document.getElementById('hb-reset-btn');
    var grid = document.getElementById('hb-grid');
    var moreBtn = document.getElementById('hb-more');
    var toolbar = document.getElementById('hb-toolbar');

    if (!all.length) {
      if (toolbar) toolbar.hidden = true;
      if (cntEl) cntEl.textContent = '本期未收录';
      if (subEl) subEl.textContent = D.date + ' 尚未启用全网热点汇总采集（切换至最新期号查看）。';
      grid.innerHTML = '<p class="empty-block" style="grid-column:1/-1">本期归档无跨平台热点汇总记录。</p>';
      moreBtn.hidden = true;
      return;
    }

    if (toolbar) toolbar.hidden = false;
    var plats = (D.hb_platforms && D.hb_platforms.length) ? D.hb_platforms.join('、') : 'B站、抖音、微博、知乎';
    var mergedN = D.hb_merged || 0;
    var crossN = all.filter(function (it) { return it.cross_platform; }).length;
    var rawN = D.hb_raw || all.length;
    if (subEl) subEl.textContent = '汇总 ' + plats + '（原始 ' + rawN + ' 条，去重 ' + mergedN + ' 组' + (crossN ? '，含跨平台共热 ' + crossN + ' 组' : '') + '，保留全部直达链接）';

    var catFreq = {};
    all.forEach(function (it) { catFreq[it.category] = (catFreq[it.category] || 0) + 1; });
    var catOrder = ['全部'].concat(Object.keys(catFreq).sort(function (a, b) {
      if (a === '综合热点') return 1;
      if (b === '综合热点') return -1;
      return catFreq[b] - catFreq[a];
    }));
    if (catOrder.indexOf(state.hbCat) === -1) state.hbCat = '全部';
    catPills.innerHTML = catOrder.map(function (c) {
      var n = c === '全部' ? all.length : catFreq[c];
      return '<button type="button" class="pill-btn" aria-pressed="' + (c === state.hbCat) + '" data-hb-cat="' + esc(c) + '">' + esc(c) + ' (' + n + ')</button>';
    }).join('');
    catPills.querySelectorAll('[data-hb-cat]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.hbCat = btn.getAttribute('data-hb-cat');
        state.hbExpanded = false;
        renderHotboard();
      });
    });

    if (platSel) platSel.value = state.hbPlat;

    var list = all.filter(function (it) {
      if (state.hbCat !== '全部' && it.category !== state.hbCat) return false;
      if (state.hbPlat === '跨平台' && !it.cross_platform) return false;
      if (state.hbPlat !== '全部' && state.hbPlat !== '跨平台') {
        if (!(it.sources || []).some(function (s) { return s.platform === state.hbPlat; })) return false;
      }
      if (!q) return true;
      var hay = [it.title, it.summary || '', it.category || ''].concat((it.sources || []).map(function (s) { return s.platform; })).join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    });

    var hasActive = Boolean(q) || state.hbCat !== '全部' || state.hbPlat !== '全部';
    if (resetBtn) resetBtn.hidden = !hasActive;
    if (cntEl) cntEl.textContent = hasActive ? (list.length + ' / ' + all.length + ' 条') : (all.length + ' 条');

    if (!list.length) {
      grid.innerHTML = '<p class="empty-block" style="grid-column:1/-1">当前筛选条件下无匹配热点。</p>';
      moreBtn.hidden = true;
      return;
    }

    var shown = (state.hbExpanded || hasActive) ? list : list.slice(0, 16);
    grid.innerHTML = shown.map(function (it) {
      var srcsHtml = (it.sources || []).map(function (s) {
        var cls = it.cross_platform ? 'hb-src-link is-cross' : 'hb-src-link';
        var u = safeUrl(s.url);
        return u ? '<a class="' + cls + '" href="' + esc(u) + '" target="_blank" rel="noopener" title="' + esc(s.hot_text || '') + '">' + esc(s.platform) + ' #' + s.rank + '</a>' : '<span class="' + cls + '">' + esc(s.platform) + ' #' + s.rank + '</span>';
      }).join('');
      var pUrl = safeUrl(it.primary_url || ((it.sources || [])[0] || {}).url || '');
      var sigHtml = '';
      if (it.signal_tag === '公共议题') sigHtml = '<span class="rr-tag is-pub">公共议题</span>';
      else if (it.signal_tag === '平台活动' || it.signal_tag === '娱乐营销') sigHtml = '<span class="rr-tag is-promo">' + esc(it.signal_tag) + '</span>';
      var streakHtml = it.streak_days > 1 ? '<span class="rr-tag is-streak">连热 ' + it.streak_days + ' 天</span>' : '';
      return '<article class="hb-row">' +
        '<div class="hb-top">' +
          (pUrl ? '<a class="hb-title" href="' + esc(pUrl) + '" target="_blank" rel="noopener">' + esc(it.title) + '</a>' : '<span class="hb-title">' + esc(it.title) + '</span>') +
          '<span class="hb-score' + (it.cross_platform ? ' is-cross' : '') + '">' + (it.cross_platform ? '共热 ' : '') + Number(it.score || 0).toFixed(0) + '</span>' +
        '</div>' +
        (it.summary ? '<p class="hb-sum">' + esc(it.summary) + '</p>' : '') +
        '<div class="hb-foot">' +
          '<span class="rr-tag is-cat">' + esc(it.category) + '</span>' +
          sigHtml + streakHtml +
          srcsHtml +
        '</div>' +
      '</article>';
    }).join('');

    if (!hasActive && list.length > 16) {
      moreBtn.hidden = false;
      moreBtn.textContent = state.hbExpanded ? '收起至前 16 条热点' : '展开全部 ' + list.length + ' 条热点';
    } else {
      moreBtn.hidden = true;
    }
  }

  function renderVoices() {
    var q = state.query.trim().toLowerCase();
    var defaultLimit = tweaks.density === 'all' ? 999 : (Number(tweaks.density) || 6);

    var hotVideos = D.bili_hot_videos || [];
    var hotComments = D.bili || [];
    var hotSearches = D.bili_hot_searches || [];

    var tVid = document.getElementById('tab-bili-videos');
    var tCmt = document.getElementById('tab-bili-comments');
    var tSrc = document.getElementById('tab-bili-search');
    if (tVid) tVid.hidden = !hotVideos.length;
    if (tSrc) tSrc.hidden = !hotSearches.length;
    if (state.biliTab === 'videos' && !hotVideos.length) state.biliTab = 'comments';
    if (state.biliTab === 'search' && !hotSearches.length) state.biliTab = hotVideos.length ? 'videos' : 'comments';
    if (tVid) tVid.setAttribute('aria-selected', String(state.biliTab === 'videos'));
    if (tCmt) tCmt.setAttribute('aria-selected', String(state.biliTab === 'comments'));
    if (tSrc) tSrc.setAttribute('aria-selected', String(state.biliTab === 'search'));

    var metaParts = [];
    if (hotVideos.length) metaParts.push('热门视频 ' + hotVideos.length + ' 个');
    if (hotComments.length) metaParts.push('高赞评论 ' + hotComments.length + ' 条');
    if (hotSearches.length) metaParts.push('实时热搜 ' + hotSearches.length + ' 条');
    document.getElementById('voices-meta').textContent = metaParts.length ? metaParts.join(' · ') + '，均附直达链接' : '本期未收录';

    var listEl = document.getElementById('voices-list');
    var moreBtn = document.getElementById('voices-more');
    var list, noun;

    if (state.biliTab === 'videos') {
      noun = '个热门视频';
      list = hotVideos.filter(function (v) {
        if (!q) return true;
        var dmTxt = (v.top_dm || []).map(function (d) { return d.text; }).join(' ');
        return (v.title + ' ' + v.up + ' ' + dmTxt).toLowerCase().indexOf(q) !== -1;
      });
      if (!list.length) {
        listEl.innerHTML = '<p class="empty-block">' + esc(q ? '当前关键词下无匹配热门视频。' : D.date + ' 本期未收录 B站热门视频数据。') + '</p>';
        moreBtn.hidden = true;
      } else {
        var shownV = state.voicesExpanded ? list : list.slice(0, defaultLimit);
        listEl.innerHTML = shownV.map(function (v) {
          var u = safeUrl(v.url);
          var titleHtml = u
            ? '<a class="bv-link" href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(v.title) + '</a>'
            : '<span class="bv-link">' + esc(v.title) + '</span>';
          var dmChips = (v.top_dm || []).slice(0, 3).map(function (d) {
            return '<span class="rr-tag">' + esc(d.text) + ' · ' + d.count + '</span>';
          }).join('');
          return '<article class="voice-item">' +
            titleHtml +
            (dmChips ? '<div class="bv-dms">' + dmChips + '</div>' : '') +
            '<div class="voice-meta">' +
              '<span class="voice-src">#' + v.rank + ' · UP ' + esc(v.up) + (v.source ? ' · ' + esc(v.source) : '') + ' · 弹幕 ' + Number(v.danmaku || 0).toLocaleString() + '</span>' +
              '<span class="voice-likes">' + fmtWan(v.view || 0) + ' 播放</span>' +
            '</div>' +
          '</article>';
        }).join('');
      }
    } else if (state.biliTab === 'search') {
      noun = '条实时热搜';
      list = hotSearches.filter(function (s) { return !q || s.title.toLowerCase().indexOf(q) !== -1; });
      if (!list.length) {
        listEl.innerHTML = '<p class="empty-block">' + esc(q ? '当前关键词下无匹配热搜。' : D.date + ' 本期未收录 B站实时热搜。') + '</p>';
        moreBtn.hidden = true;
      } else {
        var shownS = state.voicesExpanded ? list : list.slice(0, Math.max(defaultLimit, 10));
        listEl.innerHTML = shownS.map(function (s) {
          var u = safeUrl(s.url);
          var linkHtml = u
            ? '<a class="bv-link" href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(s.title) + '</a>'
            : '<span class="bv-link">' + esc(s.title) + '</span>';
          return '<article class="voice-item">' +
            '<div class="voice-meta" style="margin-top:0;align-items:center">' +
              '<span style="display:flex;align-items:baseline;gap:10px;min-width:0"><span class="dir-count">#' + s.rank + '</span>' + linkHtml + '</span>' +
              (u ? '<a class="voice-src" href="' + esc(u) + '" target="_blank" rel="noopener">搜索直达 ↗</a>' : '') +
            '</div>' +
          '</article>';
        }).join('');
      }
    } else {
      noun = '条热评';
      list = hotComments.filter(function (e) {
        if (!q) return true;
        var title = e.video || '';
        return (e.content || '').toLowerCase().indexOf(q) !== -1 || title.toLowerCase().indexOf(q) !== -1 || (e.user || '').toLowerCase().indexOf(q) !== -1;
      });
      if (!list.length) {
        listEl.innerHTML = '<p class="empty-block">' + esc(q ? '当前关键词下无匹配评论。' : D.date + ' 本期未收录 B站高赞评论数据。') + '</p>';
        moreBtn.hidden = true;
      } else {
        var shownC = state.voicesExpanded ? list : list.slice(0, defaultLimit);
        listEl.innerHTML = shownC.map(function (e) {
          var txt = cleanComment(e.content) || e.content;
          var title = e.video || '';
          var dt = fmtDateShort(e.time, D.date);
          var u = safeUrl(e.url);
          var srcHtml = u
            ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">《' + esc(cut(title, 24)) + '》</a>'
            : '《' + esc(cut(title, 24)) + '》';
          return '<article class="voice-item">' +
            '<p class="voice-q">' + esc(txt) + '</p>' +
            '<div class="voice-meta">' +
              '<span class="voice-src">' + esc(e.user) + (dt ? ' ' + esc(dt) : '') + ' / ' + srcHtml + '</span>' +
              '<span class="voice-likes">' + e.likes.toLocaleString() + ' 赞</span>' +
            '</div>' +
          '</article>';
        }).join('');
      }
    }

    var thresh = state.biliTab === 'search' ? Math.max(defaultLimit, 10) : defaultLimit;
    if (list.length > thresh) {
      moreBtn.hidden = false;
      moreBtn.textContent = state.voicesExpanded ? '收起列表' : '查看全部 ' + list.length + ' ' + noun;
    } else {
      moreBtn.hidden = true;
    }
  }

  function renderDanmakuBars() {
    var q = state.query.trim().toLowerCase();
    var allDm = (D.danmaku || []).filter(function (d) { return !q || d.text.toLowerCase().indexOf(q) !== -1; });
    var meta = document.getElementById('dm-meta');
    if (meta) meta.textContent = allDm.length ? Number(D.dm_total || 0).toLocaleString() + ' 条总量' : '本期未收录';

    var box = document.getElementById('dm-bars');
    var insp = document.getElementById('dm-inspect');
    var moreBtn = document.getElementById('dm-more');

    if (!allDm.length) {
      box.innerHTML = '<p class="empty-block" style="padding:10px 0">' + esc(q ? '无匹配弹幕词条。' : D.date + ' 本期未收录弹幕数据。') + '</p>';
      insp.textContent = '暂无弹幕样本';
      moreBtn.hidden = true;
      return;
    }

    var maxCnt = Math.max(1, allDm[0].count || 1);
    var shown = state.dmExpanded ? allDm.slice(0, 24) : allDm.slice(0, 10);
    box.innerHTML = shown.map(function (d, idx) {
      var pct = Math.max(3, Math.round((d.count / maxCnt) * 100));
      var active = state.dmSelected === d.text;
      return '<button type="button" class="bar-row' + (active ? ' is-active' : '') + '" data-dm="' + esc(d.text) + '" data-cnt="' + d.count + '" data-rank="' + d.rank + '" data-dm-vid="' + esc(d.top_video || '') + '" data-dm-url="' + esc(safeUrl(d.top_url || '')) + '" data-dm-vc="' + (d.video_count || 0) + '" data-dm-share="' + (d.top_share || 0) + '">' +
        '<span class="bar-word">' + esc(d.text) + '</span>' +
        '<span class="bar-track"><span class="bar-fill' + (idx === 0 ? ' is-top' : '') + '" style="width:' + pct + '%"></span></span>' +
        '<span class="bar-cnt">' + d.count.toLocaleString() + '</span>' +
      '</button>';
    }).join('');
    box.querySelectorAll('.bar-row').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.dmSelected = btn.getAttribute('data-dm');
        var vUrl = safeUrl(btn.getAttribute('data-dm-url') || '');
        var vTitle = btn.getAttribute('data-dm-vid') || '';
        var vc = Number(btn.getAttribute('data-dm-vc') || 0);
        var share = Number(btn.getAttribute('data-dm-share') || 0);
        var cnt = Number(btn.getAttribute('data-cnt') || 0);
        var badge = '';
        if (share >= 75 && cnt >= 50) badge = '<span class="dm-echo">单视频占比 ' + share + '%</span>';
        else if (vc >= 2) badge = '<span class="dm-cross">跨 ' + vc + ' 视频共梗</span>';
        else if (share > 0) badge = '<span class="dm-echo">单视频占比 ' + share + '%</span>';
        insp.innerHTML = '第 <strong>' + btn.getAttribute('data-rank') + '</strong> 名「<strong>' + esc(state.dmSelected) + '</strong>」，出现 <strong>' + cnt.toLocaleString() + '</strong> 次' + badge +
          (vUrl && vTitle ? '<br><a class="dm-src-link" href="' + esc(vUrl) + '" target="_blank" rel="noopener">代表出处：《' + esc(cut(vTitle, 22)) + '》 ↗</a>' : '');
        renderDanmakuBars();
      });
    });

    if (allDm.length > 10) {
      moreBtn.hidden = false;
      moreBtn.textContent = state.dmExpanded ? '收起至前 10 项' : '展开前 ' + Math.min(24, allDm.length) + ' 项';
    } else {
      moreBtn.hidden = true;
    }
  }

  function buildRepoRowHtml(g, hideMedia) {
    var desc = g.desc_zh || g.desc || '暂无简介';
    var rateVal = g.stars_today > 0 ? g.stars_today : g.stars_avg;
    var rateTxt = g.stars_today > 0 ? '+' + rateVal.toLocaleString() + ' 今日' : (rateVal > 0 ? '+' + rateVal.toLocaleString() + ' / 日' : '精选');
    var isSaved = Boolean(savedMap[g.repo.toLowerCase()]);
    var showImg = !hideMedia && !g.is_adult && Boolean(g.image_url);
    var canExpand = desc.length > 86 || Boolean(g.highlights) || showImg;
    var tagHtml = '';
    var sus = getSuspectFlag(g);
    if (g.is_adult) tagHtml += '<span class="rr-tag is-adult">18+ / 无审查</span>';
    if (sus) tagHtml += '<span class="rr-tag is-warn">' + esc(sus) + '</span>';
    if (g.is_new_entry) tagHtml += '<span class="rr-tag is-new">新入榜</span>';
    else if (g.streak_days > 1) tagHtml += '<span class="rr-tag is-streak">连榜 ' + g.streak_days + ' 天</span>';
    if (!g.is_adult && matchBucket(g, 'HelloGitHub')) tagHtml += '<span class="rr-tag is-hg">HelloGitHub</span>';
    else if (!g.is_adult && g.hn_points > 0) tagHtml += '<span class="rr-tag">HN ' + g.hn_points + '</span>';

    var repoUrl = safeUrl(g.url);
    var homeUrl = safeUrl(g.homepage);
    var hnUrl = safeUrl(g.hn_url);
    return '<article class="repo-row">' +
      '<div class="rr-top">' +
        (repoUrl ? '<a class="rr-name" href="' + esc(repoUrl) + '" target="_blank" rel="noopener">' + esc(g.repo) + '</a>' : '<span class="rr-name">' + esc(g.repo) + '</span>') +
        '<span class="rr-right">' + sparkSvg(g.hg_spark) + '<span class="rr-rate">' + esc(rateTxt) + '</span>' +
          '<button type="button" class="fav-btn" aria-pressed="' + isSaved + '" data-fav="' + esc(g.repo) + '" title="收藏">' + (isSaved ? '★' : '☆') + '</button></span>' +
      '</div>' +
      (g.title_zh ? '<div class="rr-hook">' + esc(g.title_zh) + '</div>' : '') +
      '<p class="rr-desc">' + esc(desc) + '</p>' +
      (canExpand ? '<div class="rr-expand">' +
        (g.highlights ? '<div class="rr-hl">' + esc(g.highlights) + '</div>' : '') +
        (showImg ? '<img loading="lazy" src="' + esc(safeUrl(g.image_url)) + '" alt="' + esc(g.repo) + '" onerror="this.remove()">' : '') +
      '</div>' : '') +
      '<div class="rr-foot">' +
        tagHtml +
        '<span>' + esc(g.lang || '—') + '</span>' +
        '<span>' + (g.total_stars > 0 ? g.total_stars.toLocaleString() + ' 星标' : '人工精选') + '</span>' +
        (g.star_delta > 0 ? '<span>较前日 +' + g.star_delta.toLocaleString() + '</span>' : '') +
        ((g.is_adult || sus) && g.total_stars > 0 ? '<span>' + (g.forks || 0).toLocaleString() + ' Fork</span>' : '') +
        (g.created ? '<span>' + esc(g.created) + '</span>' : '') +
        (!g.is_adult && homeUrl ? '<a href="' + esc(homeUrl) + '" target="_blank" rel="noopener">官网</a>' : '') +
        (!g.is_adult && hnUrl ? '<a href="' + esc(hnUrl) + '" target="_blank" rel="noopener">HN 讨论</a>' : '') +
        (canExpand ? '<button type="button" class="rr-expand-btn">详情</button>' : '') +
      '</div>' +
    '</article>';
  }

  function bindRepoRowEvents(root) {
    if (!root) return;
    root.querySelectorAll('.rr-expand-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var row = btn.closest('.repo-row');
        if (!row) return;
        var open = row.classList.toggle('is-open');
        btn.textContent = open ? '收起' : '详情';
      });
    });
    root.querySelectorAll('[data-fav]').forEach(function (btn) {
      btn.addEventListener('click', function () { toggleFav(btn.dataset.fav); });
    });
  }

  function renderDirectory() {
    var q = state.query.trim().toLowerCase();
    var split = splitRepos();
    var activePool = split.all;
    var isAdultView = state.curBucket === ADULT_BUCKET;

    // 通道胶囊（全部包含所有项目，含独立 18+ / 无审查 筛选标签）
    var bucketGroups = ['全部', '今日热榜', '本周热榜', 'HelloGitHub', 'Hacker News', '近30天新锐', ADULT_BUCKET];
    var bucketCounts = {};
    bucketGroups.forEach(function (b) {
      bucketCounts[b] = activePool.filter(function (g) { return matchBucket(g, b); }).length;
    });
    if (bucketGroups.indexOf(state.curBucket) === -1) state.curBucket = '全部';
    var bPills = document.getElementById('bucket-pills');
    bPills.innerHTML = bucketGroups.filter(function (b) { return b === '全部' || b === ADULT_BUCKET || bucketCounts[b]; }).map(function (b) {
      var cls = b === ADULT_BUCKET ? 'pill-btn is-adult' : 'pill-btn';
      return '<button type="button" class="' + cls + '" aria-pressed="' + (b === state.curBucket) + '" data-bucket="' + esc(b) + '">' + esc(b) + ' (' + (bucketCounts[b] || 0) + ')</button>';
    }).join('');
    bPills.querySelectorAll('[data-bucket]').forEach(function (btn) {
      btn.addEventListener('click', function () { state.curBucket = btn.dataset.bucket; state.ghExpanded = false; renderDirectory(); });
    });

    // 领域与语言下拉（保持克制单行）
    var catSet = {};
    var langFreq = {};
    activePool.forEach(function (g) {
      if (g.category) catSet[g.category] = (catSet[g.category] || 0) + 1;
      if (g.lang && g.lang !== '—') langFreq[g.lang] = (langFreq[g.lang] || 0) + 1;
    });
    var catSel = document.getElementById('cat-select');
    var catOpts = ['全部领域'].concat(Object.keys(catSet).sort(function (a, b) { return catSet[b] - catSet[a]; }));
    if (catOpts.indexOf(state.curCat) === -1) state.curCat = '全部领域';
    catSel.innerHTML = catOpts.map(function (c) {
      return '<option value="' + esc(c) + '">' + esc(c === '全部领域' ? c : c + ' (' + catSet[c] + ')') + '</option>';
    }).join('');
    catSel.value = state.curCat;

    var langSel = document.getElementById('lang-select');
    var topLangs = Object.keys(langFreq).sort(function (a, b) { return langFreq[b] - langFreq[a]; }).slice(0, 14);
    var langOpts = ['全部'].concat(topLangs);
    if (langOpts.indexOf(state.curLang) === -1) state.curLang = '全部';
    langSel.innerHTML = langOpts.map(function (l) {
      return '<option value="' + esc(l) + '">' + esc(l === '全部' ? '全部语言' : l + ' (' + langFreq[l] + ')') + '</option>';
    }).join('');
    langSel.value = state.curLang;

    var favBtn = document.getElementById('gh-only-fav');
    var savedCnt = split.all.filter(function (g) { return savedMap[g.repo.toLowerCase()]; }).length;
    favBtn.textContent = '收藏 (' + savedCnt + ')';
    favBtn.setAttribute('aria-pressed', String(state.onlyFav));

    var list = activePool.filter(function (g) {
      if (!matchBucket(g, state.curBucket)) return false;
      if (state.curCat !== '全部领域' && g.category !== state.curCat) return false;
      if (state.curLang !== '全部' && g.lang !== state.curLang) return false;
      if (state.onlyNew && !g.is_new_entry) return false;
      if (state.onlyCn && !g.has_chinese) return false;
      if (state.onlyImg && !g.image_url) return false;
      if (state.onlyFav && !savedMap[g.repo.toLowerCase()]) return false;
      if (!q) return true;
      return g._hay.indexOf(q) !== -1;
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

    var hasActive = Boolean(q) || state.curBucket !== '全部' || state.curCat !== '全部领域' || state.curLang !== '全部' || state.onlyNew || state.onlyCn || state.onlyImg || state.onlyFav;
    document.getElementById('gh-reset-btn').hidden = !hasActive;
    document.getElementById('dir-count').textContent = activePool.length ? (hasActive ? list.length + ' / ' + activePool.length + ' 项' : activePool.length + ' 项') : '0 项';

    var grid = document.getElementById('gh-grid');
    var moreBtn = document.getElementById('gh-more');
    if (!activePool.length) {
      grid.innerHTML = '<p class="empty-block" style="grid-column:1/-1">' + esc(isAdultView ? D.date + ' 本期未发现 18+ / 无审查项目。' : D.date + ' 本期未收录 GitHub 开源项目数据。') + '</p>';
      moreBtn.hidden = true;
    } else if (!list.length) {
      grid.innerHTML = '<p class="empty-block" style="grid-column:1/-1">当前筛选条件下无匹配仓库。 <button type="button" class="reset-link" id="inline-reset">重置全部筛选</button></p>';
      var ir = document.getElementById('inline-reset');
      if (ir) ir.addEventListener('click', resetFilters);
      moreBtn.hidden = true;
    } else {
      var showAll = state.ghExpanded || hasActive;
      var shown = showAll ? list : list.slice(0, 12);
      grid.innerHTML = shown.map(function (g) { return buildRepoRowHtml(g, isAdultView); }).join('');
      bindRepoRowEvents(grid);

      if (!hasActive && list.length > 12) {
        moreBtn.hidden = false;
        moreBtn.textContent = state.ghExpanded ? '收起至前 12 项' : '展开全部 ' + list.length + ' 个开源项目';
      } else {
        moreBtn.hidden = true;
      }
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
    state.hbCat = '全部';
    state.hbPlat = '全部';
    state.hbExpanded = false;
    renderHotboard();
    renderVoices();
    renderDanmakuBars();
    renderDirectory();
  }

  function renderAll() {
    var archBadge = document.getElementById('archive-badge');
    if (archBadge) archBadge.hidden = (D.date === INITIAL_DATE);
    var split = splitRepos();
    var picks = pickCoverAndGallery(split.main);
    renderHeaderAndHero(split.main, picks);
    renderGalleryAndSummary(split.main, picks, split.all.length);
    renderHotboard();
    renderVoices();
    renderDanmakuBars();
    renderDirectory();
    renderFooterHealth();
    updateTocMeta();
    applyTweaks(false);
  }

  // 左侧建筑边栏目录（方案 C）
  var tocNav = document.getElementById('toc-rail');
  var tocLinks = tocNav ? Array.prototype.slice.call(tocNav.querySelectorAll('a[data-toc-id]')) : [];
  var tocIds = tocLinks.map(function (a) { return a.getAttribute('data-toc-id'); });
  var tocIndicator = document.getElementById('toc-indicator');
  var tocDrawerBtn = document.getElementById('toc-drawer-btn');
  var tocCloseBtn = document.getElementById('toc-close-btn');
  var tocBackdrop = document.getElementById('toc-backdrop');

  function setTocOpen(open) {
    document.body.classList.toggle('toc-open', open);
    if (tocDrawerBtn) tocDrawerBtn.setAttribute('aria-expanded', String(open));
  }

  function updateTocMeta() {
    if (!tocNav) return;
    var dateEl = document.getElementById('toc-date');
    if (dateEl && D.date) dateEl.textContent = String(D.date).replace(/-/g, '.');
    var counts = {
      'sec-hotboard': (D.hotboard || []).length,
      'sec-voices': (D.bili_hot_videos || []).length,
      'sec-directory': (D.github || []).length
    };
    tocLinks.forEach(function (a) {
      var sup = a.querySelector('.toc-sup');
      var n = counts[a.getAttribute('data-toc-id')];
      if (sup) sup.textContent = n > 0 ? String(n) : '';
    });
    updateTocActive();
  }

  function updateTocActive() {
    if (!tocNav || !tocLinks.length) return;
    var cur = tocIds[0];
    var probe = window.scrollY + Math.min(220, window.innerHeight * 0.28);
    for (var i = 0; i < tocIds.length; i++) {
      var el = document.getElementById(tocIds[i]);
      if (el && el.getBoundingClientRect().top + window.scrollY <= probe) cur = tocIds[i];
    }
    if ((window.innerHeight + window.scrollY) >= document.documentElement.scrollHeight - 24) {
      cur = tocIds[tocIds.length - 1];
    }
    var activeEl = null;
    tocLinks.forEach(function (a) {
      var on = a.getAttribute('data-toc-id') === cur;
      a.classList.toggle('is-active', on);
      if (on) { a.setAttribute('aria-current', 'location'); activeEl = a; }
      else a.removeAttribute('aria-current');
    });
    if (tocIndicator && activeEl && window.innerWidth > 1140) {
      var rLink = activeEl.getBoundingClientRect();
      var rNav = tocNav.getBoundingClientRect();
      tocIndicator.style.transform = 'translateY(' + Math.round(rLink.top - rNav.top + 8) + 'px)';
      tocIndicator.style.height = Math.max(18, Math.round(rLink.height - 16)) + 'px';
    }
  }

  if (tocNav) {
    window.addEventListener('scroll', updateTocActive, { passive: true });
    window.addEventListener('resize', updateTocActive, { passive: true });
    tocLinks.forEach(function (a) {
      a.addEventListener('click', function () {
        setTocOpen(false);
        setTimeout(updateTocActive, 90);
      });
    });
    if (tocDrawerBtn) tocDrawerBtn.addEventListener('click', function () { setTocOpen(!document.body.classList.contains('toc-open')); });
    if (tocCloseBtn) tocCloseBtn.addEventListener('click', function () { setTocOpen(false); });
    if (tocBackdrop) tocBackdrop.addEventListener('click', function () { setTocOpen(false); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && document.body.classList.contains('toc-open')) setTocOpen(false);
    });
  }

  function initIssueSelector() {
    var sel = document.getElementById('issue-select');
    if (!sel || ARCHIVE_INDEX.length <= 1) return;
    sel.innerHTML = ARCHIVE_INDEX.map(function (item) {
      var label = item.date + (item.date === INITIAL_DATE ? '（本期）' : '');
      return '<option value="' + esc(item.date) + '">' + esc(label) + '</option>';
    }).join('');
    sel.value = INITIAL_DATE;
    sel.hidden = false;
    sel.addEventListener('change', function () { switchIssue(sel.value); });
  }

  function applyIssuePayload(dateStr, payload) {
    D = payload;
    window.__DAILY_DATA__ = payload;
    state.biliTab = (payload.bili_hot_videos || []).length ? 'videos' : 'comments';
    state.voicesExpanded = tweaks.density === 'all';
    state.dmExpanded = false;
    state.dmSelected = '';
    state.ghExpanded = false;
    state.hbCat = '全部';
    state.hbPlat = '全部';
    state.hbExpanded = false;
    var insp = document.getElementById('dm-inspect');
    if (insp) insp.textContent = '点击任意词条查看累计频次与出处视频';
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

  // 事件绑定
  document.getElementById('global-search').addEventListener('input', function (e) {
    state.query = e.target.value;
    renderHotboard();
    renderVoices();
    renderDanmakuBars();
    renderDirectory();
  });

  var hbPlatSel = document.getElementById('hb-plat-select');
  if (hbPlatSel) hbPlatSel.addEventListener('change', function () { state.hbPlat = this.value; state.hbExpanded = false; renderHotboard(); });
  var hbMoreBtn = document.getElementById('hb-more');
  if (hbMoreBtn) hbMoreBtn.addEventListener('click', function () { state.hbExpanded = !state.hbExpanded; renderHotboard(); });
  var hbResetBtn = document.getElementById('hb-reset-btn');
  if (hbResetBtn) hbResetBtn.addEventListener('click', function () { state.hbCat = '全部'; state.hbPlat = '全部'; state.hbExpanded = false; renderHotboard(); });

  document.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
    var isTyping = tag === 'input' || tag === 'textarea' || tag === 'select';
    if (e.key === '/' && !isTyping && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      document.getElementById('global-search').focus();
    } else if (e.key === 'Escape' && e.target && e.target.id === 'global-search') {
      if (e.target.value) {
        e.target.value = '';
        state.query = '';
        renderHotboard();
        renderVoices();
        renderDanmakuBars();
        renderDirectory();
      } else {
        e.target.blur();
      }
    }
  });

  var tVidBtn = document.getElementById('tab-bili-videos');
  if (tVidBtn) tVidBtn.addEventListener('click', function () { state.biliTab = 'videos'; state.voicesExpanded = tweaks.density === 'all'; renderVoices(); });
  var tCmtBtn = document.getElementById('tab-bili-comments');
  if (tCmtBtn) tCmtBtn.addEventListener('click', function () { state.biliTab = 'comments'; state.voicesExpanded = tweaks.density === 'all'; renderVoices(); });
  var tSrcBtn = document.getElementById('tab-bili-search');
  if (tSrcBtn) tSrcBtn.addEventListener('click', function () { state.biliTab = 'search'; state.voicesExpanded = tweaks.density === 'all'; renderVoices(); });
  document.getElementById('voices-more').addEventListener('click', function () { state.voicesExpanded = !state.voicesExpanded; renderVoices(); });
  document.getElementById('dm-more').addEventListener('click', function () { state.dmExpanded = !state.dmExpanded; renderDanmakuBars(); });
  document.getElementById('gh-more').addEventListener('click', function () { state.ghExpanded = !state.ghExpanded; renderDirectory(); });

  document.getElementById('cat-select').addEventListener('change', function () { state.curCat = this.value; state.ghExpanded = false; renderDirectory(); });
  document.getElementById('lang-select').addEventListener('change', function () { state.curLang = this.value; state.ghExpanded = false; renderDirectory(); });
  document.getElementById('sort-select').addEventListener('change', function () { state.ghSort = this.value; renderDirectory(); });

  document.getElementById('gh-only-new').addEventListener('click', function () { state.onlyNew = !state.onlyNew; this.setAttribute('aria-pressed', String(state.onlyNew)); state.ghExpanded = false; renderDirectory(); });
  document.getElementById('gh-only-cn').addEventListener('click', function () { state.onlyCn = !state.onlyCn; this.setAttribute('aria-pressed', String(state.onlyCn)); state.ghExpanded = false; renderDirectory(); });
  document.getElementById('gh-only-img').addEventListener('click', function () { state.onlyImg = !state.onlyImg; this.setAttribute('aria-pressed', String(state.onlyImg)); state.ghExpanded = false; renderDirectory(); });
  document.getElementById('gh-only-fav').addEventListener('click', function () { state.onlyFav = !state.onlyFav; state.ghExpanded = false; renderDirectory(); });
  document.getElementById('gh-reset-btn').addEventListener('click', resetFilters);

  document.getElementById('theme-toggle').addEventListener('click', function () {
    tweaks.theme = tweaks.theme === 'dark' ? 'light' : 'dark';
    applyTweaks(true);
  });

  var twWrap = document.querySelector('.tweaks-wrap');
  var twOpen = document.getElementById('tweaks-open');
  var twPanel = document.getElementById('tweaks-panel');
  var twClose = document.getElementById('tweaks-close');
  function setTwOpen(open) { twPanel.hidden = !open; twOpen.setAttribute('aria-expanded', String(open)); }
  twOpen.addEventListener('click', function (e) { e.stopPropagation(); setTwOpen(twPanel.hidden); });
  twClose.addEventListener('click', function () { setTwOpen(false); });
  document.addEventListener('click', function (e) { if (!twPanel.hidden && twWrap && !twWrap.contains(e.target)) setTwOpen(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !twPanel.hidden) setTwOpen(false); });

  document.querySelectorAll('[data-tw-theme]').forEach(function (btn) {
    btn.addEventListener('click', function () { tweaks.theme = btn.getAttribute('data-tw-theme'); applyTweaks(true); });
  });
  document.querySelectorAll('[data-tw-size]').forEach(function (btn) {
    btn.addEventListener('click', function () { tweaks.fontScale = Number(btn.getAttribute('data-tw-size')); applyTweaks(true); });
  });
  document.querySelectorAll('[data-tw-density]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      tweaks.density = btn.getAttribute('data-tw-density');
      state.voicesExpanded = tweaks.density === 'all';
      applyTweaks(true);
      renderVoices();
    });
  });
  document.getElementById('tweaks-reset').addEventListener('click', function () {
    tweaks = Object.assign({}, DEFAULTS);
    state.voicesExpanded = false;
    try { localStorage.removeItem('comments_daily_tweaks'); } catch (e) {}
    applyTweaks(false);
    renderVoices();
  });

  window.__DAILY_APP_BOOTED__ = true;
  initIssueSelector();
  renderAll();
})();
