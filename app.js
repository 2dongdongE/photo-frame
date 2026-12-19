/*
 * 전자 액자 — 정적 사진 슬라이드쇼
 * 외부 라이브러리·API 키·로그인 없이 동작합니다.
 *
 * 조작
 *  - 화면 가운데 탭        : 설정 패널 열기/닫기
 *  - 화면 왼쪽/오른쪽 탭   : 이전 / 다음 사진
 *  - 좌우로 밀기(스와이프) : 이전 / 다음 사진
 *  - 길게 누르기           : 일시정지 / 재생
 *  - 키보드 ← → , Space , F , Esc
 */
(function () {
  'use strict';

  /* ---------- 상수 ---------- */
  var IMAGE_EXT = /\.(jpe?g|png|gif|webp|avif|bmp|svg)$/i;
  var STORAGE_KEY = 'photo-frame:settings:v1';
  var FALLBACK_OWNER = '2dongdongE';
  var FALLBACK_REPO = 'photo-frame';
  var MANIFESTS = ['photos/photos.json', 'photos.json'];
  var INTERVALS = [3000, 5000, 8000, 15000, 30000];
  var LONG_PRESS_MS = 550;
  var SWIPE_MIN_PX = 40;
  var TAP_TOLERANCE = 12;
  var HINT_MS = 6000;
  var DEFAULTS = { interval: 8000, fit: 'fit' };

  /* ---------- 요소 ---------- */
  var stage = document.getElementById('stage');
  var layers = [document.getElementById('layer-a'), document.getElementById('layer-b')];
  var emptyEl = document.getElementById('empty');
  var emptyLink = document.getElementById('empty-link');
  var hintEl = document.getElementById('hint');
  var pausedBadge = document.getElementById('paused-badge');
  var panel = document.getElementById('panel');
  var metaEl = document.getElementById('meta');
  var btnClose = document.getElementById('close');
  var btnPrev = document.getElementById('prev');
  var btnNext = document.getElementById('next');
  var btnPlayPause = document.getElementById('playpause');
  var btnFullscreen = document.getElementById('fullscreen');
  var segInterval = document.getElementById('seg-interval');
  var segFit = document.getElementById('seg-fit');
  var addLink = document.getElementById('add-link');

  /* ---------- 상태 ---------- */
  var settings = readSettings();
  var photos = [];
  var current = -1;
  var history = [];
  var timer = null;
  var activeLayer = 0;
  var renderToken = 0;
  var userPaused = false;
  var panelOpen = false;
  var failStreak = 0;

  /* ---------- 설정 저장/불러오기 ---------- */
  function readSettings() {
    var out = { interval: DEFAULTS.interval, fit: DEFAULTS.fit };
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return out;
      var saved = JSON.parse(raw);
      if (saved && INTERVALS.indexOf(Number(saved.interval)) >= 0) out.interval = Number(saved.interval);
      if (saved && (saved.fit === 'fit' || saved.fit === 'fill')) out.fit = saved.fit;
    } catch (e) { /* 저장소를 못 쓰면 기본값으로 */ }
    return out;
  }

  function saveSettings() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ interval: settings.interval, fit: settings.fit }));
    } catch (e) {}
  }

  /* ---------- 저장소 주소 추정 ---------- */
  function repoBase() {
    var host = window.location.hostname || '';
    if (/\.github\.io$/i.test(host)) {
      var owner = host.split('.')[0];
      var seg = window.location.pathname.split('/').filter(Boolean)[0] || '';
      return { owner: owner, repo: seg || FALLBACK_REPO };
    }
    return { owner: FALLBACK_OWNER, repo: FALLBACK_REPO };
  }

  function repoUrl(suffix) {
    var r = repoBase();
    return 'https://github.com/' + r.owner + '/' + r.repo + (suffix || '');
  }

  function encodePath(p) {
    return p.split('/').map(function (s) { return encodeURIComponent(s); }).join('/');
  }

  /* ---------- 사진 목록 ---------- */
  function normalizeName(name) {
    if (!name || typeof name !== 'string') return null;
    var n = name.trim().replace(/^\.?\//, '');
    if (!n || !IMAGE_EXT.test(n)) return null;
    if (n.indexOf('photos/') !== 0) n = 'photos/' + n;
    return encodePath(n);
  }

  function fetchManifest(path) {
    return fetch(path + '?v=' + Date.now(), { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('manifest ' + res.status);
        return res.json();
      })
      .then(function (data) {
        var arr = Array.isArray(data) ? data : (data && Array.isArray(data.photos) ? data.photos : []);
        return arr.map(function (item) {
          var name = typeof item === 'string' ? item : (item && (item.file || item.path || item.name));
          return normalizeName(name);
        }).filter(Boolean);
      });
  }

  function fetchApiList() {
    var r = repoBase();
    return fetch('https://api.github.com/repos/' + r.owner + '/' + r.repo + '/contents/photos', {
      cache: 'no-store',
      headers: { 'Accept': 'application/vnd.github+json' }
    })
      .then(function (res) {
        if (!res.ok) throw new Error('api ' + res.status);
        return res.json();
      })
      .then(function (items) {
        if (!Array.isArray(items)) return [];
        return items
          .filter(function (it) { return it && it.type === 'file' && IMAGE_EXT.test(it.name); })
          .map(function (it) { return encodePath(it.path); })
          .sort(function (a, b) { return a.localeCompare(b, 'ko', { numeric: true }); });
      });
  }

  function loadPhotos() {
    var chain = Promise.reject(new Error('start'));
    MANIFESTS.forEach(function (path) {
      chain = chain.catch(function () { return fetchManifest(path); });
    });
    // 매니페스트가 없거나 비면 GitHub 공개 API 로, 그것도 안 되면 조용히 빈 목록
    return chain
      .catch(function () { return []; })
      .then(function (list) { return list && list.length ? list : fetchApiList(); })
      .catch(function () { return []; });
  }

  /* ---------- 렌더링 ---------- */
  function preloadImage(img, src) {
    return new Promise(function (resolve) {
      var settled = false;
      var timeout = window.setTimeout(function () { finish(false); }, 15000);
      function finish(ok) {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        img.onload = null;
        img.onerror = null;
        resolve(ok);
      }
      img.onload = function () { finish(true); };
      img.onerror = function () { finish(false); };
      img.src = src;
    });
  }

  function render(index) {
    var src = photos[index];
    if (!src) return Promise.resolve(false);
    var token = ++renderToken;
    var incoming = layers[1 - activeLayer];
    return preloadImage(incoming, src).then(function (ok) {
      if (token !== renderToken) return false;
      if (!ok) return false;
      incoming.classList.add('show');
      layers[activeLayer].classList.remove('show');
      activeLayer = 1 - activeLayer;
      return true;
    });
  }

  /* ---------- 다음 사진 (순서대로) ---------- */
  function nextIndex() {
    var n = photos.length;
    if (n === 0) return -1;
    if (n === 1) return 0;
    return (current + 1) % n;
  }

  /* ---------- 이동 ---------- */
  function goTo(index) {
    if (index < 0 || index >= photos.length) return;
    if (current >= 0) {
      history.push(current);
      if (history.length > 100) history.shift();
    }
    current = index;
    failStreak = 0;
    render(index).then(function (ok) {
      if (ok) return;
      if (photos.length < 2) return;
      // 못 불러온 사진은 조용히 건너뜀 (한 바퀴까지만)
      failStreak += 1;
      if (failStreak < photos.length) goTo(nextIndex());
      else failStreak = 0;
    });
    schedule();
  }

  function next() {
    if (photos.length < 2) return;
    goTo(nextIndex());
  }

  function prev() {
    if (photos.length < 2) return;
    var target;
    if (history.length) {
      target = history.pop();
      if (target === current) target = (current - 1 + photos.length) % photos.length;
    } else {
      target = (current - 1 + photos.length) % photos.length;
    }
    current = target;
    failStreak = 0;
    render(target);
    schedule();
  }

  /* ---------- 자동 넘김 ---------- */
  function isPaused() {
    return userPaused || panelOpen || document.visibilityState === 'hidden';
  }

  function clearTimer() {
    if (timer) { window.clearTimeout(timer); timer = null; }
  }

  function schedule() {
    clearTimer();
    if (isPaused() || photos.length < 2) return;
    timer = window.setTimeout(function () {
      timer = null;
      next();
    }, settings.interval);
  }

  /* ---------- 일시정지 ---------- */
  function updatePauseUI() {
    pausedBadge.classList.toggle('show', userPaused);
    btnPlayPause.textContent = userPaused ? '▶ 재생' : '⏸ 일시정지';
    btnPlayPause.setAttribute('aria-label', userPaused ? '재생' : '일시정지');
    btnPlayPause.classList.toggle('primary', !userPaused);
  }

  function togglePause() {
    userPaused = !userPaused;
    updatePauseUI();
    if (userPaused) clearTimer();
    else { keepAwake(); schedule(); }
  }

  /* ---------- 패널 ---------- */
  function setPressed(group, value) {
    if (!group) return;
    var btns = group.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute('aria-pressed', btns[i].getAttribute('data-value') === value ? 'true' : 'false');
    }
  }

  function syncPanelState() {
    setPressed(segInterval, String(settings.interval));
    setPressed(segFit, settings.fit);
    document.body.setAttribute('data-fit', settings.fit);
    var sec = Math.round(settings.interval / 1000);
    metaEl.textContent = photos.length
      ? '사진 ' + photos.length + '장 · ' + sec + '초마다'
      : '아직 사진이 없습니다';
  }

  function openPanel() {
    if (panelOpen) return;
    panelOpen = true;
    syncPanelState();
    panel.hidden = false;
    window.requestAnimationFrame(function () { panel.classList.add('open'); });
    document.body.classList.remove('cursor-hidden');
    clearTimer();
    hideHint();
  }

  function closePanel() {
    if (!panelOpen) return;
    panelOpen = false;
    panel.classList.remove('open');
    window.setTimeout(function () {
      if (!panelOpen) panel.hidden = true;
    }, 320);
    showCursorTemporarily();
    schedule();
  }

  /* ---------- 커서·안내 ---------- */
  var cursorTimer = null;
  function showCursorTemporarily() {
    document.body.classList.remove('cursor-hidden');
    if (cursorTimer) window.clearTimeout(cursorTimer);
    cursorTimer = window.setTimeout(function () {
      if (!panelOpen) document.body.classList.add('cursor-hidden');
    }, 2200);
  }

  var hintTimer = null;
  function showHint() {
    if (!hintEl) return;
    hintEl.classList.add('show');
    if (hintTimer) window.clearTimeout(hintTimer);
    hintTimer = window.setTimeout(hideHint, HINT_MS);
  }
  function hideHint() {
    if (!hintEl) return;
    hintEl.classList.remove('show');
    if (hintTimer) window.clearTimeout(hintTimer);
  }

  /* ---------- 화면 꺼짐 방지 ---------- */
  var wakeLock = null;
  function keepAwake() {
    try {
      if (!('wakeLock' in navigator)) return;
      if (document.visibilityState !== 'visible') return;
      if (wakeLock) return;
      navigator.wakeLock.request('screen').then(function (lock) {
        wakeLock = lock;
        lock.addEventListener('release', function () { wakeLock = null; });
      }).catch(function () { /* 조용히 무시 */ });
    } catch (e) { /* 조용히 무시 */ }
  }

  /* ---------- Service Worker (설치 가능한 웹앱) ---------- */
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }

  /* ---------- 전체 화면 ---------- */
  var autoFsTried = false;

  function isFullscreen() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }

  function updateFullscreenButton() {
    if (!btnFullscreen) return;
    var on = isFullscreen();
    btnFullscreen.textContent = on ? '전체 화면 나가기' : '전체 화면';
    btnFullscreen.setAttribute('aria-label', on ? '전체 화면 나가기' : '전체 화면');
  }

  function requestFullscreenSafe(el) {
    if (!el) return;
    try {
      if (el.requestFullscreen) {
        var p = el.requestFullscreen({ navigationUI: 'hide' });
        if (p && p.catch) {
          p.catch(function () {
            // 옵션을 거부하는 브라우저는 옵션 없이 다시 시도
            try {
              var q = el.requestFullscreen();
              if (q && q.catch) q.catch(function () {});
            } catch (e2) { /* 조용히 무시 */ }
          });
        }
      } else if (el.webkitRequestFullscreen) {
        el.webkitRequestFullscreen();
      }
    } catch (e) { /* 브라우저가 막으면 넘어감 */ }
  }

  function toggleFullscreen() {
    try {
      if (isFullscreen()) {
        var exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) {
          var ep = exit.call(document);
          if (ep && ep.catch) ep.catch(function () {});
        }
      } else {
        requestFullscreenSafe(document.documentElement);
      }
    } catch (e) { /* 브라우저가 막으면 넘어감 */ }
    updateFullscreenButton();
  }

  document.addEventListener('fullscreenchange', updateFullscreenButton);
  document.addEventListener('webkitfullscreenchange', updateFullscreenButton);

  function inAppDisplayMode() {
    if (!window.matchMedia) return false;
    return window.matchMedia('(display-mode: fullscreen)').matches ||
      window.matchMedia('(display-mode: standalone)').matches;
  }

  // 일반 브라우저 탭으로 열었을 때, 첫 탭 한 번으로 주소창을 숨긴다.
  // 한 번만 시도하고(사용자가 나가면 다시 강제하지 않음) 앱 설치 모드에서는 하지 않는다.
  function autoFullscreenOnFirstTap() {
    if (autoFsTried) return;
    autoFsTried = true;
    if (inAppDisplayMode() || isFullscreen()) return;
    requestFullscreenSafe(document.documentElement);
  }

  window.addEventListener('pointerup', autoFullscreenOnFirstTap, { passive: true });

  /* ---------- 조작: 탭·스와이프·길게 누르기 ---------- */
  var press = null;

  function cancelPress() {
    if (!press) return;
    if (press.longTimer) window.clearTimeout(press.longTimer);
    press = null;
  }

  stage.addEventListener('pointerdown', function (e) {
    if (panelOpen) { closePanel(); return; }   // 패널 바깥을 누르면 닫기
    cancelPress();
    press = {
      x: e.clientX,
      y: e.clientY,
      t: Date.now(),
      moved: false,
      longFired: false
    };
    press.longTimer = window.setTimeout(function () {
      if (press && !press.moved) {
        press.longFired = true;
        togglePause();
      }
    }, LONG_PRESS_MS);
  });

  stage.addEventListener('pointermove', function (e) {
    if (!press) return;
    if (Math.abs(e.clientX - press.x) > 10 || Math.abs(e.clientY - press.y) > 10) {
      press.moved = true;
      if (press.longTimer) { window.clearTimeout(press.longTimer); press.longTimer = null; }
    }
  });

  stage.addEventListener('pointerup', function (e) {
    if (!press) return;
    var p = press;
    if (p.longTimer) window.clearTimeout(p.longTimer);
    press = null;
    if (p.longFired) return;

    var dx = e.clientX - p.x;
    var dy = e.clientY - p.y;
    var dt = Date.now() - p.t;

    if (Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) > Math.abs(dy) && dt < 1500) {
      if (dx < 0) next(); else prev();
      return;
    }
    if (Math.abs(dx) > TAP_TOLERANCE || Math.abs(dy) > TAP_TOLERANCE) return;

    tapAt(e.clientX);
  });

  stage.addEventListener('pointercancel', cancelPress);
  stage.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  function tapAt(clientX) {
    var w = window.innerWidth || 1;
    if (photos.length && clientX < w * 0.3) { prev(); return; }
    if (photos.length && clientX > w * 0.7) { next(); return; }
    openPanel();
  }

  /* ---------- 키보드 ---------- */
  document.addEventListener('keydown', function (e) {
    var tag = e.target && e.target.tagName;
    var onControl = tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA';

    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); next(); return; }
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); prev(); return; }
    if (e.key === ' ' || e.key === 'Spacebar') {
      if (onControl) return;          // 버튼 자체 동작에 맡김
      e.preventDefault();
      togglePause();
      return;
    }
    if (e.key === 'Escape') { if (panelOpen) closePanel(); return; }
    if ((e.key === 'f' || e.key === 'F') && !onControl) toggleFullscreen();
  });

  /* ---------- 패널 이벤트 ---------- */
  btnClose.addEventListener('click', closePanel);
  btnPrev.addEventListener('click', function () { prev(); });
  btnNext.addEventListener('click', function () { next(); });
  btnPlayPause.addEventListener('click', togglePause);
  btnFullscreen.addEventListener('click', toggleFullscreen);

  segInterval.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    var v = Number(b.getAttribute('data-value'));
    if (INTERVALS.indexOf(v) < 0) return;
    settings.interval = v;
    saveSettings();
    syncPanelState();
    schedule();
  });

  segFit.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    var v = b.getAttribute('data-value');
    if (v !== 'fit' && v !== 'fill') return;
    settings.fit = v;
    saveSettings();
    syncPanelState();
  });

  /* ---------- 창 상태 ---------- */
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') { keepAwake(); schedule(); }
    else clearTimer();
  });

  window.addEventListener('mousemove', showCursorTemporarily);
  window.addEventListener('resize', showCursorTemporarily);
  ['pointerdown', 'touchstart', 'keydown'].forEach(function (ev) {
    window.addEventListener(ev, keepAwake, { passive: true });
  });

  /* ---------- 시작 ---------- */
  function showEmpty() {
    emptyEl.hidden = false;
    if (emptyLink) emptyLink.href = repoUrl('/upload/main/photos');
    hideHint();
  }

  function boot() {
    document.body.setAttribute('data-fit', settings.fit);
    updatePauseUI();
    updateFullscreenButton();
    document.body.classList.add('cursor-hidden');
    if (addLink) addLink.href = repoUrl('/upload/main/photos');

    loadPhotos().then(function (list) {
      // 내가 올린 사진이 있으면 그것만, 없으면 기본 샘플만 보여 준다
      var mine = list.filter(function (p) { return !/\/sample-[0-9]/.test(p); });
      photos = mine.length ? mine : list;
      syncPanelState();
      if (!photos.length) { showEmpty(); return; }
      emptyEl.hidden = true;
      current = -1;
      history = [];
      goTo(nextIndex());
      schedule();
      showHint();
      keepAwake();
    });
  }

  boot();
})();
