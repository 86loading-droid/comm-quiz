/* 공통: 서버 호출, 화면 도구, 범위 표시 */
(function () {
  var CFG = window.QUIZ_CONFIG || {};
  var APP_VERSION = '2.3.4';
  window.APP_SERVER = '2.3.0';   // 서버(Apps Script) 판. 화면만 고친 판은 서버 판과 달라도 새로고침하지 않는다
  window.APP_VERSION = APP_VERSION;

  // 응답이 오지 않는 요청을 끝없이 기다리지 않는다(접속이 몰릴 때 한두 건이 멈추는 경우가 있음) → 시간이 지나면 timeout으로 돌려주고 호출한 쪽이 다시 보낸다
  var API_TIMEOUT = { save: 20000, enter: 30000, submit: 40000, violation: 25000, settle: 30000 };
  // 2.3.1~2.3.2: 구글 서버가 요청 일부(약 3~4건 중 1건)를 응답 없이 붙잡는 일이 있어, 읽기·로그인 요청은
  // 응답이 늦으면 같은 요청을 간격을 두고 다시(최대 6번) 보내고 먼저 온 답을 쓴다. 기록을 바꾸는 요청(입장·저장·제출·이탈)은 기존 방식 그대로.
  var HEDGE = { ping: 1, listOpen: 1, myRetakes: 1, myHistory: 1, myResult: 1, bankStats: 1, listSessions: 1, sessionDetail: 1, gradebook: 1, getRoster: 1, dupCandidates: 1, bankList: 1, adminLogin: 1, adminCode: 1 };
  var HEDGE_AFTER = [4000, 9000, 15000, 22000, 30000];   // 멈춤은 몇십 초씩 몰려 오므로 간격을 두고 여러 번 보낸다
  function post1(body, wait) {
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, wait) : null;
    return fetch(CFG.api, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.json(); })
      .then(function (j) { clearTimeout(timer); return j; })
      .catch(function (e) {
        clearTimeout(timer);
        if (e && e.name === 'AbortError') return { ok: false, code: 'timeout', message: '서버 응답이 늦어 다시 보냅니다.' };
        return { ok: false, code: 'network', message: '인터넷 연결을 확인해 주세요. 잠시 뒤 다시 시도합니다.' };
      });
  }
  function api(action, payload, ms) {
    var body = Object.assign({ action: action }, payload || {});
    if (window.DEMO_BACKEND) {
      return new Promise(function (res) { setTimeout(function () { res(window.DEMO_BACKEND.handle(JSON.parse(JSON.stringify(body)))); }, 120); });
    }
    if (!CFG.api) return Promise.resolve({ ok: false, code: 'no_api', message: '서버 주소가 설정되지 않았습니다.' });
    var wait = ms || API_TIMEOUT[action] || 45000;
    if (!HEDGE[action]) return post1(body, wait);
    wait = Math.min(wait, 40000);
    return new Promise(function (resolve) {
      var done = false, pending = 0, fired = 0, MAX = HEDGE_AFTER.length + 1, firstBad = null, timers = [];
      function finish(r) { done = true; timers.forEach(clearTimeout); resolve(r); }
      function fire() {
        if (done || fired >= MAX) return;
        fired++; pending++;
        post1(body, wait).then(function (r) {
          pending--;
          if (done) return;
          var transport = !r || r.code === 'timeout' || r.code === 'network';
          if (!transport) { finish(r); return; }
          if (!firstBad || !transport) firstBad = r;
          if (pending === 0) { if (transport && fired < MAX) fire(); else finish(firstBad); }
        });
      }
      fire();
      HEDGE_AFTER.forEach(function (t) { timers.push(setTimeout(fire, t)); });
    });
  }
  function beacon(action, payload) {
    var body = JSON.stringify(Object.assign({ action: action }, payload || {}));
    if (window.DEMO_BACKEND) { try { window.DEMO_BACKEND.handle(JSON.parse(body)); } catch (e) { } return true; }
    try { if (navigator.sendBeacon && CFG.api) return navigator.sendBeacon(CFG.api, new Blob([body], { type: 'text/plain;charset=utf-8' })); } catch (e) { }
    try { fetch(CFG.api, { method: 'POST', body: body, keepalive: true, headers: { 'Content-Type': 'text/plain;charset=utf-8' } }); } catch (e) { }
    return false;
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k === 'html') e.innerHTML = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) { if (c == null) return; e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  var toastT;
  function toast(msg, ms) {
    var t = $('.toast'); if (!t) { t = h('div', { class: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(t); }
    t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toastT); toastT = setTimeout(function () { t.classList.add('hidden'); }, ms || 2600);
  }
  function modal(opts) {
    var back = h('div', { class: 'modal-back' });
    var box = h('div', { class: 'modal ' + (opts.tone || ''), role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'mdl-t' });
    box.appendChild(h('h2', { id: 'mdl-t', text: opts.title || '' }));
    if (opts.html) box.appendChild(h('div', { html: opts.html, style: 'margin-top:10px' }));
    var row = h('div', { class: 'row', style: 'margin-top:20px;justify-content:flex-end' });
    (opts.buttons || [{ label: '확인', primary: true }]).forEach(function (b) {
      row.appendChild(h('button', {
        class: 'btn ' + (b.primary ? 'accent' : 'ghost'), text: b.label,
        onclick: function () { if (b.onClick && b.onClick() === false) return; document.body.removeChild(back); }
      }));
    });
    box.appendChild(row); back.appendChild(box); document.body.appendChild(back);
    setTimeout(function () { var f = box.querySelector('.btn.accent') || box.querySelector('.btn'); if (f) f.focus(); }, 30);
    return back;
  }
  function confirmBox(title, html, okLabel) {
    return new Promise(function (res) {
      modal({ title: title, html: html, buttons: [{ label: '취소', onClick: function () { res(false); } }, { label: okLabel || '확인', primary: true, onClick: function () { res(true); } }] });
    });
  }
  // 글자 크기(보편적 학습 설계: 표상 수단 조절)
  var SIZES = [15, 17, 19, 22];
  function sget(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function sset(k, v) { try { localStorage.setItem(k, v); } catch (e) { } }
  function applySize(i) { i = Math.max(0, Math.min(SIZES.length - 1, i)); document.documentElement.style.setProperty('--fs', SIZES[i] + 'px'); sset('quiz_fs', String(i)); return i; }
  var sizeIdx = applySize(Number(sget('quiz_fs') || 1));
  function sizeButtons() {
    return [
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': '글자 작게', text: '가−', onclick: function () { sizeIdx = applySize(sizeIdx - 1); } }),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': '글자 크게', text: '가+', onclick: function () { sizeIdx = applySize(sizeIdx + 1); } })
    ];
  }
  function fmtDate(t) {
    if (!t) return '';
    var d = new Date(t), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return (d.getMonth() + 1) + '.' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function fmtTime(t) { var d = new Date(t), p = function (n) { return (n < 10 ? '0' : '') + n; }; return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()); }
  var TYPE_LABEL = { mc: '객관식', short: '단답형', essay: '서술형', imyong: '임용 기출 변형', orig: '임용 기출 원문' };
  var KIND_LABEL = { hidden: '다른 화면으로 전환', blur: '다른 창 선택', blurlong: '3초 넘게 초점 이탈(태블릿·휴대폰)', reenter: '앱 종료 후 다시 입장', leave: '페이지 나감' };

  /* 목차(정답 없음) */
  var OUT = window.OUTLINE || [];
  var IDX = {}; OUT.forEach(function (n, i) { IDX[n.id] = i; });
  function node(id) { return OUT[IDX[id]]; }
  function chapterOf(id) { var n = node(id); return n ? node(n.ch) : null; }
  function pathOf(id) {
    var n = node(id); if (!n) return [];
    var i = IDX[id], out = [n], lv = n.level;
    for (var j = i - 1; j >= 0 && lv > 0; j--) { if (OUT[j].ch !== n.ch) break; if (OUT[j].level < lv) { out.unshift(OUT[j]); lv = OUT[j].level; } }
    return out;
  }
  function gradeOf(id) {
    var n = node(id); if (!n) return null;
    if (n.imp && n.imp.grade) return n.imp.grade;
    var p = pathOf(id); for (var i = p.length - 2; i >= 1; i--) if (p[i].imp && p[i].imp.grade) return p[i].imp.grade;
    return null;
  }
  function impText(n) {
    if (!n || !n.imp) return '';
    var c = n.imp.subtotal || n.imp.count;
    return (n.imp.grade ? '중요도 ' + n.imp.grade : '') + (c ? ' · 기출 ' + c + '회' : '') + (n.imp.latest ? ' · 최근 ' + n.imp.latest : '');
  }
  function gradeChip(g) { if (!g) return null; if (g === '미산정') return h('span', { class: 'chip', text: '기출 횟수 미산정' }); return h('span', { class: 'chip ' + (g === '상' ? 'bad' : g === '중' ? 'warn' : ''), text: '임용 중요도 ' + g }); }
  function nodeText(n) { return (n.num ? n.num + ' ' : '') + n.title; }
  function rangeIds(start, end) {
    var si = start && IDX[start] !== undefined ? IDX[start] : 0;
    var ei = OUT.length - 1;
    if (end && IDX[end] !== undefined) {
      ei = IDX[end]; var lv = OUT[ei].level, ch = OUT[ei].ch;
      while (ei + 1 < OUT.length && OUT[ei + 1].ch === ch && OUT[ei + 1].level > lv) ei++;
    }
    if (si > ei) { var t = si; si = ei; ei = t; }
    var ids = []; for (var i = si; i <= ei; i++) ids.push(OUT[i].id);
    return ids;
  }
  function rangeLabel(start, end) {
    function part(id, isStart) {
      if (!id) return isStart ? (OUT[0] ? (OUT[0].num + ' ' + OUT[0].title + ' 첫 페이지') : '처음') : '마지막 장 끝';
      var p = pathOf(id); if (!p.length) return '';
      var ch = p[0];
      if (p.length === 1) return ch.num + ' ' + ch.title + (isStart ? ' 첫 페이지' : ' 끝');
      return ch.num + ' ' + p.slice(1).map(nodeText).join(' > ');
    }
    return part(start, true) + ' 시작 ~ ' + part(end, false) + '까지';
  }
  function rangePages(ids) {
    var pages = [];
    ids.forEach(function (id) { (node(id).pages || []).forEach(function (p) { if (pages.indexOf(p) < 0) pages.push(p); }); });
    return pages;
  }

  // 교수자 입장: 구글 로그인(교수 전용 배포 주소) 창을 열고, 확인되면 한 번 쓰는 입장 번호를 교수 로그인으로 바꿔 교수 화면으로 간다
  var SITE_ORIGIN = 'https://86loading-droid.github.io';
  function adminCodeLogin(code) {
    return api('adminCode', { code: code }).then(function (r) {
      if (r.ok) { try { sessionStorage.setItem('quiz_adm', r.adminToken); } catch (e) { } }
      return r;
    });
  }
  function adminEnter() {
    var url = (window.QUIZ_CONFIG || {}).adminLogin;
    if (!url) { location.href = 'admin.html'; return; }   // 체험판·설정 전: 교수 화면(예비 비밀번호)
    var loginUrl = url + (url.indexOf('?') < 0 ? '?' : '&') + 'login=1';
    // 2.3.3: 구글에 여러 계정이 로그인돼 있으면 구글이 기본 계정으로 열어 「파일을 열 수 없습니다」가 나온다 → 계정 고르기 단계를 거쳐 연다
    var chooser = 'https://accounts.google.com/AccountChooser?continue=' + encodeURIComponent(loginUrl);
    var w = window.open(loginUrl, 'quiz_admin_login', 'width=480,height=640');
    if (!w) { location.href = chooser; return; }
    var helpBox = null, done = false;
    function onMsg(e) {
      if (!e.data || e.data.type !== 'quiz-admin-code' || !/\.googleusercontent\.com$|^https:\/\/script\.google\.com$/.test(e.origin)) return;
      if (done) return; done = true;
      window.removeEventListener('message', onMsg);
      try { w.close(); } catch (x) { }
      if (helpBox && helpBox.parentNode) helpBox.parentNode.removeChild(helpBox);
      toast('교수 계정을 확인했습니다. 교수 화면을 엽니다.', 6000);
      adminCodeLogin(String(e.data.code || '')).then(function (r) { if (r.ok) location.href = 'admin.html'; else toast(r.message, 5000); });
    }
    window.addEventListener('message', onMsg);
    helpBox = modal({
      title: '구글 계정 확인 중',
      html: '<p>새로 열린 창에서 교수님 구글 계정을 확인합니다. 잠시 뒤 교수 화면이 저절로 열립니다.</p>' +
        '<p class="muted" style="margin-top:8px">창에 「현재 파일을 열 수 없습니다」나 「권한 필요」가 보이면, 다른 구글 계정(학교 계정 등)으로 열린 것입니다. 아래 「계정 고르기」를 눌러 퀴즈를 만든 계정을 고르세요. 창이 아예 안 뜨면 「비밀번호로 들어가기」를 쓰세요.</p>',
      buttons: [
        { label: '비밀번호로 들어가기', onClick: function () { done = true; try { w.close(); } catch (x) { } location.href = 'admin.html'; } },
        { label: '계정 고르기', primary: true, onClick: function () { try { w.location.href = chooser; w.focus(); } catch (x) { w = window.open(chooser, 'quiz_admin_login', 'width=480,height=640'); } return false; } }
      ]
    });
  }
  void SITE_ORIGIN;

  window.Q = {
    api: api, beacon: beacon, $: $, $$: $$, esc: esc, h: h, toast: toast, modal: modal, confirmBox: confirmBox,
    sizeButtons: sizeButtons, fmtDate: fmtDate, fmtTime: fmtTime, TYPE_LABEL: TYPE_LABEL, KIND_LABEL: KIND_LABEL,
    OUT: OUT, node: node, gradeOf: gradeOf, impText: impText, gradeChip: gradeChip, chapterOf: chapterOf, pathOf: pathOf, nodeText: nodeText, rangeIds: rangeIds, rangeLabel: rangeLabel, rangePages: rangePages,
    sget: sget, sset: sset, adminEnter: adminEnter, adminCodeLogin: adminCodeLogin, isDemo: function () { return !!window.DEMO_BACKEND; }
  };
})();
