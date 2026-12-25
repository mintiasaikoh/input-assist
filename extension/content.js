// ミニガイド：ページ側の起動役（対象システムのページでは自動で読み込まれ、普段は何もしないで待つ）
// ・アイコン／ショートカットで開閉
// ・再生の途中で画面が切り替わったら、自動で続きを再生（ブックマークレットのようにクリックし直さなくてよい）
// ・ガイドは拡張機能の保存領域（chrome.storage.local）に保存。対象システムのサブドメインやタブをまたいで共有される
(() => {
  if (window.__miniWalkExt) return;
  window.__miniWalkExt = true;

  const KEY = 'miniwalk.guides.v1';
  const SKEY = 'miniwalk.play.v1';
  // 自分が保存した内容（の控え）。保存の知らせが自分に返ってきたときに、他のタブの変更と取り違えないため
  const mine = new Set();

  const load = () => new Promise((resolve) => {
    try { chrome.storage.local.get(KEY, (o) => resolve(o && Array.isArray(o[KEY]) ? o[KEY] : null)); }
    catch (e) { resolve(null); }
  });
  const save = (guides) => {
    const json = JSON.stringify(guides);
    mine.add(json);
    if (mine.size > 50) mine.delete(mine.values().next().value);
    try { chrome.storage.local.set({ [KEY]: JSON.parse(json) }); } catch (e) { /* 拡張機能の再読み込み直後など */ }
  };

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
    if (window.__miniWalk) return Promise.resolve(window.__miniWalk);
    if (starting) return starting;
    starting = (async () => {
      let guides = await load();
      if (!guides) {
        // ブックマークレット版でこのページに保存していたガイドがあれば引き継ぐ（元のデータは消さない）
        try {
          const old = JSON.parse(localStorage.getItem(KEY) || 'null');
          if (Array.isArray(old) && old.length) { guides = old; save(old); }
        } catch (e) { /* noop */ }
      }
      miniWalk(null, { guides: guides || [], save, session, auto });
      starting = null;
      return window.__miniWalk;
    })();
    return starting;
  }

  // 再生の途中で画面が切り替わった → 自動で続きから
  try { if (sessionStorage.getItem(SKEY)) start(); } catch (e) { /* noop */ }

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || msg.type !== 'miniwalk-toggle') return;
    if (window.__miniWalk) window.__miniWalk.toggle();
    else start();
  });

  // ---------- 監視モード（診断用）----------
  // 練習ページ（拡張機能のオプション）でオンにすると、対象システムの画面（manifest の matches に合うページ）を開くたびに自動で監視する
  const MKEY = 'miniwalk.monitor.enabled';
  const MPREFIX = 'miniwalk.monitor.run.';
  const monitorStore = {
    put(id, run) { try { chrome.storage.local.set({ [MPREFIX + id]: run }); } catch (e) { /* noop */ } },
    all() {
      return new Promise((resolve) => {
        try { chrome.storage.local.get(null, (o) => resolve(Object.keys(o || {}).filter((k) => k.startsWith(MPREFIX)).map((k) => o[k]))); }
        catch (e) { resolve([]); }
      });
    },
    clear() {
      return this.all().then((runs) => new Promise((resolve) => {
        try { chrome.storage.local.remove(runs.map((r) => MPREFIX + r.id), resolve); } catch (e) { resolve(); }
      }));
    },
    remove(id) { try { chrome.storage.local.remove(MPREFIX + id); } catch (e) { /* noop */ } },
  };
  // manifest の matches（例：https://*.ariba.com/*）に合うページか（アイコンで差し込んだ他のページでは監視しない）
  function matchesManifest() {
    try {
      const pats = chrome.runtime.getManifest().content_scripts.flatMap((c) => c.matches || []);
      return pats.some((p) => {
        const m = /^(\*|https?):\/\/([^/]+)(\/.*)$/.exec(p);
        if (!m) return false;
        const [, scheme, hostPat] = m;
        if (scheme !== '*' && location.protocol !== scheme + ':') return false;
        const h = location.hostname;
        if (hostPat === '*') return true;
        if (hostPat.startsWith('*.')) { const base = hostPat.slice(2); return h === base || h.endsWith('.' + base); }
        return h === hostPat;
      });
    } catch (e) { return false; }
  }
  const AUTO = matchesManifest();
  function setMonitor(on) {
    if (on && !window.__miniWalkMonitor && typeof miniWalkMonitor === 'function') miniWalkMonitor({ store: monitorStore });
    if (!on && window.__miniWalkMonitor) window.__miniWalkMonitor.destroy();
  }
  if (AUTO) {
    try { chrome.storage.local.get(MKEY, (o) => { if (o && o[MKEY]) setMonitor(true); }); } catch (e) { /* noop */ }
  }

  // 別のタブで編集したガイドを反映
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && AUTO && changes[MKEY]) setMonitor(!!changes[MKEY].newValue);
    if (area !== 'local' || !changes[KEY]) return;
    const v = changes[KEY].newValue;
    const json = JSON.stringify(v);
    if (mine.has(json)) { mine.delete(json); return; }
    if (window.__miniWalk && window.__miniWalk.setGuides) window.__miniWalk.setGuides(v);
  });
})();
