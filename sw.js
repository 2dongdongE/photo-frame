/*
 * 전자 액자 — Service Worker
 * 설치 가능한 PWA(전체 화면 앱)로 인식되게 하는 최소 캐시만 담당합니다.
 *
 * 사진 목록(photos/photos.json)과 사진 파일(photos/*), GitHub API 는
 * 캐시하지 않고 그대로 네트워크로 보내 새 사진이 항상 보이게 합니다.
 * 그 밖의 앱 파일(HTML·JS·CSS·아이콘)은 네트워크 우선, 실패할 때만 캐시로 폴백합니다.
 */
'use strict';

var CACHE_NAME = 'photo-frame-shell-v1';
var SHELL = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(function (cache) { return cache.addAll(SHELL); })
      .catch(function () { /* 일부를 못 받아도 설치는 계속 */ })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.map(function (key) {
          if (key !== CACHE_NAME) return caches.delete(key);
        }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

function isBypass(url) {
  // 다른 출처(GitHub API 등)는 손대지 않고 통과
  if (url.origin !== self.location.origin) return true;
  // 사진 목록·사진 파일은 캐시에 묶지 않음
  if (/(^|\/)photos\//.test(url.pathname)) return true;
  return false;
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (isBypass(url)) return;  // respondWith 하지 않음 → 브라우저 기본 네트워크 처리

  event.respondWith(
    fetch(req)
      .then(function (res) {
        if (res && res.ok && res.type === 'basic') {
          var copy = res.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(req, copy).catch(function () {});
          }).catch(function () {});
        }
        return res;
      })
      .catch(function () {
        return caches.match(req).then(function (cached) {
          if (cached) return cached;
          if (req.mode === 'navigate') return caches.match('./index.html');
          return new Response('', { status: 504, statusText: 'offline' });
        });
      })
  );
});
