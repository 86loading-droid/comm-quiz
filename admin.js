/* 교수 화면: 시험 범위 설정·자동 출제·회기 운영·채점·성적 그래프 */
(function () {

  // 휴대폰·태블릿 초점 이탈(이탈 수에 넣지 않음): 횟수와 가장 긴 시간, 30초 넘는 것은 「확인 필요」
  function noteHtml(a) {
    var ns = a.notes || []; if (!ns.length) return '';
    var max = 0, long = 0; ns.forEach(function (n) { if (n.dur != null && n.dur > max) max = n.dur; if (n.long) long++; });
    var list = ns.map(function (n) { return Q.fmtTime(n.at) + ' 초점 이탈' + (n.dur != null ? ' ' + Math.round(n.dur / 1000) + '초' : '') + (n.reclassified ? ' (이탈에서 옮김)' : ''); }).join('\n');
    return '<div class="tiny" style="margin-top:4px;color:' + (long ? 'var(--warn)' : 'var(--muted)') + '" title="' + Q.esc(list) + '">초점 이탈(미집계) ' + ns.length + '회' + (max ? ' · 최장 ' + Math.round(max / 1000) + '초' : '') + (long ? ' · 확인 필요' : '') + '</div>';
  }  var Q = window.Q, h = Q.h, $ = Q.$, app = $('#app');
  var TOK = null, STATS = null, charts = [];
  var CIRC = '①②③④⑤⑥';
  $('#ver').textContent = '판 ' + window.APP_VERSION + (Q.isDemo() ? ' · 체험판(기록은 이 기기에만)' : '');
  Q.sizeButtons().forEach(function (b) { $('#tb-tools').appendChild(b); });
  function ssGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { } }

  function call(action, p) {
    return Q.api(action, Object.assign({ adminToken: TOK }, p || {})).then(function (r) {
      if (!r.ok && r.code === 'admin_expired') { TOK = null; ssSet('quiz_adm', ''); showLogin(r.message); throw r; }
      return r;
    });
  }
  function killCharts() { charts.forEach(function (c) { try { c.destroy(); } catch (e) { } }); charts = []; }
  function css(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }

  /* ---------- 로그인 ---------- */
  function showLogin(msg) {
    app.innerHTML = '';
    var pw = h('input', { type: 'password', autocomplete: 'current-password', 'aria-label': '교수 비밀번호' });
    var hasG = !!(window.QUIZ_CONFIG || {}).adminLogin;   // 구글 로그인 주소가 설정되기 전에는 비밀번호로 들어간다
    var pwBox = h('div', { style: (hasG ? 'display:none;' : '') + 'margin-top:14px' }, [
      h('label', { class: 'field' }, [h('span', { text: '예비 비밀번호' }), pw]),
      h('button', { class: 'btn ghost block', type: 'submit', text: '비밀번호로 들어가기' }),
      h('p', { class: 'tiny muted', style: 'margin-top:8px', text: '구글 로그인이 안 될 때만 씁니다. 기록 서버(Apps Script) 스크립트 속성 ADMIN_PW의 값입니다.' })
    ]);
    var f = h('form', { class: 'card', style: 'max-width:460px;margin:40px auto' }, [
      h('p', { class: 'kicker', text: '교수자 입장' }), h('h1', { text: hasG ? '구글 계정으로 로그인' : '비밀번호를 입력하세요' }),
      msg ? h('div', { class: 'note bad', text: msg }) : null,
      hasG ? h('button', { class: 'btn accent block', type: 'button', id: 'google-login', text: '구글 계정으로 교수자 입장', onclick: function () { Q.adminEnter(); } }) : null,
      hasG ? h('p', { class: 'tiny muted', style: 'margin-top:10px', text: '교수님 구글 계정만 들어갈 수 있습니다. 새 창에서 계정을 확인한 뒤 이 화면으로 돌아옵니다.' }) : null,
      hasG ? h('button', { class: 'btn ghost sm', type: 'button', style: 'margin-top:8px', text: '예비 비밀번호로 들어가기', onclick: function () { pwBox.style.display = ''; pw.focus(); } }) : null,
      pwBox,
      h('p', { class: 'tiny', style: 'margin-top:14px' }, [h('a', { href: './', text: '← 학생 화면으로' })])
    ]);
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      Q.api('adminLogin', { pw: pw.value }).then(function (r) {
        if (!r.ok) { showLogin(r.message); return; }
        TOK = r.adminToken; ssSet('quiz_adm', TOK); boot();
      });
    });
    app.appendChild(f); if (!hasG) setTimeout(function () { pw.focus(); }, 50);
  }

  /* ---------- 틀 ---------- */
  var TABS = [['make', '출제'], ['retest', '다시 풀기'], ['run', '응시 현황·채점'], ['grade', '성적 그래프'], ['set', '명단·문항은행']];
  var curTab = 'make', pollT = null;
  function boot() {
    call('bankStats').then(function (r) { if (!r.ok) { showLogin(r.message); return; } STATS = r; frame(); }).catch(function () { });
  }
  function frame() {
    app.innerHTML = '';
    var tabs = h('div', { class: 'tabs', role: 'tablist' });
    TABS.forEach(function (t) {
      tabs.appendChild(h('button', { role: 'tab', 'aria-selected': String(curTab === t[0]), text: t[1], onclick: function () { curTab = t[0]; frame(); } }));
    });
    tabs.appendChild(h('span', { style: 'flex:1' }));
    tabs.appendChild(h('button', { text: '로그아웃', onclick: function () { TOK = null; ssSet('quiz_adm', ''); showLogin(); } }));
    app.appendChild(tabs);
    var body = h('div', { id: 'tab-body' }); app.appendChild(body);
    clearInterval(pollT); killCharts();
    ({ make: tabMake, retest: tabRetest, run: tabRun, grade: tabGrade, set: tabSet })[curTab](body);
  }

  /* ---------- 출제 ---------- */
  var draft = null; // {range:{start,end}, counts, questions, opts}
  function nodeOptions(chId, firstLabel) {
    var opts = [h('option', { value: chId, text: firstLabel })];
    Q.OUT.forEach(function (n) {
      if (n.ch !== chId || n.level === 0) return;
      var pad = n.level === 1 ? '' : n.level === 2 ? '   ' : '      ';
      var g = n.imp && n.imp.grade ? '  [' + n.imp.grade + ((n.imp.subtotal || n.imp.count) ? ' · 기출 ' + (n.imp.subtotal || n.imp.count) : '') + ']' : '';
      opts.push(h('option', { value: n.id, text: pad + Q.nodeText(n) + g }));
    });
    return opts;
  }
  function chapters() { return Q.OUT.filter(function (n) { return n.level === 0; }); }
  function countIn(ids) {
    var c = { mc: 0, short: 0, essay: 0, imyong: 0, orig: 0 }, seen = {};
    ids.forEach(function (id) { var b = STATS.byUnit[id]; if (b) Object.keys(c).forEach(function (k) { c[k] += b[k] || 0; }); });
    return c;
  }
  function tabMake(body) {
    if (draft && draft.retest) draft = null;   // 다시 풀기 묶음은 출제 탭에서 이어 쓰지 않는다
    var st = draft && draft.form && draft.form.counts ? draft.form : { sCh: chapters()[0].id, sNode: chapters()[0].id, eCh: chapters()[0].id, eNode: chapters()[0].id, counts: { mc: 4, short: 2, essay: 1, imyong: 1, orig: 1 }, excludeUsed: true, timeLimit: 15, showResult: 'after', shuffle: true };
    var sCh = h('select', { 'aria-label': '시작 장' }), sNode = h('select', { 'aria-label': '시작 위치' });
    var eCh = h('select', { 'aria-label': '끝 장' }), eNode = h('select', { 'aria-label': '끝 위치' });
    chapters().forEach(function (c) {
      var g = c.imp && c.imp.grade ? '  [' + c.imp.grade + ']' : '';
      sCh.appendChild(h('option', { value: c.id, text: c.num + ' ' + c.title + g }));
      eCh.appendChild(h('option', { value: c.id, text: c.num + ' ' + c.title + g }));
    });
    function fillS() { sNode.innerHTML = ''; nodeOptions(sCh.value, '장 첫 페이지부터').forEach(function (o) { sNode.appendChild(o); }); }
    function fillE() { eNode.innerHTML = ''; nodeOptions(eCh.value, '장 끝까지').forEach(function (o) { eNode.appendChild(o); }); }
    sCh.value = st.sCh; fillS(); sNode.value = st.sNode; eCh.value = st.eCh; fillE(); eNode.value = st.eNode;
    var label = h('div', { class: 'range-label', 'aria-live': 'polite' });
    // 2.3.4: 지난 시험 범위를 보여 주고, 「지난 범위 다음부터」로 시작 위치를 바로 잡는다
    var lastBox = h('div', { class: 'last-range' }, [h('p', { class: 'small muted', text: '지난 시험 범위를 불러오는 중…' })]);
    function nextStartAfter(endId) {
      var ids = Q.rangeIds(null, endId), last = ids[ids.length - 1], all = Q.OUT, i;
      for (i = 0; i < all.length; i++) if (all[i].id === last) break;
      return all[i + 1] || null;
    }
    function useNext(endId) {
      var n = nextStartAfter(endId);
      if (!n) { Q.toast('지난 시험이 마지막 장 끝까지였습니다.', 3000); return; }
      sCh.value = n.ch || n.id; fillS(); sNode.value = n.level === 0 ? n.id : n.id;
      var si = Q.rangeIds(null, sNode.value).length, ei = Q.rangeIds(null, eNode.value).length;
      if (ei < si) { eCh.value = sCh.value; fillE(); eNode.value = eCh.value; }
      refresh(); Q.toast('시작 위치를 지난 범위 다음(' + Q.nodeText(n) + ')으로 맞췄습니다.', 3500);
    }
    call('listSessions').then(function (r) {
      lastBox.innerHTML = '';
      var list = (r.sessions || []).filter(function (x) { return x.status !== 'draft' && x.rangeLabel; })
        .sort(function (a, b) { return (b.openedAt || b.createdAt || 0) - (a.openedAt || a.createdAt || 0); });
      if (!list.length) { lastBox.appendChild(h('p', { class: 'small muted', text: '아직 치른 시험이 없습니다.' })); return; }
      var tb = h('tbody');
      list.slice(0, 4).forEach(function (x, i) {
        var d = new Date(x.openedAt || x.createdAt);
        tb.appendChild(h('tr', {}, [
          h('td', { class: 'small', text: (d.getMonth() + 1) + '/' + d.getDate() }),
          h('td', { html: '<b>' + Q.esc(x.title) + '</b>' + (i === 0 ? ' <span class="chip acc">가장 최근</span>' : '') + (/다시 풀기|재시험/.test(x.title) ? ' <span class="chip">다시 풀기</span>' : '') + '<div class="small">' + Q.esc(x.rangeLabel) + '</div>' })
        ]));
      });
      var latest = list.filter(function (x) { return !/다시 풀기|재시험/.test(x.title); })[0] || list[0];
      var btn = h('button', { class: 'btn sm', type: 'button', text: '「' + latest.title + '」 범위 다음부터 시작', onclick: function () {
        btn.disabled = true;
        call('sessionDetail', { id: latest.id }).then(function (d) {
          btn.disabled = false;
          var rg = d.ok && d.session && d.session.range;
          if (!rg || !rg.end) { Q.toast('이 시험은 범위 정보가 없어 자동으로 맞출 수 없습니다. 위 표를 보고 직접 골라 주세요.', 4000); return; }
          useNext(rg.end);
        }).catch(function () { btn.disabled = false; });
      } });
      lastBox.appendChild(h('div', { class: 'table-wrap' }, [h('table', {}, [h('thead', {}, [h('tr', {}, ['날짜', '지난 시험과 범위'].map(function (t) { return h('th', { text: t }); }))]), tb])]));
      lastBox.appendChild(h('p', { style: 'margin-top:8px' }, [btn]));
    }).catch(function () { lastBox.innerHTML = ''; lastBox.appendChild(h('p', { class: 'small muted', text: '지난 시험 범위를 불러오지 못했습니다.' })); });
    var avail = h('p', { class: 'small muted' });
    var trendBox = h('div', { class: 'trend-box' });
    function drawTrend(id) {
      trendBox.innerHTML = '';
      var rows = id.map(Q.node).filter(function (n) { return n.level > 0 && n.imp && n.imp.grade && (n.imp.count > 0 || n.imp.grade === '미산정'); });
      var W = { '상': 3, '중': 2, '하': 1 };
      rows.sort(function (a, b) { return ((W[b.imp.grade] || 0) - (W[a.imp.grade] || 0)) || ((b.imp.subtotal || b.imp.count || 0) - (a.imp.subtotal || a.imp.count || 0)); });
      trendBox.appendChild(h('p', { class: 'small', style: 'margin:14px 0 6px', html: '<b>임용 출제 경향</b> (범위 안 단원, 기출 횟수 기준 중요도)' }));
      if (!rows.length) { trendBox.appendChild(h('p', { class: 'small muted', text: '이 범위에는 임용 기출로 확인된 단원이 없습니다.' })); return; }
      var tb = h('tbody');
      rows.forEach(function (n) {
        var ch = Q.node(n.ch);
        tb.appendChild(h('tr', {}, [
          h('td', {}, [Q.gradeChip(n.imp.grade)]),
          h('td', { html: '<b>' + Q.esc(Q.nodeText(n)) + '</b><div class="tiny muted">' + Q.esc(ch.num) + (n.imp.trend ? ' · ' + Q.esc(n.imp.trend) : '') + '</div>' }),
          h('td', { class: 'small', text: n.imp.grade === '미산정' ? '-' : (n.imp.subtotal || n.imp.count || 0) + '회' + (n.imp.recent ? ' (최근 5년 ' + n.imp.recent + ')' : '') }),
          h('td', { class: 'tiny muted', text: (n.imp.codes || []).slice(-4).join(', ') })
        ]));
      });
      trendBox.appendChild(h('div', { class: 'table-wrap' }, [h('table', {}, [h('thead', {}, [h('tr', {}, ['중요도', '단원·경향', '횟수', '최근 기출'].map(function (t) { return h('th', { text: t }); }))]), tb])]));
    }
    var counts = JSON.parse(JSON.stringify(st.counts));
    var mixBox = h('div', { class: 'mix' });
    var totalOut = h('b');
    function startId() { return sNode.value; }
    function endId() { return eNode.value; }
    function ids() { return Q.rangeIds(startId() === chapters()[0].id ? null : startId(), endId()); }
    function refresh() {
      label.textContent = Q.rangeLabel(startId() === sCh.value ? sCh.value : startId(), endId());
      var id = ids(), c = countIn(id), pg = Q.rangePages(id);
      drawTrend(id);
      avail.innerHTML = '범위 안 문항: 객관식 <b>' + c.mc + '</b> · 단답형 <b>' + c.short + '</b> · 서술형 <b>' + c.essay + '</b> · 임용 기출 변형 <b>' + c.imyong + '</b> · 임용 기출 원문 <b>' + c.orig + '</b>' +
        (pg.length ? '<br>강의자료 쪽: ' + Q.esc(pg[0]) + ' ~ ' + Q.esc(pg[pg.length - 1]) + ' (' + pg.length + '쪽)' : '');
      var tot = counts.mc + counts.short + counts.essay + counts.imyong + (counts.orig || 0);
      totalOut.textContent = '모두 ' + tot + '문항';
      totalOut.style.color = tot < 5 || tot > 10 ? css('--bad') : '';
      genBtn.disabled = tot < 5 || tot > 10;
      genBtn.textContent = tot < 5 || tot > 10 ? '문항 수를 5~10개로 맞춰 주세요' : '문제 자동 생성 (' + tot + '문항)';
    }
    function stepper(key, label, max) {
      var out = h('output', { text: String(counts[key]) });
      function set(v) { counts[key] = Math.max(0, Math.min(max, v)); out.textContent = String(counts[key]); refresh(); }
      return h('div', { class: 'cell' }, [h('b', { text: label }), h('div', { class: 'stepper' }, [
        h('button', { type: 'button', 'aria-label': label + ' 줄이기', text: '−', onclick: function () { set(counts[key] - 1); } }), out,
        h('button', { type: 'button', 'aria-label': label + ' 늘리기', text: '+', onclick: function () { set(counts[key] + 1); } })])]);
    }
    counts.orig = counts.orig == null ? 1 : counts.orig;
    mixBox.appendChild(stepper('mc', '객관식', 10)); mixBox.appendChild(stepper('short', '단답형', 10));
    mixBox.appendChild(stepper('essay', '서술형', 5)); mixBox.appendChild(stepper('imyong', '임용 기출 변형', 2)); mixBox.appendChild(stepper('orig', '임용 기출 원문', 1));
    [sCh, sNode, eCh, eNode].forEach(function (s) { s.addEventListener('change', function () { if (s === sCh) fillS(); if (s === eCh) fillE(); refresh(); }); });
    var exUsed = h('input', { type: 'checkbox', checked: st.excludeUsed });
    var shuffle = h('input', { type: 'checkbox', checked: st.shuffle });
    var prefer = h('input', { type: 'checkbox', checked: st.preferImportant !== false });
    var tl = h('input', { type: 'number', min: '0', max: '180', value: String(st.timeLimit), style: 'max-width:120px' });
    var showRes = h('select', {}, [h('option', { value: 'after', text: '교수 확인 뒤 공개(응시 현황에서 「결과 공개」)' }), h('option', { value: 'immediate', text: '제출하면 바로 점수·해설 공개' })]);
    showRes.value = st.showResult;
    var genBtn = h('button', { class: 'btn accent', type: 'button' });
    function form() { return { sCh: sCh.value, sNode: sNode.value, eCh: eCh.value, eNode: eNode.value, counts: counts, excludeUsed: exUsed.checked, timeLimit: Number(tl.value) || 0, showResult: showRes.value, shuffle: shuffle.checked, preferImportant: prefer.checked }; }
    function range() { return { start: sNode.value === chapters()[0].id ? null : sNode.value, end: eNode.value }; }
    genBtn.addEventListener('click', function () {
      genBtn.disabled = true; genBtn.textContent = '만드는 중…';
      call('generate', { range: range(), counts: counts, excludeUsed: exUsed.checked, preferImportant: prefer.checked }).then(function (r) {
        refresh();
        if (!r.ok) { Q.toast(r.message, 4000); return; }
        draft = { form: form(), range: range(), rangeLabel: label.textContent, questions: r.questions, shortage: r.shortage };
        renderDraft(previewBox);
        previewBox.scrollIntoView({ behavior: 'smooth' });
      }).catch(function () { });
    });
    body.appendChild(h('div', { class: 'card' }, [
      h('p', { class: 'kicker', text: '1단계' }), h('h2', { text: '시험 범위 정하기' }),
      h('p', { class: 'small', style: 'margin:8px 0 6px', html: '<b>지난 시험 범위</b>' }), lastBox,
      h('p', { class: 'small muted', style: 'margin-top:12px', text: '대제목(장) → 소제목·내용(절·항·목) 순서로 시작과 끝을 고르세요. 끝으로 고른 항목은 그 아래 내용까지 모두 들어갑니다.' }),
      h('div', { class: 'range-box', style: 'margin-top:12px' }, [
        h('div', { class: 'range-side' }, [h('b', { text: '시작' }), h('label', { class: 'field' }, [h('span', { text: '대제목(장)' }), sCh]), h('label', { class: 'field' }, [h('span', { text: '소제목·내용' }), sNode])]),
        h('div', { class: 'range-side' }, [h('b', { text: '끝' }), h('label', { class: 'field' }, [h('span', { text: '대제목(장)' }), eCh]), h('label', { class: 'field' }, [h('span', { text: '소제목·내용' }), eNode])])
      ]),
      h('p', { class: 'small', style: 'margin:14px 0 6px', html: '<b>시험 범위 표시</b> (학생 화면에 이대로 나갑니다)' }), label, avail, trendBox
    ]));
    body.appendChild(h('div', { class: 'card' }, [
      h('p', { class: 'kicker', text: '2단계' }), h('h2', { text: '문항 수와 유형' }),
      h('p', { class: 'small muted', text: '한 회기 5~10문항. 임용 기출 변형은 같은 범위의 임용 기출(서답형)을 단답형·객관식으로 바꾼 문항(0~2개), 임용 기출 원문은 기출을 그대로 낸 서술형(0~1개, 범위에 있을 때만)입니다.' }),
      mixBox, h('p', { style: 'margin-top:10px' }, [totalOut]),
      h('div', { class: 'grid2', style: 'margin-top:8px' }, [
        h('label', { class: 'row' }, [exUsed, h('span', { text: '이전 회기에 낸 문항은 빼기' })]),
        h('label', { class: 'row' }, [shuffle, h('span', { text: '학생마다 문항·보기 순서 섞기' })]),
        h('label', { class: 'row' }, [prefer, h('span', { text: '임용 중요도 높은 단원 먼저 뽑기' })]),
        h('label', { class: 'field' }, [h('span', { text: '시험 시간(분, 0은 제한 없음) — 시험을 연 때부터 셉니다. 늦게 들어온 학생은 남은 시간만 풉니다.' }), tl]),
        h('label', { class: 'field' }, [h('span', { text: '결과 공개' }), showRes])
      ]),
      genBtn
    ]));
    var previewBox = h('div', { id: 'preview' });
    body.appendChild(previewBox);
    refresh();
    if (draft && draft.questions) renderDraft(previewBox);
    // 설정 바뀌면 기억
    [exUsed, shuffle, tl, showRes].forEach(function (x) { x.addEventListener('change', function () { if (draft) draft.form = form(); }); });
    body._form = form;
  }

  /* ---------- 다시 풀기: 정답률 낮은 문항 다시 내기 ---------- */
  // RT.picks: {sid: {qid: true}}  RT.groups: retestBuild 결과(묶음마다 saved 표시)
  var RT = { threshold: 50, mode: 'same', perItem: 1, split: false, limit: 30, timeLimit: 15, showResult: 'after', shuffle: true, data: null, picks: null, groups: null };
  function rtCount() { var n = 0; Object.keys(RT.picks || {}).forEach(function (sid) { n += Object.keys(RT.picks[sid]).length; }); return n; }
  function tabRetest(body) {
    var th = h('input', { type: 'number', min: '10', max: '100', step: '5', value: String(RT.threshold), style: 'max-width:90px', 'aria-label': '정답률 기준(%)' });
    var listBox = h('div', { id: 'rt-list' }, [h('p', { class: 'muted' }, [h('span', { class: 'spinner' }), ' 회기별 정답률을 계산하는 중…'])]);
    var pickOut = h('b', { 'aria-live': 'polite' });
    function load() {
      RT.threshold = Math.max(10, Math.min(100, Number(th.value) || 50)); th.value = String(RT.threshold);
      listBox.innerHTML = ''; listBox.appendChild(h('p', { class: 'muted' }, [h('span', { class: 'spinner' }), ' 회기별 정답률을 계산하는 중…']));
      call('weakItems', { threshold: RT.threshold }).then(function (r) {
        if (!r.ok) { listBox.innerHTML = ''; listBox.appendChild(h('div', { class: 'note bad', text: r.message })); return; }
        var first = !RT.data; RT.data = r;
        if (first || !RT.picks) {   // 처음에는 가장 최근 응시 회기의 기준 미만 문항을 모두 골라 둔다
          RT.picks = {};
          var latest = r.sessions.filter(function (s) { return s.takers && s.weak.length; })[0];
          if (latest) { RT.picks[latest.id] = {}; latest.weak.forEach(function (x) { RT.picks[latest.id][x.qid] = true; }); }
        } else {   // 기준을 바꾸면 이제 기준 밖이 된 문항은 고른 목록에서 뺀다
          r.sessions.forEach(function (s) { var p = RT.picks[s.id]; if (!p) return; Object.keys(p).forEach(function (q) { if (!s.weak.some(function (x) { return x.qid === q; })) delete p[q]; }); });
        }
        drawList();
      }).catch(function () { });
    }
    function drawList() {
      listBox.innerHTML = '';
      var r = RT.data; if (!r) return;
      if (!r.sessions.length) { listBox.appendChild(h('p', { class: 'muted', text: '아직 연 시험이 없습니다.' })); return; }
      r.sessions.forEach(function (s) {
        var sel = RT.picks[s.id] || {}, nSel = Object.keys(sel).length;
        var all = h('input', { type: 'checkbox', checked: s.weak.length > 0 && nSel === s.weak.length, disabled: !s.weak.length, 'aria-label': s.title + ' 기준 미만 문항 모두 고르기' });
        all.addEventListener('change', function () {
          RT.picks[s.id] = {}; if (all.checked) s.weak.forEach(function (x) { RT.picks[s.id][x.qid] = true; });
          drawList();
        });
        var blk = h('div', { class: 'card flat', style: 'margin:10px 0' });
        blk.appendChild(h('label', { class: 'row', style: 'align-items:center' }, [all,
          h('b', { text: s.title }), s.retest ? h('span', { class: 'chip', text: '다시 풀기 회기' }) : null,
          h('span', { class: 'small muted', text: Q.fmtDate(s.at) + ' · 응시 ' + s.takers + '명 · ' + RT.threshold + '% 미만 ' + s.weak.length + ' / ' + s.n + '문항' + (nSel ? ' · ' + nSel + '개 고름' : '') })]));
        if (!s.takers) blk.appendChild(h('p', { class: 'small muted', text: '제출한 학생이 없어 정답률을 낼 수 없습니다.' }));
        else if (!s.weak.length) blk.appendChild(h('p', { class: 'small muted', text: '기준 미만 문항이 없습니다.' }));
        s.weak.forEach(function (x) {
          var c = h('input', { type: 'checkbox', checked: !!sel[x.qid] });
          c.addEventListener('change', function () { RT.picks[s.id] = RT.picks[s.id] || {}; if (c.checked) RT.picks[s.id][x.qid] = true; else delete RT.picks[s.id][x.qid]; drawList(); });
          blk.appendChild(h('label', { class: 'row small', style: 'align-items:flex-start;margin:6px 0 0 22px' }, [c,
            h('b', { text: x.no + '번' }), h('span', { class: 'chip', text: Q.TYPE_LABEL[x.type] }),
            x.kind === 'imyong' ? h('span', { class: 'chip warn', text: '기출 변형' }) : x.kind === 'orig' ? h('span', { class: 'chip bad', text: '기출 원문' }) : null,
            h('span', { class: 'chip ' + (x.rate < 30 ? 'bad' : 'warn'), text: '정답률 ' + x.rate + '%' }),
            h('span', { style: 'flex:1 1 240px;min-width:0', text: x.stem.length > 90 ? x.stem.slice(0, 90) + '…' : x.stem })]));
        });
        listBox.appendChild(blk);
      });
      pickOut.textContent = '고른 문항 ' + rtCount() + '개';
    }
    th.addEventListener('change', load);
    // 만들기 설정
    function radio(name, val, cur, label, onpick) { var r = h('input', { type: 'radio', name: name, value: val, checked: cur === val }); r.addEventListener('change', function () { if (r.checked) onpick(val); }); return h('label', { class: 'row small' }, [r, h('span', { text: label })]); }
    var lim = h('input', { type: 'number', min: '1', max: '30', value: String(RT.limit), style: 'max-width:100px' }); lim.addEventListener('change', function () { RT.limit = Math.max(1, Math.min(30, Number(lim.value) || 30)); lim.value = String(RT.limit); });
    var tl = h('input', { type: 'number', min: '0', max: '180', value: String(RT.timeLimit), style: 'max-width:100px' }); tl.addEventListener('change', function () { RT.timeLimit = Number(tl.value) || 0; });
    var showRes = h('select', {}, [h('option', { value: 'after', text: '교수 확인 뒤 공개' }), h('option', { value: 'immediate', text: '제출하면 바로 점수·해설 공개' })]); showRes.value = RT.showResult; showRes.addEventListener('change', function () { RT.showResult = showRes.value; });
    var shuf = h('input', { type: 'checkbox', checked: RT.shuffle }); shuf.addEventListener('change', function () { RT.shuffle = shuf.checked; });
    var buildBtn = h('button', { class: 'btn accent', type: 'button', text: '다시 풀기 문항 만들기' });
    var groupsBox = h('div', { id: 'rt-groups' });
    var previewBox = h('div', { id: 'preview' });
    buildBtn.addEventListener('click', function () {
      var picks = []; Object.keys(RT.picks || {}).forEach(function (sid) { Object.keys(RT.picks[sid]).forEach(function (qid) { picks.push({ sid: sid, qid: qid }); }); });
      if (!picks.length) { Q.toast('다시 낼 문항을 하나 이상 고르세요.'); return; }
      buildBtn.disabled = true; buildBtn.textContent = '만드는 중…';
      call('retestBuild', { picks: picks, mode: RT.mode, perItem: RT.perItem, split: RT.split, limit: RT.limit, threshold: RT.threshold }).then(function (r) {
        buildBtn.disabled = false; buildBtn.textContent = '다시 풀기 문항 만들기';
        if (!r.ok) { Q.toast(r.message, 4000); return; }
        RT.groups = r.groups.map(function (g) { g.saved = null; return g; });
        draft = null; previewBox.innerHTML = '';
        drawGroups();
        if (RT.groups.length === 1) openGroup(0);
        else groupsBox.scrollIntoView({ behavior: 'smooth' });
      }).catch(function () { buildBtn.disabled = false; buildBtn.textContent = '다시 풀기 문항 만들기'; });
    });
    function drawGroups() {
      groupsBox.innerHTML = '';
      if (!RT.groups || !RT.groups.length) return;
      var card = h('div', { class: 'card' }, [h('p', { class: 'kicker', text: '3단계' }), h('h2', { text: '만든 묶음 ' + RT.groups.length + '개' }),
        h('p', { class: 'small muted', text: '묶음마다 「확인·고치기」에서 문항을 보고 바꾸거나 뺀 뒤 시험을 열거나 임시 저장하세요.' })]);
      RT.groups.forEach(function (g, i) {
        card.appendChild(h('div', { class: 'row', style: 'margin:8px 0;align-items:center' }, [
          h('b', { text: g.title }), h('span', { class: 'chip', text: g.questions.length + '문항' }),
          g.saved ? h('span', { class: 'chip ok', text: g.saved === 'open' ? '시험 열림' : '임시 저장됨' }) : null,
          h('span', { style: 'flex:1' }),
          g.saved ? null : h('button', { class: 'btn sm', type: 'button', text: '확인·고치기', onclick: function () { openGroup(i); } })]));
        (g.notes || []).forEach(function (t) { card.appendChild(h('p', { class: 'tiny muted', style: 'margin:0 0 4px 4px', text: '· ' + t })); });
      });
      groupsBox.appendChild(card);
    }
    function openGroup(i) {
      var g = RT.groups[i];
      draft = { form: { timeLimit: RT.timeLimit, showResult: RT.showResult, shuffle: RT.shuffle, excludeUsed: true, preferImportant: true }, range: null, rangeLabel: g.rangeLabel,
        questions: g.questions, shortage: [], title: g.title, retest: { threshold: RT.threshold, mode: RT.mode, sources: g.sources }, groupIdx: i };
      renderDraft(previewBox);
      previewBox.scrollIntoView({ behavior: 'smooth' });
    }
    body.appendChild(h('div', { class: 'card' }, [
      h('p', { class: 'kicker', text: '1단계' }), h('h2', { text: '정답률 낮은 문항 고르기' }),
      h('p', { class: 'small muted', text: '회기마다 제출한 학생의 문항별 정답률을 계산해 기준 미만 문항을 보여 줍니다(서술형은 교수 판정, 없으면 자동 예비 채점). 한 회기만 고르면 그 회기의 다시 풀기, 여러 회기를 고르면 따로 또는 모아서 만들 수 있습니다.' }),
      h('div', { class: 'row', style: 'align-items:center;margin:8px 0' }, [h('span', { text: '정답률 기준' }), th, h('span', { text: '% 미만' }), h('button', { class: 'btn ghost sm', type: 'button', text: '다시 찾기', onclick: load }), h('span', { style: 'flex:1' }), pickOut]),
      listBox
    ]));
    body.appendChild(h('div', { class: 'card' }, [
      h('p', { class: 'kicker', text: '2단계' }), h('h2', { text: '어떻게 다시 낼까요' }),
      h('div', { class: 'grid2' }, [
        h('div', {}, [h('p', { class: 'small', html: '<b>문항</b>' }),
          h('p', { class: 'small', text: '고른 원래 문항을 그대로 다시 냅니다. 새 문항은 넣지 않습니다.' })]),
        h('div', {}, [h('p', { class: 'small', html: '<b>묶기</b>' }),
          radio('rt-split', 'one', RT.split ? 'split' : 'one', '고른 문항을 모아서 한 회기로', function () { RT.split = false; }),
          radio('rt-split', 'split', RT.split ? 'split' : 'one', '원래 회기별로 따로', function () { RT.split = true; }),
          h('label', { class: 'field' }, [h('span', { text: '한 회기 최대 문항(1~30, 넘으면 정답률 낮은 것부터)' }), lim])])
      ]),
      h('div', { class: 'grid2', style: 'margin-top:8px' }, [
        h('label', { class: 'field' }, [h('span', { text: '시험 시간(분, 0은 제한 없음) — 시험을 연 때부터 셉니다. 늦게 들어온 학생은 남은 시간만 풉니다.' }), tl]),
        h('label', { class: 'field' }, [h('span', { text: '결과 공개' }), showRes]),
        h('label', { class: 'row' }, [shuf, h('span', { text: '학생마다 문항·보기 순서 섞기' })])
      ]),
      buildBtn
    ]));
    body.appendChild(groupsBox);
    body.appendChild(previewBox);
    if (RT.data) { drawList(); drawGroups(); if (draft && draft.retest) renderDraft(previewBox); } else load();
  }
  function renderDraft(box) {
    box.innerHTML = '';
    var d = draft;
    var card = h('div', { class: 'card' }, [
      h('p', { class: 'kicker', text: '3단계' }), h('h2', { text: '문항 확인·고치기' }),
      h('p', { class: 'small', text: d.rangeLabel })
    ]);
    if (d.shortage && d.shortage.length) {
      card.appendChild(h('div', { class: 'note warn', text: d.shortage.map(function (s) { return s.type === 'orig' ? '이 범위에는 임용 기출 원문 문항이 없어 빼고 출제했습니다' : Q.TYPE_LABEL[s.type] + ' ' + s.want + '개 중 ' + s.got + '개만 찾았습니다'; }).join(' · ') + '.' }));
    }
    d.questions.forEach(function (q, i) { card.appendChild(pqCard(q, i)); });
    var title = h('input', { type: 'text', maxlength: '80', value: d.title || defaultTitle() });
    title.addEventListener('input', function () { d.title = title.value; });
    var n = d.questions.length, lo = d.retest ? 1 : 5, hi = d.retest ? 30 : 10, bad = n < lo || n > hi;
    card.appendChild(h('label', { class: 'field' }, [h('span', { text: '시험 이름' }), title]));
    card.appendChild(h('div', { class: 'row' }, [
      h('button', { class: 'btn accent', type: 'button', text: '이대로 시험 열기', disabled: bad, onclick: function () { save('open', title.value); } }),
      h('button', { class: 'btn ghost', type: 'button', text: '임시 저장(아직 안 열기)', disabled: bad, onclick: function () { save('draft', title.value); } }),
      d.retest ? null : h('button', { class: 'btn ghost', type: 'button', text: '모두 다시 뽑기', onclick: function () { $('#tab-body .btn.accent').click(); } })
    ]));
    if (bad) card.appendChild(h('p', { class: 'note bad small', text: '지금 ' + n + '문항입니다. ' + lo + '~' + hi + '문항이어야 열 수 있습니다.' }));
    box.appendChild(card);
  }
  function defaultTitle() {
    var d = new Date(); return '의사소통장애 퀴즈 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
  }
  function save(status, title) {
    var f = draft.form;
    var rt = draft.retest, gi = draft.groupIdx;
    call('createSession', { title: title || defaultTitle(), range: draft.range, rangeLabel: draft.rangeLabel, questions: draft.questions, timeLimit: f.timeLimit, showResult: f.showResult, shuffle: f.shuffle, status: status, retest: rt || undefined }).then(function (r) {
      if (!r.ok) { Q.toast(r.message, 4000); return; }
      Q.toast(status === 'open' ? '시험을 열었습니다. 학생 화면에 바로 보입니다.' : '임시 저장했습니다.');
      if (rt) {   // 다시 풀기: 남은 묶음이 있으면 다시 풀기 탭으로
        if (RT.groups && RT.groups[gi]) RT.groups[gi].saved = status;
        draft = null;
        curTab = RT.groups && RT.groups.some(function (g) { return !g.saved; }) ? 'retest' : 'run'; frame(); return;
      }
      draft = { form: draft.form }; curTab = 'run'; frame();
    }).catch(function () { });
  }
  function pqCard(q, i) {
    var box = h('div', { class: 'pq' });
    function view() {
      box.innerHTML = '';
      box.appendChild(h('div', { class: 'row' }, [
        h('b', { text: (i + 1) + '번' }), h('span', { class: 'chip', text: Q.TYPE_LABEL[q.type] }),
        q.kind === 'imyong' ? h('span', { class: 'chip warn', text: '임용 기출 변형 ' + (q.code || '') }) : null,
        q.kind === 'orig' ? h('span', { class: 'chip bad', text: '임용 기출 원문 ' + (q.code || '') }) : null,
        q.source ? h('span', { class: 'chip', text: '근거 ' + q.source }) : null,
        Q.gradeChip(q.grade || (q.unit ? Q.gradeOf(q.unit) : null)),
        q.retestOf ? h('span', { class: 'chip ' + (q.retestOf.how === 'same' ? '' : 'ok'), text: (q.retestOf.how === 'same' ? '원래 문항' : '같은 단원 새 문항') + ' · ' + q.retestOf.title + ' ' + (q.retestOf.no || '') + '번 정답률 ' + (q.retestOf.rate == null ? '-' : q.retestOf.rate + '%') }) : null,
        h('span', { style: 'flex:1' }),
        h('button', { class: 'btn ghost sm', type: 'button', text: '다른 문항으로', onclick: replace }),
        h('button', { class: 'btn ghost sm', type: 'button', text: '고치기', onclick: edit }),
        h('button', { class: 'btn ghost sm', type: 'button', text: '빼기', onclick: function () { draft.questions.splice(i, 1); renderDraft($('#preview')); } })
      ]));
      box.appendChild(h('p', { style: 'white-space:pre-wrap;margin:10px 0', text: q.stem }));
      if (q.type === 'mc') box.appendChild(h('ol', { class: 'small', style: 'list-style:none;padding-left:0' }, q.options.map(function (o, k) {
        return h('li', { class: k === q.answer ? 'ans' : '', text: CIRC[k] + ' ' + o + (k === q.answer ? '  ← 정답' : '') });
      })));
      if (q.type === 'short') box.appendChild(h('p', { class: 'small', html: '정답(인정 답): <span class="ans">' + q.accept.map(Q.esc).join(' / ') + '</span>' }));
      if (q.type === 'essay') {
        box.appendChild(h('p', { class: 'small', html: '채점 요소: ' + q.keyPoints.map(function (k) { return Q.esc(k.point) + ' <span class="muted">[' + Q.esc((k.keywords || []).join(', ')) + ']</span>'; }).join('<br>') }));
        if (q.model) box.appendChild(h('p', { class: 'small muted', text: '모범 답안: ' + q.model }));
      }
      if (q.explain) box.appendChild(h('p', { class: 'small muted', text: '해설: ' + q.explain }));
    }
    function replace() {
      var t = q.kind === 'imyong' ? 'imyong' : q.kind === 'orig' ? 'orig' : q.type;
      var rg = draft.range || (q.unit ? { start: q.unit, end: q.unit } : null);
      if (!rg) { Q.toast('이 문항은 단원 정보가 없어 다른 문항으로 바꿀 수 없습니다. 고치거나 빼 주세요.', 4000); return; }
      var keep = q.retestOf;
      call('regenOne', { range: rg, type: t, excludeIds: draft.questions.map(function (x) { return x.bankId; }), excludeUsed: draft.form.excludeUsed, preferImportant: draft.form.preferImportant !== false }).then(function (r) {
        if (!r.ok) { Q.toast(r.message); return; }
        draft.questions[i] = r.question; if (keep) draft.questions[i].retestOf = Object.assign({}, keep, { how: 'replaced' }); renderDraft($('#preview'));
      }).catch(function () { });
    }
    function edit() {
      box.innerHTML = '';
      var stem = h('textarea', {}); stem.value = q.stem;
      box.appendChild(h('label', { class: 'field' }, [h('span', { text: '발문' }), stem]));
      var optIns = [], radios = [];
      if (q.type === 'mc') {
        q.options.forEach(function (o, k) {
          var r = h('input', { type: 'radio', name: 'ans' + i, checked: k === q.answer, 'aria-label': (k + 1) + '번을 정답으로' });
          var t = h('input', { type: 'text', value: o }); optIns.push(t); radios.push(r);
          box.appendChild(h('div', { class: 'row', style: 'margin:6px 0;flex-wrap:nowrap' }, [r, h('b', { text: CIRC[k] }), t]));
        });
        box.appendChild(h('p', { class: 'tiny muted', text: '동그라미를 누른 보기가 정답입니다.' }));
      }
      var acc = null, kp = null, model = null;
      if (q.type === 'short') { acc = h('input', { type: 'text', value: q.accept.join(' / ') }); box.appendChild(h('label', { class: 'field' }, [h('span', { text: '인정 답(/로 구분)' }), acc])); }
      if (q.type === 'essay') {
        kp = h('textarea', {}); kp.value = q.keyPoints.map(function (k) { return k.point + ' | ' + (k.keywords || []).join(', ') + ' | ' + (k.pts || 1); }).join('\n');
        box.appendChild(h('label', { class: 'field' }, [h('span', { text: '채점 요소(한 줄에 하나: 요소 | 핵심어, 핵심어 | 배점)' }), kp]));
        model = h('textarea', {}); model.value = q.model || '';
        box.appendChild(h('label', { class: 'field' }, [h('span', { text: '모범 답안' }), model]));
      }
      var ex = h('textarea', {}); ex.value = q.explain || '';
      box.appendChild(h('label', { class: 'field' }, [h('span', { text: '해설' }), ex]));
      box.appendChild(h('div', { class: 'row' }, [
        h('button', { class: 'btn sm', type: 'button', text: '고친 내용 적용', onclick: function () {
          q.stem = stem.value.trim();
          if (q.type === 'mc') { q.options = optIns.map(function (t) { return t.value.trim(); }); q.answer = radios.findIndex(function (r) { return r.checked; }); }
          if (acc) q.accept = acc.value.split('/').map(function (s) { return s.trim(); }).filter(Boolean);
          if (kp) q.keyPoints = kp.value.split('\n').map(function (l) { var p = l.split('|'); return { point: (p[0] || '').trim(), keywords: (p[1] || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean), pts: Number(p[2]) || 1 }; }).filter(function (k) { return k.point; });
          if (model) q.model = model.value.trim();
          q.explain = ex.value.trim(); q.edited = true; view();
        } }),
        h('button', { class: 'btn ghost sm', type: 'button', text: '취소', onclick: view })
      ]));
    }
    view();
    return box;
  }

  /* ---------- 응시 현황·채점 ---------- */
  var openSid = null;
  function tabRun(body) {
    var list = h('div', { class: 'card' }, [h('h2', { text: '시험 회기' }), h('p', { class: 'muted' }, [h('span', { class: 'spinner' }), ' 불러오는 중…'])]);
    var detail = h('div', { id: 'detail' });
    body.appendChild(list); body.appendChild(detail);
    function loadList() {
      call('listSessions').then(function (r) {
        if (!r.ok) return;
        list.innerHTML = ''; list.appendChild(h('div', { class: 'row between' }, [h('h2', { text: '시험 회기' }), h('button', { class: 'btn ghost sm', text: '새로고침', onclick: loadList })]));
        if (!r.sessions.length) { list.appendChild(h('p', { class: 'muted', text: '아직 만든 시험이 없습니다. 「출제」 탭에서 만드세요.' })); return; }
        var tb = h('tbody');
        r.sessions.forEach(function (s) {
          var stChip = s.status === 'open' ? h('span', { class: 'chip ok', text: '응시 중' }) : s.status === 'draft' ? h('span', { class: 'chip', text: '임시 저장' }) : h('span', { class: 'chip', text: '마감' });
          tb.appendChild(h('tr', {}, [
            h('td', {}, [h('b', { text: s.title }), h('div', { class: 'tiny muted', text: s.rangeLabel })]),
            h('td', {}, [stChip]),
            h('td', {}, [h('span', { text: s.n + '문항' + (s.timeLimit ? ' · ' + s.timeLimit + '분' + (s.status === 'open' && s.endsAt ? ' (마감 ' + Q.fmtTime(s.endsAt).slice(0, 5) + ')' : '') : '') }),
              s.status === 'open' && s.timeLimit && s.endsAt ? h('div', {}, [h('span', { class: 'chip acc', 'data-ends': String(s.endsAt), 'data-pre': '남은 시간 ', text: '남은 시간 ' + leftText(s.endsAt) })]) : null]),
            h('td', { html: '제출 ' + s.nDone + ' · 응시 중 ' + s.nInProgress + (s.nTerminated ? ' · <span class="chip bad">이탈 종료 ' + s.nTerminated + '</span>' : '') + (s.nPending ? ' · <span class="chip warn">서술형 채점 ' + s.nPending + '</span>' : '') }),
            h('td', { text: s.avg == null ? '-' : String(s.avg) }),
            h('td', {}, [h('button', { class: 'btn sm', text: '열어 보기', onclick: function () { openSid = s.id; loadDetail(); } })])
          ]));
        });
        list.appendChild(h('div', { class: 'table-wrap' }, [h('table', {}, [h('thead', {}, [h('tr', {}, ['시험', '상태', '구성', '응시', '평균', ''].map(function (t) { return h('th', { text: t }); }))]), tb])]));
      }).catch(function () { });
    }
    function loadDetail() {
      if (!openSid) return;
      call('sessionDetail', { id: openSid }).then(function (r) { if (r.ok) renderDetail(detail, r, loadDetail, loadList); }).catch(function () { });
    }
    loadList(); if (openSid) loadDetail();
    pollT = setInterval(function () { if (document.visibilityState === 'visible' && openSid && !detail.querySelector('.editing')) loadDetail(); }, 15000);
  }
  // 2.3.4: 남은 시간 표시(data-ends 요소를 1초마다 고침). 서버 시각과의 차이(SKEW)를 반영한다.
  var SKEW = 0;
  function leftText(ends) {
    var ms = ends - (Date.now() + SKEW);
    if (ms <= 0) return '시간 종료';
    var t = Math.ceil(ms / 1000), hh = Math.floor(t / 3600), mm = Math.floor((t % 3600) / 60), ss = t % 60;
    return (hh ? hh + ':' + String(mm).padStart(2, '0') : String(mm)) + ':' + String(ss).padStart(2, '0');
  }
  function tickLeft() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-ends]'), function (el) {
      var ends = Number(el.getAttribute('data-ends')), txt = leftText(ends), ms = ends - (Date.now() + SKEW);
      el.textContent = (el.getAttribute('data-pre') || '') + txt;
      el.classList.toggle('warn', ms > 0 && ms <= 180000); el.classList.toggle('bad', ms <= 0);
    });
  }
  setInterval(tickLeft, 1000);
  function scoreOf(a) { return a.score == null ? '-' : a.score; }
  function renderDetail(box, r, reload, reloadList) {
    var s = r.session, at = r.attempts.sort(function (a, b) { return a.no < b.no ? -1 : 1; });
    box.innerHTML = '';
    var card = h('div', { class: 'card' });
    card.appendChild(h('div', { class: 'row between' }, [
      h('div', {}, [h('p', { class: 'kicker', text: s.status === 'open' ? '응시 중 · 15초마다 새로 고침' : s.status === 'draft' ? '임시 저장' : '마감' }), h('h2', { text: s.title }), h('p', { class: 'small muted', text: s.rangeLabel }), (function () {
        if (r.serverNow) SKEW = r.serverNow - Date.now();
        if (s.status !== 'open' || !s.timeLimit || !s.openedAt) return null;
        var ends = s.openedAt + s.timeLimit * 60000;
        return h('p', { class: 'left-big', 'aria-live': 'off' }, [h('span', { class: 'small', text: '남은 시간 ' }), h('b', { class: 'left-num', 'data-ends': String(ends), text: leftText(ends) }), h('span', { class: 'small muted', text: '  · 마감 ' + Q.fmtTime(ends).slice(0, 5) + ' (연 때 ' + Q.fmtTime(s.openedAt).slice(0, 5) + ' + ' + s.timeLimit + '분)' })]);
      })(), (function () {
        var ru = s.retakeUntil || {}, ks = Object.keys(ru).filter(function (k) { return ru[k] > Date.now() - 3600000; });
        return ks.length ? h('p', { class: 'small', text: '재응시 허용: ' + ks.map(function (k) { var d = new Date(ru[k]); return k + ' 마감 ' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + Q.fmtTime(ru[k]).slice(0, 5) + (ru[k] < Date.now() ? '(지남)' : ''); }).join(', ') }) : null;
      })()]),
      h('div', { class: 'row' }, [
        s.status !== 'open' ? h('button', { class: 'btn accent sm', text: '응시 열기', onclick: function () { upd({ status: 'open' }); } }) : h('button', { class: 'btn sm', text: '응시 마감', onclick: function () { Q.confirmBox('응시를 마감할까요?', '<p>응시 중인 학생은 더 이상 들어올 수 없고, 이미 연 학생은 제출만 할 수 있습니다.</p>', '마감').then(function (ok) { if (ok) upd({ status: 'closed' }); }); } }),
        h('button', { class: 'btn ghost sm', text: s.released ? '결과 비공개로' : '결과 공개', onclick: function () { upd({ released: !s.released }); } }),
        h('button', { class: 'btn accent sm', text: '제출 마무리·일괄 채점', onclick: function () {
          var stuck = at.filter(function (a) { return a.status === 'in_progress' && !a.queued; }), qd = at.filter(function (a) { return a.queued; });
          Q.confirmBox('제출 마무리와 일괄 채점', (stuck.length ? '<p>응시 중으로 남은 <b>' + stuck.length + '명</b>(' + stuck.map(function (a) { return Q.esc(a.name) + ' ' + Q.esc(a.no); }).join(', ') + ')을 마지막으로 저장된 답으로 제출 처리합니다.</p>' : '<p>응시 중으로 남은 학생이 없습니다.</p>') + (qd.length ? '<p>제출이 접수되어 채점을 기다리는 ' + qd.length + '명은 학생이 제출한 시각으로 채점합니다.</p>' : '') +
            '<p>모든 학생 점수를 지금 문항·정답 기준으로 다시 채점해 저장합니다. 교수님이 확정한 서술형 점수는 그대로 둡니다.</p>' + (s.status === 'open' && stuck.length ? '<p class="note warn">아직 응시 중인 학생이 있다면 그 학생의 시험도 끝납니다. 먼저 「응시 마감」을 권합니다.</p>' : ''), '실행').then(function (ok) {
            if (!ok) return;
            call('finalizeSession', { id: s.id }).then(function (x) {
              if (!x.ok) { Q.toast(x.message, 4000); return; }
              Q.toast('제출 마무리 ' + x.finalized.length + '명, 접수분 채점 ' + (x.queuedGraded || 0) + '명, 점수 고침 ' + x.regraded + '건' + (x.reclassified ? ', 초점 이탈 미집계로 옮김 ' + x.reclassified + '명' : '') + '을 저장했습니다.', 4500);
              reload(); reloadList();
            }).catch(function () { });
          });
        } }),
        h('button', { class: 'btn ghost sm', text: '출제 문항 보기', onclick: function () { questionsView(s, at); } }),
        h('button', { class: 'btn ghost sm', text: 'CSV 내려받기', onclick: function () { csv(s, at); } }),
        h('button', { class: 'btn danger sm', text: '회기 삭제', onclick: function () { Q.confirmBox('회기를 지울까요?', '<p>이 회기의 문항과 학생 응시 기록 ' + at.length + '건이 모두 지워집니다. 되돌릴 수 없습니다.</p>', '삭제').then(function (ok) { if (ok) call('deleteSession', { id: s.id }).then(function () { openSid = null; box.innerHTML = ''; reloadList(); }); }); } })
      ])
    ]));
    function upd(patch) { call('updateSession', { id: s.id, patch: patch }).then(function (x) { if (!x.ok) Q.toast(x.message); reload(); reloadList(); }).catch(function () { }); }
    var done = at.filter(function (a) { return a.status !== 'in_progress'; });
    var sc = done.map(function (a) { return a.status === 'terminated' ? 0 : a.score; });
    var avg = sc.length ? Math.round(sc.reduce(function (t, x) { return t + x; }, 0) / sc.length * 10) / 10 : '-';
    card.appendChild(h('div', { class: 'stat', style: 'margin:12px 0' }, [
      h('div', {}, [h('b', { text: String(at.length) }), h('span', { text: '입장' })]),
      h('div', {}, [h('b', { text: String(done.length) }), h('span', { text: '제출·종료' })]),
      h('div', {}, [h('b', { text: String(at.filter(function (a) { return a.violations.length; }).length) }), h('span', { text: '이탈 기록 있음' })]),
      h('div', {}, [h('b', { text: String(avg) }), h('span', { text: '평균(100점)' })])
    ]));
    var tb = h('tbody');
    at.forEach(function (a) {
      var st = a.queued ? h('span', { class: 'chip warn', text: '제출 접수(채점 대기)' }) : a.status === 'in_progress' ? h('span', { class: 'chip acc', text: '응시 중 ' + a.answered + '/' + s.questions.length }) : a.status === 'terminated' ? h('span', { class: 'chip bad', text: '이탈 종료(0점)' }) : h('span', { class: 'chip ok', text: a.endReason === 'timeout' || a.endReason === 'auto' ? '시간 종료 제출' : a.endReason === 'admin_finalize' ? '교수 제출 처리' : '제출' });
      var vio = a.violations.length ? a.violations.map(function (v) { return Q.fmtTime(v.at) + ' ' + (Q.KIND_LABEL[v.kind] || v.kind); }).join('\n') : '';
      tb.appendChild(h('tr', {}, [
        h('td', { text: a.no }), h('td', { text: a.name }), h('td', {}, [st]),
        h('td', { style: 'white-space:pre-line', html: (a.violations.length ? '<b style="color:' + css('--bad') + '">' + a.violations.length + '회</b><div class="tiny muted">' + Q.esc(vio) + '</div>' : '<span class="muted">없음</span>') + noteHtml(a) }),
        h('td', { html: '<b>' + scoreOf(a) + '</b>' + (a.pending && a.status === 'submitted' ? ' <span class="chip warn">서술 채점</span>' : '') }),
        h('td', { class: 'tiny muted', text: Q.fmtDate(a.startedAt) + (a.submittedAt ? ' → ' + Q.fmtTime(a.submittedAt) : '') + '\n' + (a.device || '') }),
        h('td', {}, [h('button', { class: 'btn ghost sm', text: '답안', onclick: function () { sheet(s, a, reload); } })])
      ]));
    });
    card.appendChild(h('div', { class: 'table-wrap' }, [h('table', {}, [h('thead', {}, [h('tr', {}, ['학번', '이름', '상태', '화면 이탈', '점수', '시각·기기', ''].map(function (t) { return h('th', { text: t }); }))]), tb])]));
    if (!at.length) card.appendChild(h('p', { class: 'muted', text: '아직 입장한 학생이 없습니다.' }));
    card.appendChild(h('p', { class: 'tiny muted', style: 'margin-top:8px', text: '화면 이탈: 다른 화면으로 전환(앱·탭 바꿈, 화면 꺼짐) / 다른 창 선택(2초 넘게) / 앱 종료 후 다시 입장. 1회 경고, 2회 즉시 종료·0점.' }));
    box.appendChild(card);
    box.appendChild(sheetHost);
  }
  var sheetHost = h('div', { id: 'sheet' });
  // 이 회기에 낸 문항을 정답·채점 기준·해설·정답률과 함께 다시 보기(인쇄 가능)
  function questionsView(s, at) {
    sheetHost.innerHTML = '';
    var done = at.filter(function (a) { return a.status === 'submitted'; });
    var card = h('div', { class: 'card editing' });
    card.appendChild(h('div', { class: 'row between' }, [h('div', {}, [h('p', { class: 'kicker', text: '출제 문항 다시 보기' }), h('h2', { text: s.title }), h('p', { class: 'small muted', text: s.rangeLabel + ' · ' + s.questions.length + '문항 · 만든 때 ' + Q.fmtDate(s.createdAt) })]),
      h('div', { class: 'row' }, [h('button', { class: 'btn ghost sm', text: '인쇄', onclick: function () { window.print(); } }), h('button', { class: 'btn ghost sm', text: '닫기', onclick: function () { sheetHost.innerHTML = ''; } })])]));
    s.questions.forEach(function (q, i) {
      var n = 0, sum = 0; done.forEach(function (a) { var g = a.items[q.qid]; if (g) { n++; sum += g.frac; } });
      var blk = h('div', { class: 'review-item' });
      blk.appendChild(h('div', { class: 'row' }, [h('b', { text: (i + 1) + '번' }), h('span', { class: 'chip', text: Q.TYPE_LABEL[q.type] }),
        q.kind === 'imyong' ? h('span', { class: 'chip warn', text: '임용 기출 변형 ' + (q.code || '') }) : null,
        q.kind === 'orig' ? h('span', { class: 'chip bad', text: '임용 기출 원문 ' + (q.code || '') }) : null,
        Q.gradeChip(q.grade), q.source ? h('span', { class: 'chip', text: '근거 ' + q.source }) : null, q.edited ? h('span', { class: 'chip', text: '교수 수정' }) : null,
        h('span', { class: 'small muted', text: n ? '정답률 ' + Math.round(sum / n * 100) + '% (' + n + '명)' : '응시 전' })]));
      blk.appendChild(h('p', { style: 'white-space:pre-wrap', text: q.stem }));
      if (q.type === 'mc') blk.appendChild(h('ol', { class: 'small', style: 'list-style:none;padding-left:0' }, q.options.map(function (o, k) { return h('li', { style: k === q.answer ? 'color:var(--ok);font-weight:700' : '', text: CIRC[k] + ' ' + o + (k === q.answer ? '  ← 정답' : '') }); })));
      if (q.type === 'short') blk.appendChild(h('p', { class: 'small', html: '정답(인정 답): <b style="color:var(--ok)">' + q.accept.map(Q.esc).join(' / ') + '</b>' }));
      if (q.type === 'essay') {
        blk.appendChild(h('p', { class: 'small', html: '채점 요소: ' + q.keyPoints.map(function (k) { return Q.esc(k.point) + ' (' + (k.pts || 1) + '점)'; }).join(' / ') }));
        if (q.model) blk.appendChild(h('p', { class: 'small', style: 'white-space:pre-wrap', text: (q.kind === 'orig' ? '공식 정답: ' : '모범 답안: ') + q.model }));
      }
      if (q.explain) blk.appendChild(h('p', { class: 'small muted', text: '해설: ' + q.explain }));
      card.appendChild(blk);
    });
    sheetHost.appendChild(card);
    card.scrollIntoView({ behavior: 'smooth' });
  }
  // 재응시 허용: 기록을 지우고 이 학생만의 마감 시각을 따로 정한다(마감 뒤에는 들어올 수 없음)
  function retakeBox(s, a, reload) {
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    function hm(t) { var d = new Date(t); return p2(d.getMonth() + 1) + '/' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()); }
    function loc(t) { var d = new Date(t); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + 'T' + p2(d.getHours()) + ':' + p2(d.getMinutes()); }
    var def = loc(Date.now() + Math.max(5, s.timeLimit || 15) * 60000);
    Q.modal({ title: '재응시 허용', html: '<p>' + Q.esc(a.name) + ' 학생의 이 회기 답안·점수·이탈 기록이 지워지고 처음부터 다시 볼 수 있습니다.</p>' +
      '<label class="field"><span>이 학생의 재응시 마감 날짜·시각</span><input type="datetime-local" id="rt-until" value="' + def + '" style="max-width:240px"></label>' +
      '<p class="tiny muted">마감 시각이 지나면 적은 답까지 자동 제출되고, 그 뒤에는 들어올 수 없습니다. 마감한 회기라도 이 학생 화면에는 마감 시각까지 보입니다. 기본값은 지금부터 시험 시간만큼입니다.</p>' +
      '<p class="tiny" id="rt-msg" style="color:var(--bad)"></p>',
      buttons: [{ label: '취소' }, { label: '지우고 재응시 허용', primary: true, onClick: function () {
        var v = (document.getElementById('rt-until') || {}).value || '', m = v.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/), msg = document.getElementById('rt-msg');
        if (!m) { msg.textContent = '마감 날짜와 시각을 넣어 주세요.'; return false; }
        var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), 0, 0);
        if (d.getTime() <= Date.now() + 60000) { msg.textContent = '마감 시각은 지금보다 뒤여야 합니다.'; return false; }
        if (d.getTime() > Date.now() + 7 * 86400000) { msg.textContent = '마감 시각은 7일 안으로 정해 주세요.'; return false; }
        call('resetAttempt', { sid: s.id, studentNo: a.no, until: d.getTime() }).then(function (r) {
          if (!r.ok) { Q.toast(r.message, 4000); return; }
          Q.toast(a.name + ' 재응시 허용 · 마감 ' + hm(d.getTime())); sheetHost.innerHTML = ''; reload();
        });
      } }] });
  }
  function sheet(s, a, reload) {
    sheetHost.innerHTML = '';
    var card = h('div', { class: 'card editing' });
    card.appendChild(h('div', { class: 'row between' }, [
      h('h2', { text: a.name + ' (' + a.no + ') 답안' }),
      h('div', { class: 'row' }, [
        a.violations.length ? h('button', { class: 'btn ghost sm', text: '이탈 1회 취소', onclick: function () { Q.confirmBox('이탈 기록 1회를 취소할까요?', '<p>가장 최근 기록을 취소합니다. 이탈로 종료된 학생이면 응시 중 상태로 돌아가 이어서 풀 수 있습니다.</p>', '취소 처리').then(function (ok) { if (ok) call('forgive', { sid: s.id, studentNo: a.no }).then(function () { sheetHost.innerHTML = ''; reload(); }); }); } }) : null,
        a.status === 'in_progress' ? h('button', { class: 'btn sm', text: a.queued ? '접수된 제출 채점' : '제출 처리(저장된 답으로)', onclick: function () { call('finalizeSession', { id: s.id, studentNo: a.no }).then(function (x) { if (!x.ok) { Q.toast(x.message); return; } Q.toast(a.name + ' 제출 처리 · ' + (x.finalized[0] ? x.finalized[0].score + '점' : '')); sheetHost.innerHTML = ''; reload(); }).catch(function () { }); } }) : null,
        h('button', { class: 'btn danger sm', text: '재응시 허용(기록 지움)', onclick: function () { retakeBox(s, a, reload); } }),
        h('button', { class: 'btn ghost sm', text: '닫기', onclick: function () { sheetHost.innerHTML = ''; } })
      ])
    ]));
    if (a.status === 'terminated') card.appendChild(h('div', { class: 'note bad', text: '화면 이탈 ' + a.violations.length + '회로 종료되어 0점입니다. 아래 점수는 참고용입니다.' }));
    s.questions.forEach(function (q, i) {
      var v = a.answers[q.qid], g = a.items[q.qid] || { frac: 0 }, man = a.manual[q.qid];
      var blk = h('div', { class: 'review-item' });
      var mk = g.frac >= 1 ? ['ok', '맞음'] : g.frac > 0 ? ['part', Math.round(g.frac * 100) + '%'] : ['bad', '틀림'];
      blk.appendChild(h('div', { class: 'row' }, [h('b', { text: (i + 1) + '번' }), h('span', { class: 'chip', text: Q.TYPE_LABEL[q.type] }), h('span', { class: 'mark ' + mk[0], text: mk[1] + (g.manual ? ' (교수 판정)' : g.provisional ? ' (자동 예비)' : '') })]));
      blk.appendChild(h('p', { class: 'small', style: 'white-space:pre-wrap', text: q.stem }));
      if (q.type === 'mc') blk.appendChild(h('p', { class: 'small', html: '학생 답: ' + (typeof v === 'number' ? CIRC[v] + ' ' + Q.esc(q.options[v]) : '<span class="muted">없음</span>') + ' · 정답 ' + CIRC[q.answer] }));
      else blk.appendChild(h('p', { class: 'small', style: 'white-space:pre-wrap', html: '학생 답: ' + (v ? Q.esc(v) : '<span class="muted">없음</span>') + (q.type === 'short' ? ' · 인정 답 ' + q.accept.map(Q.esc).join(' / ') : '') }));
      var row = h('div', { class: 'row' });
      if (q.type === 'essay') {
        var boxes = q.keyPoints.map(function (k, j) {
          var auto = (g.hits || []).indexOf(j) >= 0;
          var c = h('input', { type: 'checkbox', checked: man != null ? false : auto });
          row.appendChild(h('label', { class: 'row small', style: 'width:100%' }, [c, h('span', { text: k.point + ' (' + (k.pts || 1) + '점)' })]));
          return { c: c, pts: Number(k.pts) || 1 };
        });
        row.appendChild(h('button', { class: 'btn sm', text: '이 채점으로 확정', onclick: function () {
          var tot = 0, got = 0; boxes.forEach(function (b) { tot += b.pts; if (b.c.checked) got += b.pts; });
          setM(s, a, q.qid, tot ? got / tot : 0, reload);
        } }));
        if (man != null) row.appendChild(h('span', { class: 'small muted', text: '확정 ' + Math.round(man * 100) + '%' }));
      } else {
        row.appendChild(h('button', { class: 'btn ghost sm', text: '정답 인정', onclick: function () { setM(s, a, q.qid, 1, reload); } }));
        row.appendChild(h('button', { class: 'btn ghost sm', text: '오답 처리', onclick: function () { setM(s, a, q.qid, 0, reload); } }));
      }
      if (man != null) row.appendChild(h('button', { class: 'btn ghost sm', text: '자동 채점으로 되돌리기', onclick: function () { setM(s, a, q.qid, null, reload); } }));
      blk.appendChild(row);
      card.appendChild(blk);
    });
    sheetHost.appendChild(card);
    card.scrollIntoView({ behavior: 'smooth' });
  }
  function setM(s, a, qid, val, reload) {
    call('setManual', { sid: s.id, studentNo: a.no, qid: qid, value: val }).then(function (r) {
      if (!r.ok) { Q.toast(r.message); return; }
      Q.toast('반영했습니다. 점수 ' + r.attempt.score);
      sheet(s, r.attempt, reload); reload();
    }).catch(function () { });
  }
  function csv(s, at) {
    var head = ['학번', '이름', '상태', '점수', '이탈 횟수', '이탈 기록', '입장', '제출'].concat(s.questions.map(function (q, i) { return (i + 1) + '번(' + Q.TYPE_LABEL[q.type] + ')'; }));
    var rows = at.map(function (a) {
      return [a.no, a.name, a.status === 'terminated' ? '이탈 종료' : a.status === 'in_progress' ? '응시 중' : '제출', a.score == null ? '' : a.score, a.violations.length,
        a.violations.map(function (v) { return Q.fmtTime(v.at) + ' ' + (Q.KIND_LABEL[v.kind] || v.kind); }).concat((a.notes || []).map(function (n) { return Q.fmtTime(n.at) + ' 초점 이탈(미집계)' + (n.dur != null ? ' ' + Math.round(n.dur / 1000) + '초' : ''); })).join('; '), Q.fmtDate(a.startedAt), a.submittedAt ? Q.fmtDate(a.submittedAt) : '']
        .concat(s.questions.map(function (q) { var g = a.items[q.qid]; return g ? Math.round(g.frac * 100) / 100 : ''; }));
    });
    var txt = '﻿' + [head].concat(rows).map(function (r) { return r.map(function (c) { c = String(c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(','); }).join('\r\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' }));
    a.download = s.title.replace(/[\\/:*?"<>|]/g, '_') + '_결과.csv'; document.body.appendChild(a); a.click(); a.remove();
  }

  /* ---------- 성적 그래프 ---------- */
  // 점수 변화 요약: 정규 회기 점수 배열 → 첫·최근·변화·평균·추세(회기당 기울기, 최소제곱)
  function trendOf(v) {
    var pts = v.map(function (y, i) { return y == null ? null : [i, y]; }).filter(Boolean);
    if (!pts.length) return null;
    var n = pts.length, mx = pts.reduce(function (t, p) { return t + p[0]; }, 0) / n, my = pts.reduce(function (t, p) { return t + p[1]; }, 0) / n;
    var sxx = pts.reduce(function (t, p) { return t + (p[0] - mx) * (p[0] - mx); }, 0), sxy = pts.reduce(function (t, p) { return t + (p[0] - mx) * (p[1] - my); }, 0);
    return { n: n, first: pts[0][1], last: pts[n - 1][1], change: Math.round((pts[n - 1][1] - pts[0][1]) * 10) / 10, mean: Math.round(my * 10) / 10, slope: n > 1 && sxx ? Math.round(sxy / sxx * 10) / 10 : null };
  }
  function signed(x) { return x == null ? '-' : (x > 0 ? '+' : '') + x; }
  function tabGrade(body) {
    body.appendChild(h('p', { class: 'muted' }, [h('span', { class: 'spinner' }), ' 불러오는 중…']));
    call('gradebook').then(function (r) {
      body.innerHTML = ''; if (!r.ok) return;
      call('dupCandidates').then(function (d) {   // 학번을 잘못 쓴 학생이 있으면 성적이 둘로 나뉘어 보인다 → 알림
        if (d.ok && d.groups.length && body.isConnected) body.insertBefore(h('div', { class: 'note warn', style: 'margin-bottom:12px' }, [h('span', { text: '같은 학생으로 보이는 학번 ' + d.groups.length + '건이 있어 성적이 나뉘어 보일 수 있습니다. ' }),
          h('button', { class: 'btn sm', type: 'button', text: '학번 합치기로', onclick: function () { curTab = 'set'; frame(); } })]), body.firstChild);
      }).catch(function () { });
      if (!r.sessions.length) { body.appendChild(h('div', { class: 'card' }, [h('p', { class: 'muted', text: '연 시험이 아직 없습니다.' })])); return; }
      var acc = css('--accent'), mut = css('--muted'), line = css('--line'), ink = css('--ink'), ok = css('--ok'), warn = css('--warn') || '#b7791f', bad = css('--bad');
      var axis = { ticks: { color: mut }, grid: { color: line } };
      var S = r.sessions, reg = S.filter(function (s) { return !s.retest; }), rts = S.filter(function (s) { return s.retest; });
      var label = function (s) { return (s.retest ? '[다시] ' : '') + s.title; };
      var only = function (pred, f) { return S.map(function (s) { return pred(s) ? f(s) : null; }); };
      var isReg = function (s) { return !s.retest; }, isRt = function (s) { return !!s.retest; };
      var yAxis = Object.assign({ min: 0, max: 100 }, axis), xAxis = { ticks: { color: mut, autoSkip: false, maxRotation: 50 }, grid: { display: false } };
      // 1) 회기별 평균: 정규 회기와 다시 풀기 회기를 따로
      var c1 = h('canvas', { role: 'img', 'aria-label': '회기별 평균 점수 꺾은선 그래프(정규 회기와 다시 풀기 구분)' });
      body.appendChild(h('div', { class: 'card' }, [h('h2', { text: '회기별 평균 점수' }),
        h('p', { class: 'small muted', text: '정규 회기는 선, 다시 풀기 회기는 주황 점으로 따로 표시합니다. 정규 회기 ' + reg.length + '회, 다시 풀기 ' + rts.length + '회.' }),
        h('div', { class: 'chart-box' }, [c1])]));
      charts.push(new Chart(c1, { type: 'line', data: { labels: S.map(label), datasets: [
        { label: '정규 회기 평균', data: only(isReg, function (s) { return s.avg; }), borderColor: acc, backgroundColor: acc, borderWidth: 3, pointRadius: 5, tension: .2, spanGaps: true },
        { label: '다시 풀기 평균', data: only(isRt, function (s) { return s.avg; }), borderColor: warn, backgroundColor: warn, showLine: false, pointRadius: 7, pointStyle: 'rectRot' },
        { label: '정규 최고', data: only(isReg, function (s) { return s.scores.length ? Math.max.apply(null, s.scores) : null; }), borderColor: ok, backgroundColor: ok, borderDash: [4, 4], pointRadius: 2, spanGaps: true },
        { label: '정규 최저', data: only(isReg, function (s) { return s.scores.length ? Math.min.apply(null, s.scores) : null; }), borderColor: mut, backgroundColor: mut, borderDash: [4, 4], pointRadius: 2, spanGaps: true }
      ] }, options: { maintainAspectRatio: false, scales: { y: yAxis, x: xAxis }, plugins: { legend: { labels: { color: ink } } } } }));
      // 2) 다시 풀기 효과: 같은 문항(원래 문항·같은 단원 새 문항)의 원래 정답률 → 다시 풀기 정답률
      if (rts.length) {
        var rsel = h('select', {}, rts.map(function (s) { return h('option', { value: s.id, text: s.title }); }).reverse());
        var c5 = h('canvas', { role: 'img', 'aria-label': '다시 풀기 효과: 학생별 원래 정답률과 다시 풀기 정답률 막대그래프' });
        var rinfo = h('div', { class: 'small' });
        body.appendChild(h('div', { class: 'card' }, [h('div', { class: 'row between' }, [h('h2', { text: '다시 풀기 효과' }), h('div', { style: 'min-width:220px' }, [rsel])]),
          h('p', { class: 'small muted', text: '다시 풀기 회기의 각 문항을 원래 회기의 그 문항과 짝지어, 같은 학생이 원래 회기에서 얻은 정답률과 다시 풀기에서 얻은 정답률을 비교합니다(두 회기를 모두 본 학생만).' }),
          rinfo, h('div', { class: 'chart-box' }, [c5])]));
        var ch5 = null;
        var draw5 = function () {
          var s = rts.filter(function (x) { return x.id === rsel.value; })[0];
          var rows = r.students.filter(function (st) { return st.cmp && st.cmp[s.id]; }).map(function (st) { return { st: st, c: st.cmp[s.id] }; })
            .sort(function (a2, b2) { return (b2.c.after - b2.c.before) - (a2.c.after - a2.c.before); });
          var up = rows.filter(function (x) { return x.c.after > x.c.before; }).length, down = rows.filter(function (x) { return x.c.after < x.c.before; }).length;
          rinfo.innerHTML = '';
          rinfo.appendChild(h('p', {}, [h('span', { text: '원래 회기: ' + (s.retest.sources || []).map(function (x) { return x.title; }).join(', ') + ' · 기준 ' + (s.retest.threshold || 50) + '% 미만 · 응시 ' + s.scores.length + '명 · 평균 ' + (s.avg == null ? '-' : s.avg) + '점' })]));
          rinfo.appendChild(h('p', { html: s.compare ? '같은 문항 정답률(비교 가능 ' + s.compare.n + '명): <b>' + s.compare.before + '%</b> → <b>' + s.compare.after + '%</b> (' + signed(Math.round((s.compare.after - s.compare.before) * 10) / 10) + '%p) · 오른 학생 ' + up + '명, 그대로 ' + (rows.length - up - down) + '명, 내린 학생 ' + down + '명' : '<span class="muted">두 회기를 모두 본 학생이 없어 비교할 수 없습니다.</span>' }));
          if (ch5) ch5.destroy();
          ch5 = new Chart(c5, { type: 'bar', data: { labels: rows.map(function (x) { return x.st.name; }), datasets: [
            { label: '원래 회기 정답률(%)', data: rows.map(function (x) { return x.c.before; }), backgroundColor: mut, borderRadius: 3 },
            { label: '다시 풀기 정답률(%)', data: rows.map(function (x) { return x.c.after; }), backgroundColor: warn, borderRadius: 3 }
          ] }, options: { maintainAspectRatio: false, scales: { y: yAxis, x: { ticks: { color: mut, autoSkip: false, maxRotation: 60 }, grid: { display: false } } }, plugins: { legend: { labels: { color: ink } } } } });
          charts.push(ch5);
        };
        rsel.addEventListener('change', draw5); draw5();
      }
      // 3) 회기 선택: 점수 분포와 문항별 정답률
      var sel = h('select', {}, S.map(function (s) { return h('option', { value: s.id, text: label(s) }); }).reverse());
      var c2 = h('canvas', { role: 'img', 'aria-label': '점수 분포 막대그래프' }), c3 = h('canvas', { role: 'img', 'aria-label': '문항별 정답률 막대그래프' });
      var info = h('p', { class: 'small muted' });
      body.appendChild(h('div', { class: 'card' }, [h('div', { class: 'row between' }, [h('h2', { text: '회기별 점수 분포 · 문항별 정답률' }), h('div', { style: 'min-width:220px' }, [sel])]), info,
        h('div', { class: 'grid2' }, [h('div', { class: 'chart-box' }, [c2]), h('div', { class: 'chart-box' }, [c3])])]));
      var ch2 = null, ch3 = null;
      function draw() {
        var s = S.filter(function (x) { return x.id === sel.value; })[0];
        var bins = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        s.scores.forEach(function (v) { bins[Math.min(9, Math.floor(v / 10))]++; });
        info.textContent = (s.retest ? '다시 풀기 회기 · ' : '') + '응시 ' + s.scores.length + '명 · 평균 ' + (s.avg == null ? '-' : s.avg) + '점';
        if (ch2) ch2.destroy(); if (ch3) ch3.destroy();
        var col = s.retest ? warn : acc;
        ch2 = new Chart(c2, { type: 'bar', data: { labels: ['0-9', '10-19', '20-29', '30-39', '40-49', '50-59', '60-69', '70-79', '80-89', '90-100'], datasets: [{ label: '학생 수', data: bins, backgroundColor: col, borderRadius: 4 }] }, options: { maintainAspectRatio: false, plugins: { legend: { display: false }, title: { display: true, text: '점수 분포', color: ink } }, scales: { y: Object.assign({ beginAtZero: true, ticks: { stepSize: 1, color: mut } }, { grid: { color: line } }), x: { ticks: { color: mut }, grid: { display: false } } } } });
        ch3 = new Chart(c3, { type: 'bar', data: { labels: s.items.map(function (it, i) { return (i + 1) + '번 ' + (it.kind === 'imyong' ? '기출 변형' : it.kind === 'orig' ? '기출 원문' : Q.TYPE_LABEL[it.type]); }), datasets: [{ label: '정답률(%)', data: s.items.map(function (it) { return it.rate; }), backgroundColor: s.items.map(function (it) { return it.rate != null && it.rate < 50 ? bad : ok; }), borderRadius: 4 }] }, options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false }, title: { display: true, text: '문항별 정답률(50% 미만 붉은색)', color: ink }, tooltip: { callbacks: { afterLabel: function (c) { return s.items[c.dataIndex].stem; } } } }, scales: { x: Object.assign({ min: 0, max: 100 }, axis), y: { ticks: { color: mut }, grid: { display: false } } } } });
        charts.push(ch2, ch3);
      }
      sel.addEventListener('change', draw); draw();
      // 4) 학생별 점수 변화: 정규 회기 선, 다시 풀기 점, 반 평균, 변화 요약
      var stuSel = h('select', { 'aria-label': '학생 고르기' }, [h('option', { value: '', text: '학생을 고르세요' })].concat(r.students.map(function (st) { return h('option', { value: st.no, text: st.no + ' ' + st.name }); })));
      var c4 = h('canvas', { role: 'img', 'aria-label': '학생별 점수 변화 꺾은선 그래프' });
      var sum = h('div', { class: 'small', style: 'margin:6px 0' });
      body.appendChild(h('div', { class: 'card' }, [h('div', { class: 'row between' }, [h('h2', { text: '학생별 점수 변화' }), h('div', { style: 'min-width:220px' }, [stuSel])]), sum, h('div', { class: 'chart-box' }, [c4])]));
      var ch4 = null;
      function draw4() {
        if (ch4) ch4.destroy();
        var st = r.students.filter(function (x) { return x.no === stuSel.value; })[0];
        var ds = [{ label: '반 평균(정규)', data: only(isReg, function (s) { return s.avg; }), borderColor: mut, backgroundColor: mut, borderDash: [6, 4], pointRadius: 3, tension: .2, spanGaps: true }];
        sum.innerHTML = '';
        if (st) {
          ds.unshift({ label: st.name + ' 다시 풀기', data: only(isRt, function (s) { return st.scores[s.id] == null ? null : st.scores[s.id]; }), borderColor: warn, backgroundColor: warn, showLine: false, pointRadius: 7, pointStyle: 'rectRot' });
          ds.unshift({ label: st.name + ' 정규 회기', data: only(isReg, function (s) { return st.scores[s.id] == null ? null : st.scores[s.id]; }), borderColor: acc, backgroundColor: acc, borderWidth: 3, pointRadius: 5, spanGaps: true, tension: .2 });
          var tr = trendOf(reg.map(function (s) { return st.scores[s.id] == null ? null : st.scores[s.id]; }));
          var rv = rts.map(function (s) { return st.scores[s.id]; }).filter(function (x) { return x != null; });
          var cps = rts.map(function (s) { return st.cmp && st.cmp[s.id]; }).filter(Boolean);
          var parts = [];
          if (tr) parts.push('정규 회기 ' + tr.n + '회: 첫 ' + tr.first + '점 → 최근 ' + tr.last + '점 (' + signed(tr.change) + '점), 평균 ' + tr.mean + '점' + (tr.slope != null ? ', 추세 회기당 ' + signed(tr.slope) + '점' : ''));
          if (rv.length) parts.push('다시 풀기 ' + rv.length + '회 평균 ' + Math.round(rv.reduce(function (t, x) { return t + x; }, 0) / rv.length * 10) / 10 + '점');
          cps.forEach(function (c, i) { parts.push('다시 풀기 효과(' + rts.filter(function (s) { return st.cmp[s.id] === c; })[0].title + '): 같은 문항 ' + c.before + '% → ' + c.after + '%'); });
          if (!parts.length) parts.push('응시 기록이 없습니다.');
          parts.forEach(function (t) { sum.appendChild(h('p', { style: 'margin:2px 0', text: t })); });
        } else sum.appendChild(h('p', { class: 'muted', text: '학생을 고르면 정규 회기 점수 변화(첫·최근·추세)와 다시 풀기 점수를 따로 보여 줍니다.' }));
        ch4 = new Chart(c4, { type: 'line', data: { labels: S.map(label), datasets: ds }, options: { maintainAspectRatio: false, scales: { y: yAxis, x: xAxis }, plugins: { legend: { labels: { color: ink } } } } });
        charts.push(ch4);
      }
      stuSel.addEventListener('change', draw4); draw4();
      // 5) 전체 학생 점수 변화(정규 회기 첫 → 최근)
      var allTr = r.students.map(function (st) { return { st: st, tr: trendOf(reg.map(function (s) { return st.scores[s.id] == null ? null : st.scores[s.id]; })) }; })
        .filter(function (x) { return x.tr && x.tr.n >= 2; }).sort(function (a2, b2) { return b2.tr.change - a2.tr.change; });
      if (allTr.length) {
        var c6 = h('canvas', { role: 'img', 'aria-label': '전체 학생 점수 변화(정규 회기 첫 점수에서 최근 점수까지) 막대그래프' });
        var hgt = Math.max(260, allTr.length * 18 + 60);
        body.appendChild(h('div', { class: 'card' }, [h('h2', { text: '전체 학생 점수 변화' }),
          h('p', { class: 'small muted', text: '정규 회기를 2회 이상 본 학생 ' + allTr.length + '명의 첫 점수에서 최근 점수까지 변화(점). 막대를 누르면 위 「학생별 점수 변화」에서 그 학생을 보여 줍니다.' }),
          h('div', { class: 'chart-box', style: 'height:' + hgt + 'px' }, [c6])]));
        var ch6 = new Chart(c6, { type: 'bar', data: { labels: allTr.map(function (x) { return x.st.name; }), datasets: [{ label: '변화(점)', data: allTr.map(function (x) { return x.tr.change; }), backgroundColor: allTr.map(function (x) { return x.tr.change >= 0 ? ok : bad; }), borderRadius: 3 }] },
          options: { indexAxis: 'y', maintainAspectRatio: false, onClick: function (e, els) { if (els.length) { stuSel.value = allTr[els[0].index].st.no; draw4(); stuSel.scrollIntoView({ behavior: 'smooth', block: 'center' }); } },
            plugins: { legend: { display: false }, tooltip: { callbacks: { afterLabel: function (c) { var t = allTr[c.dataIndex].tr; return '첫 ' + t.first + ' → 최근 ' + t.last + ' · 평균 ' + t.mean + (t.slope != null ? ' · 추세 ' + signed(t.slope) + '/회' : ''); } } } },
            scales: { x: axis, y: { ticks: { color: mut, autoSkip: false }, grid: { display: false } } } } });
        charts.push(ch6);
      }
      // 6) 전체 성적표: 정규·다시 풀기 열 구분, 평균도 따로
      var t = h('table', {}, [h('thead', {}, [h('tr', {}, [h('th', { text: '학번' }), h('th', { text: '이름' })].concat(S.map(function (s) { return h('th', { style: s.retest ? 'background:var(--warn-soft)' : '', text: (s.retest ? '[다시] ' : '') + s.title }); }))
        .concat([h('th', { text: '정규 평균' }), h('th', { text: '다시 풀기 평균' }), h('th', { text: '정규 변화(첫→최근)' })]))])]);
      var tb = h('tbody');
      var mean = function (v) { return v.length ? Math.round(v.reduce(function (a2, b2) { return a2 + b2; }, 0) / v.length * 10) / 10 : '-'; };
      r.students.forEach(function (st) {
        var v = S.map(function (s) { return st.scores[s.id]; });
        var rg = reg.map(function (s) { return st.scores[s.id]; }).filter(function (x) { return x != null; }), rr = rts.map(function (s) { return st.scores[s.id]; }).filter(function (x) { return x != null; });
        var tr = trendOf(reg.map(function (s) { return st.scores[s.id] == null ? null : st.scores[s.id]; }));
        tb.appendChild(h('tr', {}, [h('td', { text: st.no }), h('td', { text: st.name })].concat(v.map(function (x, i) {
          var cp = S[i].retest && st.cmp && st.cmp[S[i].id];
          return h('td', { style: S[i].retest ? 'background:var(--warn-soft)' : '', title: cp ? '같은 문항 ' + cp.before + '% → ' + cp.after + '%' : '', text: x == null ? '-' : String(x) });
        })).concat([h('td', { html: '<b>' + mean(rg) + '</b>' }), h('td', { text: String(mean(rr)) }), h('td', { text: tr && tr.n >= 2 ? signed(tr.change) : '-' })])));
      });
      t.appendChild(tb);
      body.appendChild(h('div', { class: 'card' }, [h('h2', { text: '전체 성적표' }), h('p', { class: 'small muted', text: '주황 칸은 다시 풀기 회기입니다. 칸에 마우스를 올리면 같은 문항의 원래 정답률 → 다시 풀기 정답률이 나옵니다.' }), h('div', { class: 'table-wrap' }, [t])]));
    }).catch(function () { });
  }

  /* ---------- 명단·문항은행 ---------- */
  /* ---------- 학번 잘못 입력 합치기: 같은 학생으로 보이는 학번 묶음 → 교수가 확인하고 마지막에 합치기 ---------- */
  function mergeCard(body) {
    var box = h('div', { class: 'card', id: 'merge-card' }, [h('h2', { text: '학번 합치기(같은 학생 찾기)' }), h('p', { class: 'muted' }, [h('span', { class: 'spinner' }), ' 찾는 중…'])]);
    body.appendChild(box);
    function memLine(m) {
      return (m.no) + ' · ' + m.n + '회 응시' + (m.inRoster ? ' · 명단에 있음' : '') + (m.shapeOk ? '' : ' · 형식 다름') + ' (' + m.sessions.map(function (x) { return x.title.replace('의사소통장애 퀴즈 ', ''); }).join(', ') + ')';
    }
    function doMerge(name, to, from) {
      call('mergeStudents', { to: to, from: from, check: true }).then(function (c) {
        if (!c.ok) { Q.toast(c.message, 5000); return; }
        var list = c.moves.map(function (m) { return '<li>' + Q.esc(m.title) + ': ' + Q.esc(m.from) + ' → ' + Q.esc(to) + (m.score != null ? ' (' + m.score + '점)' : '') + '</li>'; }).join('');
        Q.confirmBox(Q.esc(name) + ' 학생 학번 합치기',
          '<p><b>' + Q.esc(from.join(', ')) + '</b>의 응시 기록 ' + c.moves.length + '건을 <b>' + Q.esc(to) + '</b>로 옮깁니다.</p><ul class="small">' + list + '</ul>' +
          '<p class="small">점수·답안·이탈 기록은 그대로 옮겨지고, 성적표와 그래프에서 한 학생으로 합쳐집니다. 앞으로 ' + Q.esc(from.join(', ')) + '와 같은 이름으로 들어오면 ' + Q.esc(to) + '로 이어집니다. 아래 「합치기 기록」에서 되돌릴 수 있습니다.</p>', '합치기')
          .then(function (ok) {
            if (!ok) return;
            call('mergeStudents', { to: to, from: from }).then(function (r) {
              if (!r.ok) { Q.toast(r.message, 5000); return; }
              Q.toast(name + ' 학생 기록 ' + r.merged.moved + '건을 ' + to + '로 합쳤습니다.', 4000); load();
            }).catch(function () { });
          });
      }).catch(function () { });
    }
    function load() {
      call('dupCandidates').then(function (r) {
        box.innerHTML = '';
        box.appendChild(h('h2', { text: '학번 합치기(같은 학생 찾기)' }));
        box.appendChild(h('p', { class: 'small muted', text: '이름이 같고 학번이 비슷한(입학 연도·끝 네 자리가 같거나 한 글자만 다른) 기록을 찾아 같은 학생 후보로 보여 줍니다. 남길 학번을 고르고 「합치기」를 누르면 확인 창이 나오며, 그 창에서 한 번 더 눌러야 합쳐집니다.' }));
        if (!r.ok) { box.appendChild(h('div', { class: 'note bad', text: r.message })); return; }
        if (!r.groups.length) box.appendChild(h('p', { class: 'note ok', text: '합칠 후보가 없습니다.' }));
        r.groups.forEach(function (g) {
          var pick = g.suggest, nm = 'mg-' + Math.random().toString(36).slice(2);
          var blk = h('div', { class: 'card flat', style: 'margin:10px 0' }, [
            h('div', { class: 'row', style: 'align-items:center' }, [h('b', { text: g.name }),
              h('span', { class: 'chip ' + (g.confidence === 'high' ? 'ok' : 'warn'), text: g.confidence === 'high' ? '같은 학생 가능성 높음' : '확인 필요' }),
              h('span', { class: 'small muted', text: g.reason })]),
            h('p', { class: 'small', style: 'margin:6px 0 2px', text: '남길 학번:' })
          ]);
          g.members.forEach(function (m) {
            var r0 = h('input', { type: 'radio', name: nm, value: m.no, checked: m.no === g.suggest });
            r0.addEventListener('change', function () { if (r0.checked) pick = m.no; });
            blk.appendChild(h('label', { class: 'row small', style: 'margin:2px 0 2px 8px;align-items:flex-start' }, [r0, h('span', { text: memLine(m) + (m.no === g.suggest ? '  ← 추천' : '') })]));
          });
          blk.appendChild(h('div', { class: 'row', style: 'margin-top:8px' }, [h('button', { class: 'btn accent sm', type: 'button', text: '합치기', onclick: function () {
            doMerge(g.name, pick, g.members.map(function (m) { return m.no; }).filter(function (n) { return n !== pick; }));
          } })]));
          box.appendChild(blk);
        });
        if (r.doubtful.length) {
          box.appendChild(h('h3', { text: '이름이 같지만 다른 학생으로 보이는 경우', style: 'margin-top:14px' }));
          r.doubtful.forEach(function (g) {
            box.appendChild(h('div', { class: 'card flat', style: 'margin:8px 0' }, [
              h('div', { class: 'row' }, [h('b', { text: g.name }), h('span', { class: 'chip', text: '합치기 막음' })]),
              h('p', { class: 'small', text: g.members.map(memLine).join(' / ') }),
              h('p', { class: 'small muted', text: '같은 회기(' + g.conflict.map(function (c) { return c.title.replace('의사소통장애 퀴즈 ', ''); }).join(', ') + ')에 두 학번이 모두 응시해 이름이 같은 다른 학생일 가능성이 큽니다. 같은 학생이 맞으면 그 회기의 한쪽 응시 기록을 「응시 현황」에서 지운 뒤 합칠 수 있습니다.' })]));
          });
        }
        // 직접 합치기(자동으로 못 찾은 경우)
        var f1 = h('input', { placeholder: '잘못 쓴 학번', style: 'max-width:160px', 'aria-label': '잘못 쓴 학번' }), f2 = h('input', { placeholder: '남길 학번', style: 'max-width:160px', 'aria-label': '남길 학번' });
        box.appendChild(h('div', { class: 'row', style: 'margin-top:14px;align-items:center' }, [h('span', { class: 'small', text: '직접 합치기' }), f1, h('span', { text: '→' }), f2,
          h('button', { class: 'btn ghost sm', type: 'button', text: '확인하고 합치기', onclick: function () {
            var a1 = f1.value.replace(/\s+/g, '').toUpperCase(), a2 = f2.value.replace(/\s+/g, '').toUpperCase();
            if (!a1 || !a2 || a1 === a2) { Q.toast('두 학번을 입력하세요.'); return; }
            doMerge('', a2, [a1]);
          } })]));
        box.appendChild(h('p', { class: 'tiny muted', text: '이름이 다른 학번끼리는 합칠 수 없습니다.' }));
        // 합치기 기록·되돌리기
        if (r.merges.length) {
          box.appendChild(h('h3', { text: '합치기 기록', style: 'margin-top:14px' }));
          r.merges.forEach(function (m) {
            box.appendChild(h('div', { class: 'row small', style: 'margin:4px 0;align-items:center' }, [
              h('span', { text: Q.fmtDate(m.at) + ' · ' + m.name + ' · ' + m.from.join(', ') + ' → ' + m.to + ' (' + m.moved.length + '건)' }),
              m.undone ? h('span', { class: 'chip', text: '되돌림' }) : h('button', { class: 'btn ghost sm', type: 'button', text: '되돌리기', onclick: function () {
                Q.confirmBox('합치기를 되돌릴까요?', '<p>' + Q.esc(m.to) + '로 옮긴 기록 ' + m.moved.length + '건을 원래 학번(' + Q.esc(m.from.join(', ')) + ')으로 돌려놓습니다.</p>', '되돌리기').then(function (ok) {
                  if (ok) call('unmerge', { id: m.id }).then(function (x) { if (x.ok) { Q.toast(x.restored + '건을 되돌렸습니다.'); load(); } else Q.toast(x.message, 4000); });
                });
              } })]));
          });
        }
      }).catch(function () { });
    }
    load();
  }
  function tabSet(body) {
    mergeCard(body);
    var ta = h('textarea', { placeholder: '한 줄에 한 명: 학번 이름\n예) 20241234 홍길동', style: 'min-height:180px' });
    var info = h('p', { class: 'small muted' });
    call('getRoster').then(function (r) { if (r.ok) { ta.value = r.roster.map(function (x) { return x.no + ' ' + x.name; }).join('\n'); info.textContent = r.roster.length ? '명단 ' + r.roster.length + '명 — 명단에 있는 학번·이름만 입장할 수 있습니다.' : '명단이 비어 있으면 누구나 학번·이름으로 입장합니다.'; } }).catch(function () { });
    body.appendChild(h('div', { class: 'card' }, [
      h('h2', { text: '수강생 명단(선택)' }), info, ta,
      h('div', { class: 'row', style: 'margin-top:10px' }, [h('button', { class: 'btn', text: '명단 저장', onclick: function () {
        var list = ta.value.split(/\n/).map(function (l) { var m = l.trim().split(/[\s,\t]+/); return m.length >= 2 ? { no: m[0], name: m.slice(1).join(' ') } : null; }).filter(Boolean);
        call('setRoster', { roster: list }).then(function (r) { if (r.ok) { Q.toast('명단 ' + r.roster.length + '명을 저장했습니다.'); frame(); } }).catch(function () { });
      } })])
    ]));
    var bank = h('div', { class: 'card' }, [h('h2', { text: '문항은행' }), h('p', { class: 'muted' }, [h('span', { class: 'spinner' }), ' 불러오는 중…'])]);
    var outs = window.TREND_OUTSIDE || [];
    if (outs.length) body.appendChild(h('div', { class: 'card' }, [h('h2', { text: '강의자료 범위 밖 임용 빈출 영역' }), h('p', { class: 'small muted', text: '지금 강의자료(1~6장)에는 없어 출제하지 않는 영역입니다. 다음 차시 자료가 올라오면 문항은행에 넣을 수 있습니다.' }),
      h('ul', { class: 'small' }, outs.slice().sort(function (a, b) { return (b.count || 0) - (a.count || 0); }).slice(0, 15).map(function (o) { return h('li', { text: o.topic + ' — 기출 ' + (o.count || '?') + '회' + (o.latest ? ' (최근 ' + o.latest + ')' : '') }); }))]));
    body.appendChild(bank);
    call('bankList').then(function (r) {
      if (!r.ok) return;
      bank.innerHTML = '';
      bank.appendChild(h('h2', { text: '문항은행' }));
      bank.appendChild(h('p', { class: 'small muted', text: '강의자료 문항 ' + r.questions.length + '개, 임용 기출 변형 ' + r.imyong.length + '개, 임용 기출 원문 ' + (r.orig || []).length + '개 · 문항은행 판 ' + (STATS.bankVersion || '') + '. 출제 화면에서 고친 내용은 그 회기에만 적용되고 은행은 바뀌지 않습니다.' }));
      var tb = h('tbody');
      Q.OUT.forEach(function (n) {
        var b = STATS.byUnit[n.id]; if (!b && n.level > 0) return;
        tb.appendChild(h('tr', {}, [
          h('td', { style: 'padding-left:' + (10 + n.level * 14) + 'px', html: n.level === 0 ? '<b>' + Q.esc(n.num + ' ' + n.title) + '</b>' : Q.esc(Q.nodeText(n)) }),
          h('td', { class: 'tiny muted', text: (n.pages || []).slice(0, 1).concat((n.pages || []).length > 1 ? ['…' + n.pages[n.pages.length - 1]] : []).join(' ') }),
          h('td', { class: 'tiny', text: Q.impText(n) }),
          h('td', { text: b ? String(b.mc) : '' }), h('td', { text: b ? String(b.short) : '' }), h('td', { text: b ? String(b.essay) : '' }), h('td', { text: b ? String(b.imyong) : '' }), h('td', { text: b ? String(b.orig || '') : '' })
        ]));
      });
      bank.appendChild(h('div', { class: 'table-wrap' }, [h('table', {}, [h('thead', {}, [h('tr', {}, ['목차', '쪽', '임용 출제 경향', '객관식', '단답형', '서술형', '기출 변형', '기출 원문'].map(function (t) { return h('th', { text: t }); }))]), tb])]));
    }).catch(function () { });
  }

  // 구글 로그인 창에서 「교수 화면 열기」로 온 경우: 주소의 한 번 쓰는 입장 번호를 바로 지우고 교수 로그인으로 바꾼다
  var lc = (location.hash.match(/[#&]lc=([a-z0-9]+)/) || [])[1];
  if (lc) {
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { location.hash = ''; }
    Q.adminCodeLogin(lc).then(function (r) { if (r.ok) { TOK = r.adminToken; boot(); } else showLogin(r.message); });
  } else {
    TOK = ssGet('quiz_adm') || null;
    if (TOK) boot(); else showLogin();
  }
})();
