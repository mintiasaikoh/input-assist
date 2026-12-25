/*
 * ミニガイド 監視ツール（診断用）
 * 対象システムのスクリプトが「body の最後の要素」や「html 直下の要素」の中に要素を入れるかを、おとりの要素で確かめる。
 *  ・おとりA：body の末尾に置く div（ミニガイド v1.0.0 と同じ置き方）
 *  ・おとりB：html 直下に置く独自タグ（ミニガイド v1.1.0 と同じ置き方）
 *  どちらも display:contents の「素通し」なので、もし要素を入れられても画面にはそのまま表示される（対象システムの表示は消えない）。
 * 記録するのは回数・時刻・タグ名とクラス名・ページのパス（? 以降は除く）だけ。画面の文字や入力値は記録しない。
 * OPTS（省略可）: store … 保存先（拡張機能の保存領域を使うとき）。{ put(id, run), all() → Promise<run[]>, clear() → Promise }
 */
function miniWalkMonitor(OPTS) {
  'use strict';
  const PREFIX = 'miniwalk.monitor.run.';
  const MAX_RUNS = 300;
  const MAX_SAMPLES = 20;
  const KINDS = ['probeBody', 'probeHtml', 'bodyLast', 'bodyDirect', 'htmlDirect', 'bodySwap', 'probeRemoved'];
  // 記録（の配列）から、テキストの報告だけを作って返す（拡張機能のオプションページなどから使う）
  if (OPTS && Array.isArray(OPTS.reportOf)) return reportText(aggregate(OPTS.reportOf.filter(Boolean)));
  if (window.__miniWalkMonitor) { window.__miniWalkMonitor.toggle(); return; }

  const safe = (f) => { try { return f(); } catch (e) { return null; } };

  // ---------- 保存先（既定：このページの localStorage。1回の起動ごとに別のキー）----------
  const lsStore = (() => {
    const ls = safe(() => window.localStorage);
    return {
      put(id, run) { try { ls.setItem(PREFIX + id, JSON.stringify(run)); } catch (e) { /* noop */ } },
      all() {
        const out = [];
        try {
          for (let i = 0; i < ls.length; i++) {
            const k = ls.key(i);
            if (k && k.startsWith(PREFIX)) { const v = safe(() => JSON.parse(ls.getItem(k))); if (v) out.push(v); }
          }
        } catch (e) { /* noop */ }
        return Promise.resolve(out);
      },
      clear() {
        try { const ks = []; for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k && k.startsWith(PREFIX)) ks.push(k); } ks.forEach((k) => ls.removeItem(k)); } catch (e) { /* noop */ }
        return Promise.resolve();
      },
      remove(id) { try { ls.removeItem(PREFIX + id); } catch (e) { /* noop */ } },
    };
  })();
  const store = (OPTS && OPTS.store) || lsStore;

  // ---------- 今回の記録 ----------
  const newRun = () => ({
    v: 1, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    start: Date.now(), last: Date.now(), ms: 0,
    host: location.hostname, page: location.pathname.slice(0, 120),
    c: Object.fromEntries(KINDS.map((k) => [k, 0])),
    samples: { probeBody: [], probeHtml: [], bodyLast: [], htmlDirect: [] },
    bodyKinds: {}, lastParents: {},
  });
  let run = newRun();

  // タグ名・クラス名だけの目印（文字や値は入れない）
  const sig = (n) => {
    if (!n) return '';
    if (n.nodeType === 3) return '#text';
    if (n.nodeType === 8) return '#comment';
    if (n.nodeType !== 1) return '#node';
    let s = n.localName;
    const id = n.id;
    if (id && id.length <= 30 && !/^[_$]|\d{3,}/.test(id)) s += '#' + id;
    const cls = typeof n.className === 'string' ? n.className.trim().split(/\s+/).filter(Boolean).slice(0, 3) : [];
    if (cls.length) s += '.' + cls.join('.');
    return s.slice(0, 80);
  };
  const bump = (obj, key, cap = 60) => { if (key in obj || Object.keys(obj).length < cap) obj[key] = (obj[key] || 0) + 1; };
  function hit(kind, node, parent) {
    run.c[kind]++;
    const list = run.samples[kind];
    if (list) {
      list.push({ t: Date.now(), page: run.page, node: sig(node), parent: sig(parent) });
      if (list.length > MAX_SAMPLES) list.shift();
    }
    if (kind === 'probeBody' || kind === 'probeHtml') {
      try { console.warn('[ミニガイド監視] おとりに要素が入りました', kind, sig(node)); } catch (e) { /* noop */ }
    }
    dirty = true;
  }

  // ---------- 表示用の入れ物（ミニガイド v1.1.0 と同じく html 直下・独自タグ・Shadow DOM）----------
  const host = document.createElement('miniwalk-monitor');
  host.setAttribute('data-miniwalk-monitor', '');
  host.style.all = 'initial';
  Object.assign(host.style, { position: 'fixed', left: '0', top: '0', width: '0', height: '0', zIndex: '2147483646', pointerEvents: 'none' });
  const root = host.attachShadow({ mode: 'open' });
  const STYLE = `
:host{all:initial}
*{box-sizing:border-box;font-family:"Meiryo UI","Yu Gothic UI","Segoe UI",sans-serif}
.pill{position:fixed;left:12px;bottom:12px;pointer-events:auto;display:flex;align-items:center;gap:6px;background:#1f2328;color:#fff;border:0;border-radius:16px;padding:6px 12px;font-size:12px;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.25)}
.dot{width:9px;height:9px;border-radius:50%;background:#2da44e}
.dot.ng{background:#e5534b}
.panel{position:fixed;left:12px;bottom:48px;width:360px;max-height:70vh;overflow:auto;pointer-events:auto;background:#fff;color:#1f2328;border:1px solid #d0d7de;border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.25);font-size:12px;line-height:1.5}
.hd{background:#1f2328;color:#fff;padding:8px 10px;font-weight:bold;font-size:13px;border-radius:10px 10px 0 0}
.bd{padding:8px 10px}
table{border-collapse:collapse;width:100%}
td{padding:4px 2px;border-bottom:1px solid #eaeef2;vertical-align:top}
td.n{text-align:right;font-weight:bold;white-space:nowrap;padding-left:8px}
td.n.ng{color:#c62828}
.sub{color:#57606a;font-size:11px}
.ft{display:flex;flex-wrap:wrap;gap:6px;padding:8px 10px;border-top:1px solid #eaeef2}
button.b{font-size:12px;padding:4px 9px;border-radius:6px;border:1px solid #c5ccd3;background:#f6f8fa;color:#1f2328;cursor:pointer}
button.b:hover{background:#eaeef2}
button.d{color:#c62828}
.msg{color:#1a7f37;font-size:11px;min-height:14px;margin-top:4px}
code{font-family:Consolas,monospace;font-size:11px;background:#f6f8fa;padding:0 3px;border-radius:3px;word-break:break-all}
`;
  try { const sh = new CSSStyleSheet(); sh.replaceSync(STYLE); root.adoptedStyleSheets = [sh]; }
  catch (e) { const st = document.createElement('style'); st.textContent = STYLE; root.append(st); }
  ['mousedown', 'mouseup', 'click', 'dblclick', 'pointerdown', 'pointerup', 'keydown', 'keyup', 'keypress', 'focusin', 'focusout', 'input', 'change', 'wheel', 'contextmenu']
    .forEach((t) => root.addEventListener(t, (e) => e.stopPropagation()));

  const el = (tag, props, ...kids) => {
    const n = document.createElement(tag);
    if (props) for (const k in props) {
      if (k === 'class') n.className = props[k];
      else if (k === 'text') n.textContent = props[k];
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), props[k]);
      else n.setAttribute(k, props[k]);
    }
    for (const c of kids.flat(4)) if (c != null && c !== false) n.append(c.nodeType ? c : String(c));
    return n;
  };
  const dot = el('span', { class: 'dot' });
  const pillText = el('span', { text: '監視中' });
  const pill = el('button', { class: 'pill', title: 'ミニガイド監視（診断用）', onclick: () => setOpen(!open) }, dot, pillText);
  const panel = el('div', { class: 'panel' });
  panel.style.display = 'none';
  root.append(panel, pill);

  // ---------- おとり ----------
  const probeBody = document.createElement('div');
  probeBody.setAttribute('data-mw-probe', 'body-last');
  probeBody.style.display = 'contents';
  const probeHtml = document.createElement('miniwalk-probe');
  probeHtml.setAttribute('data-mw-probe', 'html-last');
  probeHtml.style.display = 'contents';
  const ours = new Set([host, probeBody, probeHtml]);
  function mount() {
    if (!host.isConnected) document.documentElement.append(host);
    // 外れたときだけ付け直す（v1.0.0 / v1.1.0 と同じ）
    if (!probeBody.isConnected && document.body) document.body.append(probeBody);
    if (!probeHtml.isConnected) document.documentElement.append(probeHtml);
  }

  // ---------- 見張り（観察するだけ。ページ側の要素は動かさない）----------
  let dirty = true;
  const mo = new MutationObserver((recs) => {
    const body = document.body;
    for (const r of recs) {
      const t = r.target;
      for (const n of r.removedNodes) if (n === probeBody || n === probeHtml) { run.c.probeRemoved++; dirty = true; }
      for (const n of r.addedNodes) {
        if (ours.has(n)) continue;
        // ミニガイド本体の入れ物を足したこと自体は数えない
        if (n.nodeType === 1 && (n.hasAttribute('data-miniwalk') || n.hasAttribute('data-miniwalk-monitor'))) continue;
        if (t === probeBody) hit('probeBody', n, t);
        else if (t === probeHtml) hit('probeHtml', n, t);
        // ミニガイド本体の入れ物（html 直下）に入れられた場合も、おとりBと同じ扱いで数える（本体が body に戻す）
        else if (t.nodeType === 1 && t.hasAttribute && t.hasAttribute('data-miniwalk')) hit('probeHtml', n, t);
        else if (t === host) {
          // 表示用の入れ物（Shadow DOM）に入れられた要素は見えなくなるので、数えてから body に戻す
          hit('probeHtml', n, t);
          if (n.parentNode === host) (document.body || document.documentElement).append(n);
        }
        else if (t === document.documentElement) {
          if (n.nodeName === 'BODY') { run.c.bodySwap++; dirty = true; }
          else if (n.nodeType === 1) hit('htmlDirect', n, t);
        }
        else if (t === body) { run.c.bodyDirect++; bump(run.bodyKinds, sig(n)); dirty = true; }
        else if (body && t.parentNode === body && t === body.lastElementChild) {
          hit('bodyLast', n, t);
          bump(run.lastParents, sig(t));
        }
      }
    }
  });
  mount();
  mo.observe(document.documentElement, { childList: true, subtree: true });

  // ---------- 保存と表示 ----------
  let lastTick = Date.now();
  // 他の画面で取った記録（読み込み直したときだけ更新）＋今回の記録 で合計を出す
  let others = [];
  const current = () => aggregate(others.concat([run]));
  function persist() {
    const now = Date.now();
    run.ms += now - lastTick;
    lastTick = now;
    run.last = now;
    store.put(run.id, run);
    dirty = false;
  }
  function aggregate(runs) {
    const t = { runs: runs.length, ms: 0, since: null, pages: {}, c: Object.fromEntries(KINDS.map((k) => [k, 0])), samples: { probeBody: [], probeHtml: [], bodyLast: [], htmlDirect: [] }, bodyKinds: {}, lastParents: {} };
    for (const r of runs) {
      t.ms += r.ms || 0;
      t.since = t.since == null ? r.start : Math.min(t.since, r.start);
      t.until = Math.max(t.until || 0, r.last || r.start);
      t.pages[r.page] = (t.pages[r.page] || 0) + 1;
      for (const k of KINDS) t.c[k] += (r.c && r.c[k]) || 0;
      for (const k in t.samples) t.samples[k].push(...((r.samples && r.samples[k]) || []));
      for (const k in r.bodyKinds || {}) t.bodyKinds[k] = (t.bodyKinds[k] || 0) + r.bodyKinds[k];
      for (const k in r.lastParents || {}) t.lastParents[k] = (t.lastParents[k] || 0) + r.lastParents[k];
    }
    for (const k in t.samples) t.samples[k] = t.samples[k].sort((a, b) => a.t - b.t).slice(-MAX_SAMPLES);
    return t;
  }
  function refreshTotals() {
    return store.all().then((runs) => {
      others = runs.filter((r) => r && r.id !== run.id);
      // 古い記録を間引く
      if (others.length + 1 > MAX_RUNS && store.remove) {
        const drop = others.sort((a, b) => a.start - b.start).slice(0, others.length + 1 - MAX_RUNS);
        drop.forEach((r) => store.remove(r.id));
        others = others.filter((r) => !drop.includes(r));
      }
      render();
    });
  }
  const top = (obj, n = 3) => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => k + ' ×' + v).join('、') || '—';
  const mins = (ms) => (ms < 60000 ? Math.round(ms / 1000) + '秒' : Math.round(ms / 60000) + '分');
  const msg = el('div', { class: 'msg' });
  let open = false;
  let shownKey = '';
  function setOpen(v) { open = v; shownKey = ''; panel.style.display = open ? 'block' : 'none'; if (open) refreshTotals(); }
  function render() {
    const t = current();
    const bad = t.c.probeBody + t.c.probeHtml;
    dot.className = 'dot' + (bad ? ' ng' : '');
    pillText.textContent = bad ? `おとりに入った：${bad}回` : '監視中（おとりへの挿入 0）';
    if (!open) return;
    // 数字が変わったときだけ描き直す（押している途中のボタンが入れ替わらないように）
    const key = JSON.stringify([t.c, t.runs, Math.floor(t.ms / 60000), Object.keys(t.pages).length, t.samples.probeBody.length, t.samples.probeHtml.length]);
    if (key === shownKey) return;
    shownKey = key;
    const row = (label, n, note, warn) => el('tr', null, el('td', null, label, note ? el('div', { class: 'sub', text: note }) : null), el('td', { class: 'n' + (warn && n ? ' ng' : ''), text: String(n) }));
    const last = (k) => t.samples[k].slice(-3).map((s) => el('div', { class: 'sub' }, '・', el('code', { text: s.node }), ' → ', el('code', { text: s.parent }), ' ', s.page));
    panel.replaceChildren(
      el('div', { class: 'hd', text: 'ミニガイド監視（診断用）' }),
      el('div', { class: 'bd' },
        el('div', { class: 'sub', text: `監視した時間：合計 ${mins(t.ms)}／開いた画面：${t.runs}回（${Object.keys(t.pages).length}種類）` }),
        el('table', null,
          row('おとりA（body 末尾の div）に入った', t.c.probeBody, 'ミニガイド v1.0.0 の置き方で問題になる', true),
          row('おとりB（html 直下）に入った', t.c.probeHtml, 'ミニガイド v1.1.0 の置き方で問題になる', true),
          row('body の最後の要素の中への追加', t.c.bodyLast, '参考。多い入れ先：' + top(t.lastParents)),
          row('body の直下への追加', t.c.bodyDirect, '参考。多い種類：' + top(t.bodyKinds)),
          row('html の直下への追加', t.c.htmlDirect, '参考（他の拡張機能などでも増える）'),
          row('body の差し替え', t.c.bodySwap),
          row('おとりが外された', t.c.probeRemoved, '外されたら付け直しています')),
        t.samples.probeBody.length ? [el('div', { class: 'sub', text: 'おとりAに入った例（最新3件）' }), last('probeBody')] : null,
        t.samples.probeHtml.length ? [el('div', { class: 'sub', text: 'おとりBに入った例（最新3件）' }), last('probeHtml')] : null,
        msg),
      el('div', { class: 'ft' },
        el('button', { class: 'b', text: 'テキストで保存', onclick: saveTxt }),
        el('button', { class: 'b', text: '結果をコピー', onclick: copyResult }),
        confirmBtn('結果を消す', () => store.clear().then(() => { others = []; shownKey = ''; run = newRun(); lastTick = Date.now(); persist(); refreshTotals(); flash('消しました'); })),
        el('button', { class: 'b', text: '閉じる', onclick: () => setOpen(false) }),
        el('button', { class: 'b d', text: '監視をやめる', onclick: () => destroy() })));
  }
  function confirmBtn(label, fn) {
    let armed = false;
    const b = el('button', { class: 'b d', text: label });
    b.addEventListener('click', () => { if (armed) { fn(); return; } armed = true; b.textContent = 'もう一度押すと実行'; setTimeout(() => { armed = false; b.textContent = label; }, 3000); });
    return b;
  }
  let flashTimer = null;
  function flash(t) { msg.textContent = t; clearTimeout(flashTimer); flashTimer = setTimeout(() => { msg.textContent = ''; }, 2500); }
  // 人が読める報告＋最後に記録の中身（JSON）。Windowsのメモ帳でも読めるよう CRLF
  function reportText(t) {
    const pad = (n) => String(n).padStart(2, '0');
    const fmt = (ms) => { if (!ms) return '—'; const d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); };
    const dur = (ms) => (ms < 60000 ? Math.round(ms / 1000) + '秒' : Math.round(ms / 60000) + '分');
    const topN = (obj, n) => Object.entries(obj || {}).sort((a, b) => b[1] - a[1]).slice(0, n);
    const list = (obj, n) => topN(obj, n).map(([k, v]) => k + ' ×' + v).join('、') || 'なし';
    const L = [];
    L.push('ミニガイド監視の結果（診断用）');
    L.push('出力日時：' + fmt(Date.now()));
    L.push('監視した期間：' + fmt(t.since) + ' 〜 ' + fmt(t.until || Date.now()) + '（合計 ' + dur(t.ms) + '、開いた画面 ' + t.runs + '回・' + Object.keys(t.pages).length + '種類）');
    L.push('記録しているのは回数・時刻・タグ名とクラス名・ページのパスだけで、画面の文字や入力値は含みません。');
    L.push('');
    L.push('■ 判定');
    L.push('おとりA（body 末尾の div）に入った：' + t.c.probeBody + '回　→ ' + (t.c.probeBody ? '入れられたことがある（ミニガイド v1.0.0 の置き方だと表示が消えていた可能性あり）' : '一度も入っていない'));
    L.push('おとりB（html 直下）に入った：' + t.c.probeHtml + '回　→ ' + (t.c.probeHtml ? '入れられたことがある（今の置き方でも入る。ミニガイドは body に戻すので表示は消えない）' : '一度も入っていない'));
    L.push('');
    L.push('■ 参考');
    L.push('body の最後の要素の中への追加：' + t.c.bodyLast + '回（多い入れ先：' + list(t.lastParents, 5) + '）');
    L.push('body の直下への追加：' + t.c.bodyDirect + '回（多い種類：' + list(t.bodyKinds, 5) + '）');
    L.push('html の直下への追加：' + t.c.htmlDirect + '回');
    L.push('body の差し替え：' + t.c.bodySwap + '回');
    L.push('おとりが外された：' + t.c.probeRemoved + '回');
    L.push('');
    L.push('■ 開いた画面（パス：回数）');
    topN(t.pages, 50).forEach(([k, v]) => L.push('  ' + k + '：' + v + '回'));
    if (!Object.keys(t.pages).length) L.push('  なし');
    const sampleBlock = (title, arr) => {
      L.push('');
      L.push('■ ' + title + '（最新' + MAX_SAMPLES + '件まで）');
      if (!arr.length) { L.push('  なし'); return; }
      arr.forEach((x) => L.push('  ' + fmt(x.t) + '　' + x.node + ' → ' + x.parent + '　' + x.page));
    };
    sampleBlock('おとりAに入った例', t.samples.probeBody);
    sampleBlock('おとりBに入った例', t.samples.probeHtml);
    sampleBlock('body の最後の要素の中への追加の例', t.samples.bodyLast);
    sampleBlock('html の直下への追加の例', t.samples.htmlDirect);
    L.push('');
    L.push('■ 記録の中身（JSON）');
    L.push(JSON.stringify({ tool: 'miniwalk-monitor', exported: new Date().toISOString(), since: t.since ? new Date(t.since).toISOString() : null,
      minutes: Math.round(t.ms / 60000), runs: t.runs, pages: t.pages, counts: t.c, lastParents: t.lastParents, bodyKinds: t.bodyKinds, samples: t.samples }, null, 2));
    return L.join('\r\n') + '\r\n';
  }
  function resultText() {
    const t = current();
    return JSON.stringify({ tool: 'miniwalk-monitor', exported: new Date().toISOString(), since: new Date(t.since || run.start).toISOString(),
      minutes: Math.round(t.ms / 60000), runs: t.runs, pages: t.pages, counts: t.c, lastParents: t.lastParents, bodyKinds: t.bodyKinds, samples: t.samples }, null, 2);
  }
  // テキストファイルとして保存（BOM付きUTF-8。Windowsのメモ帳でも文字化けしない）
  function fileName() {
    const d = new Date(); const pad = (n) => String(n).padStart(2, '0');
    return 'miniwalk-monitor-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + '.txt';
  }
  function saveTxt() {
    persist();
    refreshTotals().then(() => {
      const blob = new Blob(['\ufeff' + reportText(current())], { type: 'text/plain;charset=utf-8' });
      const a = el('a', { href: URL.createObjectURL(blob), download: fileName() });
      root.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      flash('保存しました（' + a.download + '）。保存されないときは「結果をコピー」を使ってください');
    });
  }
  function copyResult() {
    persist();
    refreshTotals().then(() => {
      const text = reportText(current());
      const done = (ok) => flash(ok ? 'コピーしました（タグ名・クラス名・回数だけで、画面の文字は入っていません）' : 'コピーできませんでした');
      const fallback = () => {
        const ta = el('textarea');
        ta.value = text;
        ta.style.position = 'fixed'; ta.style.left = '-9999px';
        root.append(ta); ta.select();
        let ok = false;
        try { ok = document.execCommand('copy'); } catch (e) { /* noop */ }
        ta.remove();
        done(ok);
      };
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(() => done(true), fallback);
      else fallback();
    });
  }

  const timer = setInterval(() => {
    mount();
    if (dirty || Date.now() - lastTick > 5000) persist();
    if (open) refreshTotals(); else render();
  }, 1000);
  const onHide = () => persist();
  window.addEventListener('pagehide', onHide);

  function destroy() {
    persist();
    clearInterval(timer);
    mo.disconnect();
    window.removeEventListener('pagehide', onHide);
    host.remove();
    // おとりの中に入れられた要素があれば、外へ出してからおとりを外す（画面から消さないため）
    for (const p of [probeBody, probeHtml]) {
      const parent = document.body || document.documentElement;
      while (p.firstChild) parent.append(p.firstChild);
      p.remove();
    }
    delete window.__miniWalkMonitor;
    if (OPTS && OPTS.onStop) OPTS.onStop();
  }
  window.__miniWalkMonitor = { toggle: () => setOpen(!open), destroy, result: () => JSON.parse(resultText()), report: () => reportText(current()) };
  persist();
  refreshTotals();
}
