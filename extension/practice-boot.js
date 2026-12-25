// 拡張機能の練習ページ用の起動役。練習用のガイドは 対象システムのガイドとは別の場所に保存する
(() => {
  const KEY = 'miniwalk.practice.v1';
  let myTabId = null;
  try { chrome.tabs.getCurrent((t) => { myTabId = t ? t.id : null; }); } catch (e) { /* noop */ }
  const load = () => new Promise((resolve) => {
    try { chrome.storage.local.get(KEY, (o) => resolve(o && Array.isArray(o[KEY]) ? o[KEY] : [])); }
    catch (e) { resolve([]); }
  });
  const save = (g) => { try { chrome.storage.local.set({ [KEY]: JSON.parse(JSON.stringify(g)) }); } catch (e) { /* noop */ } };
  const ask = (op, id, value) => { try { return chrome.runtime.sendMessage({ type: 'miniwalk-session', op, id, value }).catch(() => null); } catch (e) { return Promise.resolve(null); } };
  const session = { get: (id) => ask('get', id), set: (id, v) => ask('set', id, v), del: (id) => ask('del', id) };
  // 自動入力：background.js に「今の欄に打って」と頼む。接続（ポート）が切れたら background 側も必ずデバッガーを外す
  const auto = !(chrome.runtime.getManifest().permissions || []).includes('debugger') ? null : (() => {
    let port = null, seq = 0; const wait = new Map();
    const send = (op, args) => new Promise((ok, ng) => {
      if (!port) { ng(new Error('接続が切れました')); return; }
      const id = ++seq; wait.set(id, [ok, ng]);
      try { port.postMessage(Object.assign({ id, op }, args)); } catch (e) { wait.delete(id); ng(new Error('接続が切れました')); }
    });
    return {
      start() {
        port = chrome.runtime.connect({ name: 'miniwalk-auto' });
        port.onMessage.addListener((m) => { const w = wait.get(m.id); if (!w) return; wait.delete(m.id); if (m.error) w[1](new Error(m.error)); else w[0](m.value); });
        port.onDisconnect.addListener(() => { port = null; wait.forEach((w) => w[1](new Error('接続が切れました'))); wait.clear(); });
        return send('start');
      },
      type: (args) => send('type', args),
      idle: () => send('idle'),
      async stop() { if (port) { try { await send('stop'); } catch (e) { /* noop */ } if (port) port.disconnect(); port = null; } },
    };
  })();
  let starting = null;
  function start() {
    if (window.__miniWalk || starting) return;
    starting = load().then((guides) => { miniWalk(null, { guides, save, session, auto }); starting = null; });
  }
  document.getElementById('start').addEventListener('click', () => {
    if (window.__miniWalk) window.__miniWalk.show(); else start();
  });
  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || msg.type !== 'miniwalk-toggle') return;
    if (msg.tabId != null && myTabId != null && msg.tabId !== myTabId) return;
    if (window.__miniWalk) window.__miniWalk.toggle(); else start();
  });
  try { if (sessionStorage.getItem('miniwalk.play.v1')) start(); } catch (e) { /* noop */ }

  // ---------- 監視モード（診断用）----------
  const MKEY = 'miniwalk.monitor.enabled';
  const MPREFIX = 'miniwalk.monitor.run.';
  const PPREFIX = 'miniwalk.monitor.practice.';   // 練習ページで試した記録は別に保存
  const $ = (id) => document.getElementById(id);
  const getAll = () => new Promise((r) => { try { chrome.storage.local.get(null, (o) => r(o || {})); } catch (e) { r({}); } });
  const runsOf = (o, prefix) => Object.keys(o).filter((k) => k.startsWith(prefix)).map((k) => o[k]);
  const LABELS = [
    ['probeBody', 'おとりA（body 末尾の div）に入った', 'v1.0.0 の置き方で問題になる', true],
    ['probeHtml', 'おとりB（html 直下）に入った', 'v1.1.0 の置き方で問題になる', true],
    ['bodyLast', 'body の最後の要素の中への追加', '参考'],
    ['bodyDirect', 'body の直下への追加', '参考'],
    ['htmlDirect', 'html の直下への追加', '参考（他の拡張機能などでも増える）'],
    ['bodySwap', 'body の差し替え', ''],
    ['probeRemoved', 'おとりが外された', '外されたら付け直しています'],
  ];
  function summarize(runs) {
    const c = {}; let ms = 0; const pages = {};
    LABELS.forEach(([k]) => { c[k] = 0; });
    runs.forEach((r) => { ms += r.ms || 0; pages[r.page] = (pages[r.page] || 0) + 1; LABELS.forEach(([k]) => { c[k] += (r.c && r.c[k]) || 0; }); });
    return { runs: runs.length, minutes: Math.round(ms / 60000), pages, counts: c };
  }
  function showTable() {
    return getAll().then((o) => {
      $('mon-on').checked = !!o[MKEY];
      const s = summarize(runsOf(o, MPREFIX));
      const t = $('mon-table');
      t.replaceChildren();
      const add = (label, val, note, warn) => {
        const tr = document.createElement('tr');
        const a = document.createElement('td'); a.textContent = label;
        if (note) { const sm = document.createElement('div'); sm.className = 'muted'; sm.textContent = note; a.append(sm); }
        const b = document.createElement('td'); b.className = 'n' + (warn && val ? ' ng' : ''); b.textContent = String(val);
        tr.append(a, b); t.append(tr);
      };
      add('監視した時間（分）／開いた画面（回）', s.minutes + ' 分／' + s.runs + ' 回');
      LABELS.forEach(([k, label, note, warn]) => add(label, s.counts[k], note, warn));
      return s;
    });
  }
  $('mon-on').addEventListener('change', (e) => {
    try { chrome.storage.local.set({ [MKEY]: e.target.checked }); } catch (err) { /* noop */ }
    $('mon-msg').textContent = e.target.checked ? 'オンにしました。開いている対象のタブにもすぐ反映されます。' : 'オフにしました。';
  });
  $('mon-refresh').addEventListener('click', () => showTable().then(() => { $('mon-msg').textContent = '読み直しました。'; }));
  // 報告のテキスト（監視ツールと同じ形式）
  const report = (o) => miniWalkMonitor({ reportOf: runsOf(o, MPREFIX) });
  $('mon-copy').addEventListener('click', () => getAll().then((o) => {
    navigator.clipboard.writeText(report(o)).then(() => { $('mon-msg').textContent = 'コピーしました（タグ名・クラス名・回数だけで、画面の文字は入っていません）。'; },
      () => { $('mon-msg').textContent = 'コピーできませんでした。'; });
  }));
  $('mon-save').addEventListener('click', () => getAll().then((o) => {
    const d = new Date(); const pad = (n) => String(n).padStart(2, '0');
    const name = 'miniwalk-monitor-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + '.txt';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + report(o)], { type: 'text/plain;charset=utf-8' }));
    a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    $('mon-msg').textContent = '保存しました（' + name + '）。';
  }));
  let armed = false;
  $('mon-clear').addEventListener('click', () => {
    if (!armed) { armed = true; $('mon-clear').textContent = 'もう一度押すと消す'; setTimeout(() => { armed = false; $('mon-clear').textContent = '結果を消す'; }, 3000); return; }
    getAll().then((o) => { try { chrome.storage.local.remove(Object.keys(o).filter((k) => k.startsWith(MPREFIX)), () => showTable()); } catch (e) { /* noop */ } });
    armed = false; $('mon-clear').textContent = '結果を消す'; $('mon-msg').textContent = '消しました。';
  });
  // 練習ページで試す（記録は練習用の場所に保存）
  const practiceStore = {
    put(id, run) { try { chrome.storage.local.set({ [PPREFIX + id]: run }); } catch (e) { /* noop */ } },
    all() { return getAll().then((o) => runsOf(o, PPREFIX)); },
    clear() { return getAll().then((o) => new Promise((r) => { try { chrome.storage.local.remove(Object.keys(o).filter((k) => k.startsWith(PPREFIX)), r); } catch (e) { r(); } })); },
    remove(id) { try { chrome.storage.local.remove(PPREFIX + id); } catch (e) { /* noop */ } },
  };
  $('mon-try').addEventListener('click', () => { if (window.__miniWalkMonitor) window.__miniWalkMonitor.toggle(); else miniWalkMonitor({ store: practiceStore }); });
  showTable();
})();
