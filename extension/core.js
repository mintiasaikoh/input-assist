/*
 * ミニガイド（MiniWalk）— 社内Webシステム向けの手順ガイド
 * ブックマークレットとして実行する。外部ライブラリなし・innerHTML不使用・
 * スタイルはShadow DOM＋CSSOMで当てる（厳しいCSPのページでも動かすため）。
 *
 * BAKED: null のとき「編集版」（localStorageに保存）
 *        ガイド配列のとき「配布版」（中に埋め込まれたガイドを再生するだけ）
 * OPTS : 拡張機能から使うときの設定（省略可）
 *        guides … 最初に読み込むガイド、save(guides) … 保存先（拡張機能の保存領域など）
 *        session … 「値を貼って入力」の途中経過の置き場所（ブラウザを閉じると消える）。{ get(id) → Promise, set(id, v), del(id) }
 */
function miniWalk(BAKED, OPTS) {
  'use strict';
  if (window.__miniWalk) { window.__miniWalk.show(); return; }

  const VIEWER = Array.isArray(BAKED);
  const KEY = 'miniwalk.guides.v1';
  const SKEY = 'miniwalk.play.v1';

  // ---------- 保存 ----------
  const store = (s) => ({
    get(k, d) { try { const v = s.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { s.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    del(k) { try { s.removeItem(k); } catch (e) { /* noop */ } },
  });
  // サンドボックス内などでは localStorage にアクセスするだけで例外になるので守る
  const safe = (f) => { try { return f(); } catch (e) { return null; } };
  const LS = store(safe(() => window.localStorage));
  const SS = store(safe(() => window.sessionStorage));
  const EXT = !!(OPTS && typeof OPTS.save === 'function');
  let guides = VIEWER ? BAKED : EXT ? (Array.isArray(OPTS.guides) ? OPTS.guides : []) : LS.get(KEY, []);
  if (!Array.isArray(guides)) guides = [];
  // 古い形式のデータにもIDと種類を付ける（分岐の行き先はIDで持つ）
  function normalize(list) {
    return list.filter((g) => g && Array.isArray(g.steps)).map((g) => {
      g.id = g.id || uid();
      g.steps.forEach((st) => { st.id = st.id || uid(); st.type = st.type || 'normal'; });
      return g;
    });
  }
  const save = () => { if (VIEWER) return; if (EXT) OPTS.save(guides); else LS.set(KEY, guides); };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  guides = normalize(guides);

  // ---------- DOM ヘルパー ----------
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) {
      for (const k in props) {
        const v = props[k];
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'value') el.value = v;
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (typeof v === 'boolean') el[k] = v;
        else el.setAttribute(k, v);
      }
    }
    for (const c of kids.flat(3)) {
      if (c == null || c === false) continue;
      el.append(c.nodeType ? c : String(c));
    }
    return el;
  }
  const css = (el, o) => { for (const k in o) el.style[k] = o[k]; return el; };
  const px = (n) => Math.round(n) + 'px';

  // ---------- Shadow DOM の土台 ----------
  // ・タグは div ではなく独自の名前（「最後の div」を探すような処理の対象にならないように）
  // ・置き場所は body の外（html 要素の直下）。body の最後の要素を入れ物に使う処理の対象にならないように
  //   （Grammarly などの拡張機能と同じ置き方）
  const host = document.createElement('miniwalk-host');
  host.setAttribute('data-miniwalk', '');
  css(host, { all: 'initial' });
  css(host, { position: 'fixed', left: '0', top: '0', width: '0', height: '0', zIndex: '2147483647', pointerEvents: 'none' });
  const root = host.attachShadow({ mode: 'open' });
  const STYLE = `
:host{all:initial}
*{box-sizing:border-box;font-family:var(--mw-font,"Meiryo UI","Yu Gothic UI","Segoe UI",sans-serif)}
.panel{position:fixed;right:16px;bottom:16px;width:370px;max-height:72vh;display:flex;flex-direction:column;background:#fff;color:var(--mw-ink,#1f2328);border:1px solid #d0d7de;border-radius:var(--mw-rad2,10px);box-shadow:0 8px 28px rgba(0,0,0,.25);pointer-events:auto;font-size:var(--mw-size,13px);line-height:1.5}
.hd{display:flex;align-items:center;gap:6px;padding:8px 10px;background:var(--mw-accent,#0a6ed1);color:#fff;border-radius:var(--mw-rad2,10px) var(--mw-rad2,10px) 0 0;cursor:move;user-select:none}
.hd .t{flex:1;font-weight:bold}
.hd button{background:transparent;color:#fff;border:0;font-size:16px;line-height:1;cursor:pointer;padding:2px 6px;border-radius:4px}
.hd button:hover{background:rgba(255,255,255,.2)}
.bd{padding:10px;overflow:auto;flex:1}
.ft{padding:8px 10px;border-top:1px solid #eaeef2;display:flex;gap:6px;flex-wrap:wrap}
button.b{font-size:12px;padding:5px 10px;border-radius:var(--mw-rad,6px);border:1px solid #c5ccd3;background:#f6f8fa;color:#1f2328;cursor:pointer;white-space:nowrap}
button.b:hover{background:#eaeef2}
button.b:disabled{opacity:.45;cursor:default}
button.p{background:var(--mw-accent,#0a6ed1);border-color:var(--mw-accent,#0a6ed1);color:#fff}
button.p:hover{background:var(--mw-accent,#0a6ed1);filter:brightness(.88)}
button.d{color:#c62828}
button.s{padding:3px 7px}
.row{display:flex;align-items:center;gap:4px;padding:6px 2px;border-bottom:1px solid #f0f2f4}
.row .n{flex:1;min-width:0}
.row .n div{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sub{color:#57606a;font-size:11px}
.i{display:block;width:100%;font-size:13px;padding:5px 7px;border:1px solid #c5ccd3;border-radius:6px;margin:2px 0 10px;color:#1f2328;background:#fff}
textarea.i{min-height:90px;resize:vertical}
.l{font-size:11px;color:#57606a;display:block}
.box{background:#f6f8fa;border:1px solid #eaeef2;border-radius:6px;padding:6px 8px;margin-bottom:10px}
.empty{color:#57606a;padding:12px 2px}
.msg{font-size:12px;margin:4px 0 8px}
.ok{color:#1a7f37}.ng{color:#c62828}
.hl{position:fixed;border:2px solid #ff9800;border-radius:4px;background:rgba(255,152,0,.12);pointer-events:none}
.spot{position:fixed;border-radius:6px;box-shadow:0 0 0 9999px rgba(0,0,0,.45);border:2px solid #ffb300;pointer-events:none;transition:left .15s,top .15s,width .15s,height .15s}
.pop{position:fixed;width:330px;background:#fff;color:var(--mw-ink,#1f2328);border-radius:var(--mw-rad2,10px);box-shadow:0 8px 28px rgba(0,0,0,.3);padding:12px 14px;pointer-events:auto;font-size:var(--mw-size,13px);line-height:1.6}
.pop .ttl{margin:0 0 4px;font-size:14px;font-weight:bold}
.pop .body{white-space:pre-wrap}
.pop .hint{color:var(--mw-accent,#0a6ed1);font-size:12px;margin-top:6px}
.pop .warn{color:#b26a00;font-size:12px;margin-top:6px}
.pop .nav{display:flex;align-items:center;gap:6px;margin-top:10px}
.pop .cnt{flex:1;color:#57606a;font-size:11px}
.tip{position:fixed;left:50%;top:12px;transform:translateX(-50%);background:#1f2328;color:#fff;padding:8px 14px;border-radius:8px;font-size:13px;pointer-events:none;max-width:90vw}
.pill{position:fixed;right:16px;bottom:16px;pointer-events:auto;background:var(--mw-accent,#0a6ed1);color:#fff;border:0;border-radius:20px;padding:8px 14px;font-size:13px;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.25)}
.toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#1a7f37;color:#fff;padding:8px 16px;border-radius:8px;font-size:13px;pointer-events:none}
a.bm{display:inline-block;margin:6px 0;padding:6px 12px;border-radius:6px;background:#fff3cd;border:1px dashed #b26a00;color:#5c3c00;text-decoration:none;font-weight:bold;cursor:grab}
label.ck{display:flex;gap:6px;align-items:center;padding:3px 0}
.ch-row{display:flex;gap:4px;align-items:center;margin-bottom:6px}
.ch-row .i{margin:0;flex:1;min-width:0}
.ch-row input.i{flex:0 0 36%}
.pop .choices{display:flex;flex-direction:column;gap:6px;margin-top:10px}
.pop button.ch{text-align:left;padding:8px 12px;font-size:13px;background:#fff;border-color:var(--mw-accent,#0a6ed1);color:var(--mw-accent,#0a6ed1)}
.pop button.ch:hover{background:#eef5fc}
.pop .val{white-space:pre-wrap;overflow-wrap:anywhere;max-height:120px;overflow:auto;background:#f6f8fa;border:1px solid #eaeef2;border-radius:6px;padding:6px 8px;font-size:14px;font-weight:bold}
.pop .hint.okc{color:#1a7f37;font-weight:bold}
.pop .list{max-height:240px;overflow:auto}
.row.fr{align-items:flex-start}
.sub.ok{color:#1a7f37}.sub.ng{color:#c62828}
.spot.soft{box-shadow:none}
.pop.yield{opacity:.25;pointer-events:none}
`;
  let look = { replaceSync() { /* noop */ } };
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(STYLE);
    look = new CSSStyleSheet();
    root.adoptedStyleSheets = [sheet, look];
  } catch (e) {
    root.append(h('style', { text: STYLE }));
  }
  // 外れたときだけ付け直す（付いているときに動かし直すことはしない）
  const mount = () => { if (!host.isConnected) document.documentElement.append(host); };
  // 万一ページ側のスクリプトがこの入れ物に要素を入れたら（Shadow DOM のため表示されない）、
  // すぐに body の末尾へ戻して表示されるようにし、回数を data-miniwalk-moved に記録する
  let moved = 0;
  const guard = new MutationObserver((recs) => {
    for (const r of recs) {
      for (const n of r.addedNodes) {
        if (n.parentNode !== host) continue;
        (document.body || document.documentElement).append(n);
        moved++;
        host.setAttribute('data-miniwalk-moved', String(moved));
        try { console.warn('[ミニガイド] ページ側の要素がミニガイドの入れ物に入ったので、body に戻しました', n); } catch (e) { /* noop */ }
      }
    }
  });
  guard.observe(host, { childList: true });
  // ミニガイドのパネル上のクリック・キー入力・フォーカスを対象システムに伝えない
  // （モーダルの「外側クリックで閉じる」「Escで閉じる」、Enterでの送信などが反応しないように）
  ['mousedown', 'mouseup', 'click', 'dblclick', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'keydown', 'keyup', 'keypress',
    'focusin', 'focusout', 'input', 'change', 'wheel', 'contextmenu'].forEach((t) => root.addEventListener(t, (e) => e.stopPropagation()));
  mount();

  // ---------- 画面内の要素の扱い ----------
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const ATTRS = ['name', 'aria-label', 'title', 'placeholder', 'alt', 'type', 'role', 'data-testid'];
  const CLICKABLE = 'a,button,input,select,textarea,label,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=checkbox],[role=radio],[role=combobox],[onclick]';

  // 同一オリジンのiframeも含めて、触れるwindowを全部集める
  function wins() {
    const out = [];
    (function walk(w) {
      try { if (!w.document || !w.document.documentElement) return; } catch (e) { return; }
      out.push(w);
      for (let i = 0; i < w.frames.length; i++) walk(w.frames[i]);
    })(window);
    return out;
  }
  // 画面側の、開いている Shadow DOM の中も含めた検索の起点（文書と shadowRoot）。描き直しが無い間は使い回す
  let rootCache = null, rootAt = 0;
  function roots() {
    const now = Date.now();
    if (rootCache && now - rootAt < 400) return rootCache;
    const out = [];
    const walk = (r) => { out.push(r); for (const el of r.querySelectorAll('*')) if (el.shadowRoot && el !== host) walk(el.shadowRoot); };
    for (const w of wins()) { try { walk(w.document); } catch (e) { /* noop */ } }
    rootCache = out; rootAt = Date.now();
    return out;
  }
  const deepTarget = (e) => (e.composedPath && e.composedPath()[0]) || e.target;
  const shadowHost = (el) => { const r = el.getRootNode(); return r && r.host && r.host !== host ? r.host : null; };
  const isActive = (el) => el.getRootNode().activeElement === el;
  const isOurs = (e) => (e.composedPath ? e.composedPath().includes(host) : host.contains(e.target));

  // iframe内の要素も、トップ画面の座標に直して返す
  function rectOf(el) {
    const r = el.getBoundingClientRect();
    let x = r.left, y = r.top;
    let w = el.ownerDocument.defaultView;
    while (w && w !== window) {
      let fe = null;
      try { fe = w.frameElement; } catch (e) { break; }
      if (!fe) break;
      const fr = fe.getBoundingClientRect();
      x += fr.left + fe.clientLeft;
      y += fr.top + fe.clientTop;
      w = w.parent;
    }
    return { left: x, top: y, width: r.width, height: r.height };
  }
  const visible = (el) => {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  // 自動生成っぽいID（対象システムの "_5ddhqb" など）は使わない
  function stableId(id) {
    if (!id || id.length > 40 || /^[^A-Za-z]/.test(id) || /\d{3,}/.test(id)) return null;
    if (/\d/.test(id) && id.length <= 10) return null;
    return id;
  }
  function textOf(el) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'input') {
      const t = (el.getAttribute('type') || '').toLowerCase();
      return ['button', 'submit', 'reset'].includes(t) ? norm(el.value).slice(0, 80) : '';
    }
    if (tag === 'select' || tag === 'textarea') return '';
    const t = norm(el.textContent), sh = shadowHost(el);
    // <ui5-button> のような部品は、文字が外側の要素に付いている
    return (t || (sh && buttonish(el) ? norm(sh.textContent) : '')).slice(0, 80);
  }
  const stripColon = (t) => t.replace(/\s*[:：]\s*$/, '');
  // ボタン・リンク類（表示文字そのものが名前になる部品）
  function buttonish(el) {
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute('role');
    return tag === 'a' || tag === 'button' || role === 'button' || role === 'link' || role === 'menuitem' || role === 'tab'
      || (tag === 'input' && /^(button|submit|reset|image)$/i.test(el.getAttribute('type') || ''));
  }
  // 入力欄などのラベル。画面によってはプルダウン・ラジオ・チェックボックスも div で作られ、
  // 左側のセルに「承認状況:」のような末尾がコロンのラベルが付くので、それも拾う
  function labelOf(el, asField) {
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute('role');
    const formish = asField || /^(input|select|textarea)$/.test(tag) || role === 'combobox' || role === 'textbox' || role === 'listbox' || el.getAttribute('contenteditable') === 'true';
    if (buttonish(el)) return '';
    const d = el.getRootNode(), sh = shadowHost(el);
    if (formish) {
      if (el.id) {
        try {
          const l = d.querySelector('[for="' + CSS.escape(el.id) + '"]');
          if (l && norm(l.textContent)) return stripColon(norm(l.textContent)).slice(0, 60);
        } catch (e) { /* noop */ }
      }
      const lab = el.closest('label');
      if (lab && norm(lab.textContent)) return stripColon(norm(lab.textContent)).slice(0, 60);
      const lb = el.getAttribute('aria-labelledby');
      if (lb) {
        const t = norm(lb.split(/\s+/).map((i) => d.getElementById && d.getElementById(i)).filter(Boolean).map((x) => x.textContent).join(' '));
        if (t) return stripColon(t).slice(0, 60);
      }
    }
    // 表レイアウトの入力画面: 同じ行の左側セルの文字
    const td = el.closest('td,th');
    if (td) {
      for (let p = td.previousElementSibling; p; p = p.previousElementSibling) {
        const t = norm(p.textContent);
        if (!t) continue;
        // 入力欄以外（div のプルダウンなど）は、左側が「ラベルらしい」ときだけ使う（一覧表の隣のセルを拾わないため）
        if (formish || /[:：]$/.test(t) || p.tagName === 'TH' || /label/i.test(p.className || '')) return stripColon(t).slice(0, 60);
        return '';
      }
    }
    // Shadow DOM の中の入力欄は、外側の部品（<ui5-input> など）に付いたラベルを使う
    return sh && formish ? labelOf(sh, true) || norm(sh.getAttribute('accessible-name') || '') : '';
  }

  function pathOf(el) {
    const parts = [];
    for (let e = el; e && e.nodeType === 1 && e.tagName !== 'BODY' && e.tagName !== 'HTML' && parts.length < 12; e = e.parentElement || shadowHost(e)) {
      let i = 1;
      for (let s = e.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === e.tagName) i++;
      parts.unshift(e.tagName.toLowerCase() + ':' + i);
    }
    return parts.join('>');
  }
  function pathSim(a, b) {
    if (!a || !b) return 0;
    const x = a.split('>'), y = b.split('>');
    let n = 0;
    while (n < x.length && n < y.length && x[x.length - 1 - n] === y[y.length - 1 - n]) n++;
    return n / Math.max(x.length, y.length);
  }
  function sameDocCandidates(doc, tag) {
    return roots().filter((r) => r === doc || r.ownerDocument === doc).flatMap((r) => Array.from(r.querySelectorAll(tag))).filter(visible);
  }
  // 左隣のセル、または直前に並ぶ要素の短い文字（「購入先」のような項目名）。
  // ラベルの末尾に「:」が無い画面や、表ではなく div で並べた画面でも欄を見分けるための弱い手がかり
  function rowOf(el) {
    if (buttonish(el)) return '';
    const pick = (p) => { const t = norm(p.textContent); return t ? (t.length <= 40 ? stripColon(t) : '') : null; };
    const td = el.closest('td,th');
    if (td) {
      for (let p = td.previousElementSibling; p; p = p.previousElementSibling) { const t = pick(p); if (t !== null) return t; }
      return '';
    }
    let a = el;
    for (let i = 0; i < 3 && a && !/^(BODY|HTML)$/.test(a.tagName); i++, a = a.parentElement) {
      for (let p = a.previousElementSibling; p; p = p.previousElementSibling) { const t = pick(p); if (t !== null) return t; }
    }
    return '';
  }
  const cursorPointer = (el) => { try { return el.ownerDocument.defaultView.getComputedStyle(el).cursor === 'pointer'; } catch (e) { return false; } };
  // 値を選ぶ・入れる「欄」らしい部品か（ボタンではなく、操作でき、ラベルか項目名がある）
  function isField(el) {
    const tag = el.tagName.toLowerCase();
    if (buttonish(el) || tag === 'td' || tag === 'th') return false;
    const interactive = el.matches(CLICKABLE) || el.hasAttribute('tabindex') || cursorPointer(el);
    return interactive && !!(labelOf(el) || rowOf(el));
  }
  // カーソルが指マークになる部品の一番外側（文字の span ではなく、プルダウン全体の div を選ぶため）
  function pointerRoot(el) {
    const cur = (e) => { try { return e.ownerDocument.defaultView.getComputedStyle(e).cursor; } catch (x) { return ''; } };
    if (cur(el) !== 'pointer') return null;
    let r = el;
    while (r.parentElement && !/^(BODY|HTML|TD|TH|TR|TBODY|TABLE|FORM)$/.test(r.parentElement.tagName) && cur(r.parentElement) === 'pointer') r = r.parentElement;
    return r;
  }
  function describe(el) {
    const attrs = {};
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v && v.length < 100) attrs[a] = v;
    }
    const tag = el.tagName.toLowerCase();
    const label = labelOf(el);
    // ラジオボタンの選択肢のように同じ部品が並んでいるときは、それぞれの表示文字で見分ける
    const cls0 = (x) => String(x.className || '').split(/\s+/)[0];
    const opt = !!el.parentElement && Array.from(el.parentElement.children).filter((c) => c.tagName === el.tagName && cls0(c) === cls0(el)).length > 1;
    // div のプルダウンなどは選んだ値が表示文字になるので、ラベルがあるときは表示文字を手がかりにしない
    const valueLike = !!label && !buttonish(el) && !opt;
    const text = valueLike ? '' : textOf(el);
    const same = sameDocCandidates(el.ownerDocument, tag).filter((c) => (valueLike ? labelOf(c) === label : textOf(c) === text));
    const row = label ? '' : rowOf(el);
    return { tag, text, label, row, field: isField(el), id: stableId(el.id), attrs, path: pathOf(el), nth: Math.max(0, same.indexOf(el)), opt };
  }
  function scoreOf(el, d) {
    let s = 0, max = 0;
    if (d.id) { max += 8; s += el.id === d.id ? 8 : -2; }
    if (d.text) {
      max += 6;
      const t = textOf(el);
      if (t === d.text) s += 6;
      else if (t && (t.includes(d.text) || d.text.includes(t))) s += 2;
      else s -= 4;
    }
    if (d.label) {
      max += 5;
      const l = labelOf(el);
      if (l === d.label) s += 5;
      else if (l && (l.includes(d.label) || d.label.includes(l))) s += 2;
      else s -= 2;
    }
    if (d.row) {
      max += 4;
      s += rowOf(el) === d.row ? 4 : -3;
    }
    for (const k in d.attrs) {
      const w = k === 'type' || k === 'role' ? 1 : 4;
      max += w;
      s += el.getAttribute(k) === d.attrs[k] ? w : -1;
    }
    max += 3;
    s += pathSim(pathOf(el), d.path) * 3;
    return { s, max };
  }
  // 記録時の特徴に一番近い要素を探す（IDが変わっても文字・ラベル・属性・位置で当てる）
  function resolve(d) {
    if (!d) return null;
    // 表示文字で見つからないときは、ラベルだけで探し直す（古い記録や、値で表示が変わる部品のため）
    return search(d) || (d.text && (d.label || d.row) && !d.opt ? search(Object.assign({}, d, { text: '', nth: 0 })) : null);
  }
  function search(d) {
    let best = [], bestS = -Infinity, max = 1;
    for (const w of wins()) {
      let list;
      try { list = sameDocCandidates(w.document, d.tag); } catch (e) { continue; }
      for (const el of list) {
        if (host.contains(el)) continue;
        const r = scoreOf(el, d);
        max = r.max;
        if (r.s > bestS + 1e-6) { bestS = r.s; best = [el]; }
        else if (Math.abs(r.s - bestS) <= 1e-6) best.push(el);
      }
    }
    if (!best.length || bestS < max * 0.55) return null;
    return best[Math.min(d.nth || 0, best.length - 1)] || best[0];
  }

  const TAGJA = { a: 'リンク', button: 'ボタン', input: '入力欄', select: '選択欄', textarea: '入力欄', img: '画像', label: 'ラベル', td: 'セル', th: '見出し' };
  function summary(t) {
    if (!t) return '説明のみ（画面の要素なし）';
    let kind = TAGJA[t.tag] || t.tag;
    if (t.tag === 'input' && /^(button|submit|reset)$/i.test(t.attrs.type || '')) kind = 'ボタン';
    if (t.tag === 'input' && /^(checkbox|radio)$/i.test(t.attrs.type || '')) kind = t.attrs.type === 'radio' ? 'ラジオボタン' : 'チェックボックス';
    // 選択肢（ラジオの「至急」など）はその文字、欄はラベルか項目名、それ以外は表示文字で呼ぶ
    const name = (t.opt ? t.text : '') || t.label || (t.field ? t.row : '') || t.text || t.attrs['aria-label'] || t.attrs.title || t.attrs.placeholder || t.attrs.name || '';
    return kind + (name ? '「' + name.slice(0, 24) + (name.length > 24 ? '…' : '') + '」' : '');
  }
  function defaultAdvance(el) {
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (tag === 'select' || tag === 'textarea') return 'input';
    if (tag === 'input' && !/^(button|submit|reset|checkbox|radio|image)$/.test(type)) return 'input';
    if (/^(combobox|listbox|textbox)$/.test(el.getAttribute('role') || '')) return 'input';
    // ラベル（または項目名）付きの操作できる欄（対象システムの div のプルダウン・ラジオなど）は値が変わったら進む
    if (isField(el)) return 'input';
    if (el.matches(CLICKABLE)) return 'click';
    return 'next';
  }

  // ---------- 小物 ----------
  let toastTimer = null;
  function toast(msg, ms = 2200) {
    const t = h('div', { class: 'toast', text: msg });
    root.append(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.remove(), ms);
  }
  function confirmBtn(label, onYes, cls = 'b d') {
    let armed = false, timer = null;
    const b = h('button', { class: cls, text: label });
    b.addEventListener('click', () => {
      if (armed) { clearTimeout(timer); onYes(); return; }
      armed = true;
      b.textContent = 'もう一度押すと実行';
      timer = setTimeout(() => { armed = false; b.textContent = label; }, 3000);
    });
    return b;
  }
  function flash(el) {
    const r = rectOf(el);
    const f = css(h('div', { class: 'hl' }), { left: px(r.left - 3), top: px(r.top - 3), width: px(r.width + 6), height: px(r.height + 6) });
    root.append(f);
    setTimeout(() => f.remove(), 1500);
  }

  // ---------- パネル ----------
  const title = h('div', { class: 't', text: VIEWER ? 'ガイド' : 'ミニガイド（編集）' });
  const hd = h('div', { class: 'hd' },
    title,
    h('button', { title: '最小化', text: '–', onclick: () => minimize(true) }),
    h('button', { title: '閉じる', text: '×', onclick: () => destroy() }));
  const bd = h('div', { class: 'bd' });
  const ft = h('div', { class: 'ft' });
  const panel = h('div', { class: 'panel' }, hd, bd, ft);
  const pill = h('button', { class: 'pill', text: VIEWER ? 'ガイド' : 'ミニガイド', onclick: () => minimize(false) });
  css(pill, { display: 'none' });
  root.append(panel, pill);

  function minimize(on) {
    css(panel, { display: on ? 'none' : 'flex' });
    css(pill, { display: on ? 'block' : 'none' });
  }
  // ヘッダーをドラッグして移動
  hd.addEventListener('mousedown', (e) => {
    if (e.target.closest('button')) return;
    const r = panel.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    const move = (ev) => {
      css(panel, { left: px(Math.max(0, Math.min(innerWidth - 60, ev.clientX - dx))), top: px(Math.max(0, Math.min(innerHeight - 40, ev.clientY - dy))), right: 'auto', bottom: 'auto' });
    };
    const up = () => { removeEventListener('mousemove', move, true); removeEventListener('mouseup', up, true); };
    addEventListener('mousemove', move, true);
    addEventListener('mouseup', up, true);
    e.preventDefault();
  });

  function view(body, foot) {
    onHome = false;
    const b = [].concat(body).flat(3).filter(Boolean);
    const f = [].concat(foot || []).flat(3).filter(Boolean);
    bd.replaceChildren(...b);
    ft.replaceChildren(...f);
    css(ft, { display: f.length ? 'flex' : 'none' });
  }

  // 一覧
  let onHome = false;
  function home() {
    const rows = guides.map((g) => h('div', { class: 'row' },
      h('div', { class: 'n' }, h('div', { text: g.name || '（無題）' }), h('div', { class: 'sub', text: g.steps.length + ' ステップ' })),
      h('button', { class: 'b p s', text: '再生', disabled: !g.steps.length, onclick: () => startPlay(g, 0) }),
      VIEWER ? null : h('button', { class: 'b s', text: '編集', onclick: () => editGuide(g) })));
    const empty = h('div', { class: 'empty', text: VIEWER ? 'ガイドが入っていません。' : 'まだガイドがありません。「＋ 新しいガイド」から作ります。' });
    view(rows.length ? rows : empty, VIEWER ? [] : [
      h('button', { class: 'b p', text: '＋ 新しいガイド', onclick: () => { const g = { id: uid(), name: '新しいガイド', steps: [] }; guides.push(g); save(); editGuide(g); } }),
      EXT ? h('button', { class: 'b', text: A ? 'CSVから入力' : '値を貼って入力', onclick: fillInput }) : null,
      h('button', { class: 'b', text: '書き出し', disabled: !guides.length, onclick: exportJson }),
      h('button', { class: 'b', text: '読み込み', onclick: importJson }),
      h('button', { class: 'b', text: '配布用を作る', disabled: !guides.length, onclick: distribute }),
    ]);
    onHome = true;
  }

  // ---------- 分岐まわりの共通部品 ----------
  const END = '__end__';
  const hasCond = (s) => !!(s && s.cond && s.cond.items && s.cond.items.length);
  const idxOf = (g, id) => g.steps.findIndex((s) => s.id === id);
  // to: 空=次のステップ / ステップID / END
  function nextIndex(g, i, to) {
    if (to === END) return g.steps.length;
    if (to) { const k = idxOf(g, to); if (k >= 0) return k; }
    return i + 1;
  }
  const COND_KINDS = [
    ['exists', '画面にこの要素がある'],
    ['missing', '画面にこの要素がない'],
    ['value', '入力欄・選択欄の値'],
    ['url', 'URLに文字を含む'],
    ['text', '画面にこの文字がある'],
  ];
  const OPS = [
    ['eq', 'と等しい'], ['neq', 'と等しくない'], ['contains', 'を含む'],
    ['empty', 'が空'], ['notempty', 'が空でない'], ['checked', 'がチェックあり'], ['unchecked', 'がチェックなし'],
  ];
  const NEEDS_VALUE = { eq: 1, neq: 1, contains: 1 };
  const ELEMENT_KINDS = { exists: 1, missing: 1, value: 1 };
  function condSummary(c) {
    const v = norm(c.value);
    const t = c.target ? summary(c.target) : '（要素未選択）';
    switch (c.kind) {
      case 'exists': return t + 'がある';
      case 'missing': return t + 'がない';
      case 'url': return 'URLに「' + v + '」を含む';
      case 'text': return '画面に「' + v + '」がある';
      case 'value':
        if (c.op === 'eq') return t + 'が「' + v + '」';
        if (c.op === 'neq') return t + 'が「' + v + '」以外';
        if (c.op === 'contains') return t + 'に「' + v + '」を含む';
        return t + ((OPS.find((o) => o[0] === c.op) || ['', ''])[1]);
    }
    return '';
  }
  function valuesOf(el) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'select') { const o = el.options[el.selectedIndex]; return [norm(el.value), o ? norm(o.textContent) : '']; }
    if (tag === 'input' || tag === 'textarea') return [norm(el.value)];
    return [norm(el.textContent)];
  }
  const isEmptyEl = (el, vs) => (el.tagName === 'SELECT' ? !norm(el.value) : vs.every((x) => !x));
  function evalItem(c) {
    try {
      const v = norm(c.value);
      if (c.kind === 'url') return !!v && location.href.toLowerCase().includes(v.toLowerCase());
      if (c.kind === 'text') return !!v && wins().some((w) => norm(w.document.body && w.document.body.textContent).includes(v));
      const el = resolve(c.target);
      if (c.kind === 'exists') return !!el;
      if (c.kind === 'missing') return !el;
      if (!el) return false;
      if (c.op === 'checked') return !!el.checked;
      if (c.op === 'unchecked') return !el.checked;
      const vs = valuesOf(el);
      if (c.op === 'eq') return vs.includes(v);
      if (c.op === 'neq') return !vs.includes(v);
      if (c.op === 'contains') return vs.some((x) => x.toLowerCase().includes(v.toLowerCase()));
      if (c.op === 'empty') return isEmptyEl(el, vs);
      if (c.op === 'notempty') return !isEmptyEl(el, vs);
    } catch (e) { /* noop */ }
    return false;
  }
  function evalCond(cond) {
    const r = cond.items.map(evalItem);
    return cond.mode === 'any' ? r.some(Boolean) : r.every(Boolean);
  }
  function currentValueText(el) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'select') { const o = el.options[el.selectedIndex]; return o && norm(el.value) ? norm(o.textContent) : ''; }
    if (tag === 'input' && /^(checkbox|radio)$/i.test(el.type)) return '';
    if (tag === 'input' || tag === 'textarea') return norm(el.value);
    return '';
  }
  // 行き先の選択欄（空=次のステップへ）
  function destSelect(g, selfId, value, onchange, name) {
    const sel = h('select', { class: 'i', name, onchange: (e) => onchange(e.target.value) },
      h('option', { value: '', text: '次のステップへ' }),
      g.steps.map((s, k) => (s.id === selfId ? null : h('option', { value: s.id, text: 'ステップ' + (k + 1) + '：' + (s.title || '（タイトルなし）').slice(0, 20) }))),
      h('option', { value: END, text: 'ガイド終了' }));
    sel.value = value && (value === END || idxOf(g, value) >= 0) ? value : '';
    return sel;
  }
  function stepTags(g, s) {
    const tags = [];
    if (s.type === 'choice') tags.push('質問：' + (s.choices || []).length + '択');
    if (hasCond(s)) tags.push('条件あり');
    if (s.type !== 'choice' && s.next) tags.push(s.next === END ? '→終了' : '→' + ((idxOf(g, s.next) + 1) || '?'));
    return tags.length ? '［' + tags.join('・') + '］ ' : '';
  }
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const newStep = (o) => Object.assign({ id: uid(), type: 'normal', target: null, title: '', body: '', advance: 'next', cond: null, next: null }, o);

  // ガイド編集
  function editGuide(g) {
    const name = h('input', { class: 'i', value: g.name, oninput: (e) => { g.name = e.target.value; save(); } });
    const rows = g.steps.map((s, i) => h('div', { class: 'row' },
      h('div', { class: 'n' },
        h('div', { text: (i + 1) + '. ' + (s.type === 'choice' ? '◆ ' : '') + (s.title || '（タイトルなし）') }),
        h('div', { class: 'sub', text: stepTags(g, s) + summary(s.target) })),
      h('button', { class: 'b s', text: '↑', title: '上へ', disabled: i === 0, onclick: () => { g.steps.splice(i - 1, 0, g.steps.splice(i, 1)[0]); save(); editGuide(g); } }),
      h('button', { class: 'b s', text: '↓', title: '下へ', disabled: i === g.steps.length - 1, onclick: () => { g.steps.splice(i + 1, 0, g.steps.splice(i, 1)[0]); save(); editGuide(g); } }),
      h('button', { class: 'b s', text: '編集', onclick: () => editStep(g, i, clone(s)) }),
      h('button', { class: 'b s', text: '▶', title: 'ここから再生', onclick: () => startPlay(g, i) })));
    view([
      h('label', { class: 'l', text: 'ガイド名' }), name,
      h('label', { class: 'l', text: 'ステップ' }),
      rows.length ? rows : h('div', { class: 'empty', text: '「要素を選んで追加」を押して、画面のボタンや入力欄をクリックしてください。' }),
    ], [
      h('button', { class: 'b p', text: '＋ 要素を選んで追加', onclick: () => pickThen(g, null, null) }),
      h('button', { class: 'b', text: '＋ 説明だけ', onclick: () => editStep(g, null, newStep()) }),
      h('button', { class: 'b', text: '＋ 質問（分岐）', onclick: () => editStep(g, null, newStep({ type: 'choice', choices: [{ label: 'はい', to: '' }, { label: 'いいえ', to: '' }] })) }),
      h('button', { class: 'b', text: '▶ 最初から', disabled: !g.steps.length, onclick: () => startPlay(g, 0) }),
      h('button', { class: 'b', text: '← 一覧', onclick: home }),
      confirmBtn('ガイド削除', () => { guides = guides.filter((x) => x !== g); save(); home(); }),
    ]);
  }

  function pickThen(g, idx, draft) {
    startPick((el) => {
      if (!el) { draft ? editStep(g, idx, draft) : editGuide(g); return; }
      const d = draft || newStep({ advance: defaultAdvance(el) });
      d.target = describe(el);
      if (d.type !== 'choice' && !draft) d.advance = defaultAdvance(el);
      editStep(g, idx, d);
    });
  }

  // ステップ編集（d は下書き。保存を押すまで本体は変えない）
  function editStep(g, idx, d) {
    d.type = d.type || 'normal';
    const isChoice = d.type === 'choice';
    const kind = h('select', { class: 'i', name: 'kind', onchange: (e) => {
      d.type = e.target.value;
      if (d.type === 'choice' && !(d.choices && d.choices.length)) d.choices = [{ label: 'はい', to: '' }, { label: 'いいえ', to: '' }];
      editStep(g, idx, d);
    } },
      h('option', { value: 'normal', text: '通常のステップ' }),
      h('option', { value: 'choice', text: '質問（選んだ答えで分岐）' }));
    kind.value = d.type;
    const ttl = h('input', { class: 'i', name: 'title', value: d.title || '', placeholder: isChoice ? '例：カタログに載っている品目ですか？' : '例：品目を追加します', oninput: (e) => { d.title = e.target.value; } });
    const body = h('textarea', { class: 'i', name: 'body', value: d.body || '', placeholder: isChoice ? '補足があれば書きます（なくてもOK）' : '例：「カタログ以外の品目」をクリックして、品名と金額を入れます。', oninput: (e) => { d.body = e.target.value; } });
    const msg = h('div', { class: 'msg' });

    // 進め方・このあと（通常） / 選択肢（質問）
    let flow;
    if (!isChoice) {
      const adv = h('select', { class: 'i', name: 'advance', disabled: !d.target, onchange: (e) => { d.advance = e.target.value; } },
        h('option', { value: 'next', text: '「次へ」ボタンで進む' }),
        h('option', { value: 'click', text: '対象をクリックしたら進む' }),
        h('option', { value: 'input', text: '対象に入力・選択したら進む' }));
      adv.value = d.target ? (d.advance || 'next') : 'next';
      flow = [
        h('label', { class: 'l', text: '進め方' }), adv,
        h('label', { class: 'l', text: 'このあと' }), destSelect(g, d.id, d.next, (v) => { d.next = v || null; }, 'next'),
      ];
    } else {
      d.choices = d.choices || [];
      flow = [
        h('label', { class: 'l', text: '選択肢と行き先' }),
        h('div', { class: 'box' },
          d.choices.map((c, k) => h('div', { class: 'ch-row' },
            h('input', { class: 'i', name: 'choice-label', value: c.label || '', placeholder: '答え', oninput: (e) => { c.label = e.target.value; } }),
            h('span', { class: 'sub', text: '→' }),
            destSelect(g, d.id, c.to, (v) => { c.to = v; }, 'choice-to'),
            h('button', { class: 'b s d', text: '×', title: 'この選択肢を消す', onclick: () => { d.choices.splice(k, 1); editStep(g, idx, d); } }))),
          h('button', { class: 'b s', text: '＋ 選択肢', onclick: () => { d.choices.push({ label: '', to: '' }); editStep(g, idx, d); } })),
      ];
    }

    // 表示条件
    const items = (d.cond && d.cond.items) || [];
    const mode = h('select', { class: 'i', name: 'cond-mode', onchange: (e) => { d.cond.mode = e.target.value; } },
      h('option', { value: 'all', text: 'すべて満たすとき表示' }),
      h('option', { value: 'any', text: 'どれか1つ満たすとき表示' }));
    if (d.cond) mode.value = d.cond.mode || 'all';
    const condBox = h('div', { class: 'box' },
      items.length ? null : h('div', { class: 'sub', text: '条件なし（いつも表示）' }),
      items.length > 1 ? mode : null,
      items.map((c, k) => h('div', { class: 'row' },
        h('div', { class: 'n' }, h('div', { text: condSummary(c) })),
        h('button', { class: 'b s d', text: '×', onclick: () => { d.cond.items.splice(k, 1); if (!d.cond.items.length) d.cond = null; editStep(g, idx, d); } }))),
      h('div', { class: 'sub', text: items.length ? '満たさないときはこのステップを飛ばします。' : '' }),
      h('button', { class: 'b s', text: '＋ 条件', onclick: () => editCond(g, idx, d, { kind: 'value', target: null, op: 'eq', value: '' }) }));

    view([
      h('label', { class: 'l', text: '種類' }), kind,
      h('label', { class: 'l', text: isChoice ? '対象（任意：枠で示したい要素）' : '対象' }),
      h('div', { class: 'box' },
        h('div', { text: d.target ? summary(d.target) : (isChoice ? '要素なし（画面中央に質問を出す）' : summary(null)) }),
        h('div', null,
          h('button', { class: 'b s', text: d.target ? '選び直す' : '要素を選ぶ', onclick: () => pickThen(g, idx, d) }), ' ',
          d.target ? h('button', { class: 'b s', text: '見つかるか確認', onclick: () => {
            const el = resolve(d.target);
            if (el) { msg.className = 'msg ok'; msg.textContent = 'この画面で見つかりました（オレンジ枠）。'; flash(el); }
            else { msg.className = 'msg ng'; msg.textContent = 'この画面では見つかりません。'; }
          } }) : null, ' ',
          d.target ? h('button', { class: 'b s', text: '対象を外す', onclick: () => { d.target = null; editStep(g, idx, d); } }) : null),
        msg),
      h('label', { class: 'l', text: isChoice ? '質問' : 'タイトル' }), ttl,
      h('label', { class: 'l', text: '説明（改行できます）' }), body,
      flow,
      h('label', { class: 'l', text: '表示条件' }), condBox,
    ], [
      h('button', { class: 'b p', text: '保存', onclick: () => {
        const step = newStep(clone(d));
        step.title = norm(step.title) ? step.title.trim() : '';
        if (step.type === 'choice') { step.choices = (step.choices || []).filter((c) => norm(c.label)); delete step.next; delete step.advance; }
        else { delete step.choices; if (!step.target) step.advance = 'next'; }
        if (!hasCond(step)) step.cond = null;
        if (idx == null) g.steps.push(step); else g.steps[idx] = step;
        save(); editGuide(g);
      } }),
      h('button', { class: 'b', text: 'キャンセル', onclick: () => editGuide(g) }),
      idx == null ? null : confirmBtn('削除', () => { g.steps.splice(idx, 1); save(); editGuide(g); }),
    ]);
  }

  // 条件の追加
  function editCond(g, idx, d, c) {
    const kind = h('select', { class: 'i', name: 'cond-kind', onchange: (e) => { c.kind = e.target.value; editCond(g, idx, d, c); } },
      COND_KINDS.map(([v, t]) => h('option', { value: v, text: t })));
    kind.value = c.kind;
    const needEl = !!ELEMENT_KINDS[c.kind];
    const op = h('select', { class: 'i', name: 'cond-op', onchange: (e) => { c.op = e.target.value; editCond(g, idx, d, c); } },
      OPS.map(([v, t]) => h('option', { value: v, text: '…' + t })));
    op.value = c.op;
    const showValue = c.kind === 'url' || c.kind === 'text' || (c.kind === 'value' && NEEDS_VALUE[c.op]);
    const val = h('input', { class: 'i', name: 'cond-value', value: c.value || '', placeholder: c.kind === 'url' ? '例：/Buyer/Main' : c.kind === 'text' ? '例：承認待ち' : '例：外注費', oninput: (e) => { c.value = e.target.value; } });
    const msg = h('div', { class: 'msg' });
    view([
      h('label', { class: 'l', text: '条件の種類' }), kind,
      needEl ? [
        h('label', { class: 'l', text: '見る要素' }),
        h('div', { class: 'box' },
          h('div', { text: c.target ? summary(c.target) : '（まだ選んでいません）' }),
          h('button', { class: 'b s', text: c.target ? '選び直す' : '要素を選ぶ', onclick: () => startPick((el) => {
            if (el) {
              c.target = describe(el);
              if (c.kind === 'value' && !norm(c.value)) {
                c.value = currentValueText(el);
                if (/^(checkbox|radio)$/i.test(el.type || '')) c.op = el.checked ? 'checked' : 'unchecked';
              }
            }
            editCond(g, idx, d, c);
          }) })),
      ] : null,
      c.kind === 'value' ? [h('label', { class: 'l', text: '比べ方' }), op] : null,
      showValue ? [h('label', { class: 'l', text: '文字' }), val] : null,
      msg,
    ], [
      h('button', { class: 'b p', text: '追加', onclick: () => {
        if (needEl && !c.target) { msg.className = 'msg ng'; msg.textContent = '見る要素を選んでください。'; return; }
        if (showValue && !norm(c.value)) { msg.className = 'msg ng'; msg.textContent = '文字を入れてください。'; return; }
        const item = { kind: c.kind, target: needEl ? c.target : null, op: c.kind === 'value' ? c.op : null, value: showValue ? norm(c.value) : '' };
        d.cond = d.cond || { mode: 'all', items: [] };
        d.cond.items.push(item);
        editStep(g, idx, d);
      } }),
      h('button', { class: 'b', text: '今の画面で判定', onclick: () => {
        if (needEl && !c.target) { msg.className = 'msg ng'; msg.textContent = '見る要素を選んでください。'; return; }
        const ok = evalItem({ kind: c.kind, target: c.target, op: c.op, value: c.value });
        msg.className = 'msg ' + (ok ? 'ok' : 'ng');
        msg.textContent = ok ? '今の画面では「満たす」です。' : '今の画面では「満たさない」です。';
      } }),
      h('button', { class: 'b', text: 'キャンセル', onclick: () => editStep(g, idx, d) }),
    ]);
  }

  // ---------- 要素ピック ----------
  let picker = null;
  function startPick(done) {
    minimize(true);
    css(pill, { display: 'none' });
    const hl = h('div', { class: 'hl' });
    const tip = h('div', { class: 'tip', text: 'ガイドを付けたい場所をクリック（↑↓キーで範囲を広げる・狭める／Escで中止）' });
    root.append(hl, tip);
    let cur = null, base = null;
    const show = (el) => {
      cur = el;
      const r = rectOf(el);
      css(hl, { left: px(r.left - 2), top: px(r.top - 2), width: px(r.width + 4), height: px(r.height + 4), display: 'block' });
      tip.textContent = summary(describe(el)) + ' を選択中 — クリックで決定（↑↓で範囲調整／Escで中止）';
    };
    const block = (e) => { if (isOurs(e)) return; e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };
    const onMove = (e) => {
      const t = deepTarget(e);
      if (isOurs(e) || !t || t.nodeType !== 1) return;
      if (t === base) return;
      base = t;
      show(base.closest(CLICKABLE) || pointerRoot(base) || base);
    };
    const onClick = (e) => { if (isOurs(e)) return; block(e); if (cur) finish(cur); };
    const onKey = (e) => {
      if (e.key === 'Escape') { block(e); finish(null); }
      else if (e.key === 'ArrowUp' && cur && cur.parentElement && !/^(BODY|HTML)$/.test(cur.parentElement.tagName)) { block(e); show(cur.parentElement); }
      else if (e.key === 'ArrowDown' && cur && base && cur !== base && cur.contains(base)) {
        block(e);
        let x = base;
        while (x.parentElement && x.parentElement !== cur) x = x.parentElement;
        show(x);
      }
    };
    const evs = [['mousemove', onMove], ['click', onClick], ['mousedown', block], ['mouseup', block], ['pointerdown', block], ['pointerup', block], ['dblclick', block], ['contextmenu', block], ['submit', block], ['keydown', onKey]];
    const ws = wins();
    ws.forEach((w) => evs.forEach(([n, f]) => w.addEventListener(n, f, true)));
    function finish(el) {
      ws.forEach((w) => evs.forEach(([n, f]) => { try { w.removeEventListener(n, f, true); } catch (e) { /* noop */ } }));
      hl.remove(); tip.remove(); picker = null;
      minimize(false);
      done(el);
    }
    picker = { cancel: () => finish(null) };
  }


  // ---------- 画面側に合わせる・道を譲る（どれも画面を読むだけ）----------
  const rgb = (c) => { const m = /rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+))?/.exec(c || ''); return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const contrastWhite = (c) => 1.05 / (lum(c) + 0.05);
  // 画面の文字・主なボタンの色・角の丸みを読み取り、ミニガイド側（Shadow DOMの中）にだけ当てる
  function borrowLook() {
    try {
      const cs = (el) => el.ownerDocument.defaultView.getComputedStyle(el);
      const v = {};
      const field = sameDocCandidates(document, 'td')[0] || sameDocCandidates(document, 'label')[0] || document.body;
      const f = cs(field);
      // 文字が無い環境の既定（Times など）は借りない
      if (f.fontFamily && !/^"?(times|serif|ms p?gothic|initial)/i.test(f.fontFamily)) v.font = f.fontFamily;
      const size = parseFloat(f.fontSize); if (size) v.size = Math.max(12, Math.min(15, size)) + 'px';
      const ink = rgb(f.color); if (ink && ink.a === 1 && contrastWhite(ink) >= 7) v.ink = f.color;
      // 主なボタン＝白文字が読める濃さの、色味のある背景のボタンのうち一番多い色
      const tally = {};
      const btns = ['button', 'a', 'input', 'div', 'span'].flatMap((t) => sameDocCandidates(document, t).filter(buttonish)).slice(0, 300);
      for (const b of btns) {
        const s = cs(b), c = rgb(s.backgroundColor);
        if (!c || c.a < 1 || Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) < 40 || contrastWhite(c) < 4.5) continue;
        const k = s.backgroundColor; (tally[k] = tally[k] || { n: 0, r: s.borderTopLeftRadius }).n++;
      }
      const top = Object.keys(tally).sort((a, b) => tally[b].n - tally[a].n)[0];
      if (top) v.accent = top;
      const rad = parseFloat(top ? tally[top].r : btns[0] ? cs(btns[0]).borderTopLeftRadius : '');
      if (!isNaN(rad)) { v.rad = Math.min(8, rad) + 'px'; v.rad2 = Math.min(12, rad + 4) + 'px'; }
      look.replaceSync(':host{' + Object.keys(v).map((k) => '--mw-' + k + ':' + v[k].replace(/[;{}]/g, '')).join(';') + '}');
    } catch (e) { /* 読み取れなければ既定の見た目のまま */ }
  }

  // 画面側が新しく出した「手前に浮いている要素」（メニュー・候補の一覧・カレンダー・モーダルなど）
  const POPROLE = '[role=dialog],[role=alertdialog],[role=listbox],[role=menu],[role=tooltip],[role=grid][aria-modal],dialog,[popover]';
  let fresh = new Set(), floats = new Set(), lastScan = 0;
  function noteMutations(recs) {
    for (const r of recs) {
      if (r.type === 'childList') r.addedNodes.forEach((n) => { if (n.nodeType === 1 && n !== host) fresh.add(n); });
      else if (r.type === 'attributes' && r.target !== host && /^(style|class|open|hidden|aria-hidden)$/.test(r.attributeName)) fresh.add(r.target);
    }
    if (fresh.size > 500) fresh = new Set([...fresh].slice(-500));
  }
  function isFloat(el) {
    if (!el.isConnected || !visible(el)) return false;
    const s = el.ownerDocument.defaultView.getComputedStyle(el);
    if (s.visibility === 'hidden' || s.opacity === '0' || !/^(fixed|absolute)$/.test(s.position)) return false;
    if (!(parseInt(s.zIndex, 10) >= 1) && !el.matches(POPROLE)) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 40 && r.height >= 20 && !(r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9);
  }
  function scanFloats() {
    const now = Date.now();
    if (now - lastScan < 180) return;
    lastScan = now;
    let n = 0;
    for (const top of fresh) {
      if (!top.isConnected) continue;
      for (const el of [top, ...top.querySelectorAll('*')]) { if (++n > 4000) break; if (isFloat(el)) floats.add(el); }
    }
    fresh.clear();
    for (const r of roots()) { try { r.querySelectorAll(POPROLE).forEach((el) => { if (isFloat(el)) floats.add(el); }); } catch (e) { /* noop */ } }
    for (const el of floats) if (!isFloat(el)) floats.delete(el);
  }
  // 対象が中に入っているもの（モーダルの中の欄を案内しているときなど）は、避ける相手にしない
  const holds = (outer, el) => { for (let e = el; e; e = e.parentElement || (e.getRootNode().host || null)) if (e === outer) return true; return false; };
  const floatRects = () => [...floats].filter((f) => !play.el || !holds(f, play.el)).map(rectOf);

  // 画面側がブラウザの最前面（top layer）を使っているときだけ、ミニガイドも同じ層に出す
  let layer = '';
  function syncTopLayer() {
    let tops = [];
    try { tops = roots().filter((r) => r.ownerDocument !== null ? r.ownerDocument === document : r === document).flatMap((r) => [...r.querySelectorAll(':popover-open,dialog:modal')]).filter((e) => e !== host); } catch (e) { return; }
    const key = tops.map((e) => { if (!topIds.has(e)) topIds.set(e, ++topSeq); return topIds.get(e); }).join();
    if (key === layer) return;
    layer = key;
    try {
      if (host.matches(':popover-open')) host.hidePopover();
      if (key) { host.setAttribute('popover', 'manual'); host.showPopover(); } else host.removeAttribute('popover');
    } catch (e) { /* 使えないブラウザ */ }
  }
  const topIds = new WeakMap(); let topSeq = 0;

  // ---------- 再生 ----------
  // 表示条件の判定は、画面の描き直しが落ち着くまで待つ：
  //   最低 SETTLE_MIN ミリ秒待ち、そのあと画面の変化が QUIET ミリ秒止まったら判定（最長 SETTLE_MAX）
  const SETTLE_MIN = 1500, SETTLE_MAX = 6000, QUIET = 600;
  let play = null;
  let playToken = 0;
  // 画面の変化を見張るだけ（MutationObserverは観察専用で、画面は変えない）
  let lastMut = 0;
  const mo = typeof MutationObserver === 'function' ? new MutationObserver((recs) => { lastMut = Date.now(); if (Date.now() - rootAt > 100) rootCache = null; noteMutations(recs); }) : null;
  function startPlay(g, i, hist) {
    stopPlay();
    if (!g.steps.length) return;
    minimize(true);
    css(pill, { display: 'none' });
    const spot = h('div', { class: 'spot' });
    const pop = h('div', { class: 'pop' });
    root.append(spot, pop);
    play = { g, i: -1, el: null, spot, pop, since: 0, lastTry: 0, ws: new Set(), timer: null, hist: Array.isArray(hist) ? hist.slice() : [], waiting: false };
    lastMut = Date.now();
    fresh.clear(); floats.clear();
    borrowLook();
    listenAll();
    play.timer = setInterval(tick, 200);
    enter(i, true);
  }
  function wait(on) {
    play.waiting = on;
    css(play.spot, { display: on ? 'none' : 'block' });
    css(play.pop, { display: on ? 'none' : 'block' });
  }
  // ステップ n に入る。表示条件を満たさなければ飛ばして次へ
  function enter(n, settle) {
    const tok = ++playToken;
    const g = play.g;
    let hops = 0;
    const attempt = (idx, started) => {
      if (!play || tok !== playToken) return;
      if (idx >= g.steps.length) { finishPlay(); return; }
      idx = Math.max(0, idx);
      const s = g.steps[idx];
      if (!hasCond(s) || evalCond(s.cond)) { show(idx); return; }
      const t = Date.now() - started;
      const settling = started && t < SETTLE_MAX && (t < SETTLE_MIN || Date.now() - lastMut < QUIET);
      if (settling) { wait(true); setTimeout(() => attempt(idx, started), 200); return; }
      if (++hops > g.steps.length + 5) { stopPlay(); minimize(false); toast('条件の設定がループしています'); return; }
      // 飛ばした先も同じ待ち時間の枠の中で判定する（落ち着いていればすぐ判定）
      attempt(idx + 1, started);
    };
    attempt(n, settle ? Date.now() : 0);
  }
  function show(idx, stay) {
    wait(false);
    play.i = idx;
    play.stay = !!stay;
    if (play.hist[play.hist.length - 1] !== idx) play.hist.push(idx);
    if (play.hist.length > 200) play.hist = play.hist.slice(-200);
    renderStep();
  }
  const savePos = (i) => {
    if (play.g.fill) {
      // 値は画面側の保存場所に置かず、拡張機能のメモリ上にだけ置く
      if (OPTS.session) OPTS.session.set(play.g.id, { g: Object.assign({}, play.g, { steps: play.g.steps.map((x) => Object.assign({}, x, { picked: undefined })) }) });
      SS.set(SKEY, { fill: play.g.id, i, hist: play.hist });
    } else if (i < play.g.steps.length) SS.set(SKEY, { gid: play.g.id, i, hist: play.hist, viewer: VIEWER });
    else SS.del(SKEY);
  };
  // 対象の操作が終わったので次へ（同じステップで二重に進まない）
  function advanceFromTarget() {
    const at = play.i;
    if (play.advancing === at) return;
    play.advancing = at;
    const s = play.g.steps[at];
    // 画面遷移しても、再起動時に「次のステップ」から再開できるよう先に保存
    savePos(nextIndex(play.g, at, s.next));
    setTimeout(() => { if (play && play.i === at && !play.waiting) go(); }, 350);
  }
  const PLAY_EVENTS = ['click', 'change', 'pointerdown', 'focusin', 'input'];
  const onPlayEvent = (e) => {
    if (!play || play.waiting || isOurs(e)) return;
    if (play.auto) return;
    if (play.g.fill) { onFillEvent(e); return; }
    if (e.type === 'focusin' || e.type === 'input') return;
    const s = play.g.steps[play.i];
    if (!s || s.type === 'choice' || !s.target || !play.el) return;
    if (!(e.composedPath ? e.composedPath().includes(play.el) : play.el.contains(e.target))) return;
    if (s.advance === 'click') {
      // 押した瞬間に描き直すボタンはクリックの合図が来ないので、押したことを覚えておく
      if (e.type === 'pointerdown') { play.downAt = Date.now(); play.downEl = play.el; }
      else if (e.type === 'click') advanceFromTarget();
    } else if (s.advance === 'input' && e.type === 'change') advanceFromTarget();
  };
  // スクロールや大きさの変更には、描画のタイミングですぐ追従する
  let raf = 0;
  const onMoveView = () => {
    if (raf || !play) return;
    raf = requestAnimationFrame(() => { raf = 0; if (play && !play.waiting && visible(play.el)) place(rectOf(play.el), false, play.side); });
  };
  function listenAll() {
    // 画面側の Shadow DOM の中の変化も見張る（観察だけ）
    if (mo) for (const r of roots()) if (r.host && !play.ws.has(r)) { play.ws.add(r); try { mo.observe(r, { subtree: true, childList: true, attributes: true, characterData: true }); } catch (e) { /* noop */ } }
    for (const w of wins()) {
      if (play.ws.has(w)) continue;
      play.ws.add(w);
      PLAY_EVENTS.forEach((t) => w.addEventListener(t, onPlayEvent, true));
      ['scroll', 'resize'].forEach((t) => w.addEventListener(t, onMoveView, { capture: true, passive: true }));
      if (mo) { try { mo.observe(w.document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }); } catch (e) { /* noop */ } }
    }
  }
  // 値の比較用（自作プルダウンは表示文字、入力欄・選択欄は値）
  function valueKey(el) {
    if (el.tagName === 'INPUT' && /^(checkbox|radio)$/i.test(el.type || '')) return 'c:' + el.checked;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return 'v:' + valuesOf(el).join('|');
    // div の部品：表示文字、選択状態を表す属性・クラス、中に隠れた入力欄の値
    const parts = [norm(el.textContent)];
    for (const a of ['aria-checked', 'aria-selected', 'aria-pressed']) { const v = el.getAttribute(a); if (v != null) parts.push(a + '=' + v); }
    parts.push((el.className && typeof el.className === 'string' ? el.className.split(/\s+/) : []).filter((c) => /select|check|active/i.test(c)).sort().join(' '));
    el.querySelectorAll('input,select,textarea').forEach((x) => parts.push(/^(checkbox|radio)$/i.test(x.type || '') ? String(x.checked) : x.value));
    return 't:' + parts.join('|');
  }
  // 「入力・選択したら進む」：変更の合図が出ない部品（自作プルダウンなど）のために値の変化も見張る
  function watchValue(el) {
    const k = valueKey(el);
    if (play.snap === undefined) { play.snap = k; return; }
    if (k === play.snap) { play.changed = 0; return; }
    // 文字を打っている途中は進めない（欄から離れたら進む）
    const typing = isActive(el) && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(checkbox|radio)$/i.test(el.type || '')));
    if (typing) return;
    if (++play.changed >= 2) advanceFromTarget();
  }
  function renderStep() {
    const { g, i, pop } = play;
    const s = g.steps[i];
    play.el = null; play.since = Date.now(); play.lastTry = 0; play.scrolled = false;
    play.snap = undefined; play.changed = 0; play.advancing = -1; play.downAt = 0; play.downEl = null; play.tried = false;
    savePos(i);
    const isChoice = s.type === 'choice';
    const choices = isChoice ? (s.choices || []).filter((c) => norm(c.label)) : [];
    const last = !isChoice && nextIndex(g, i, s.next) >= g.steps.length;
    const hint = !isChoice && s.target && s.advance === 'click' ? '▶ 枠の中をクリックすると次へ進みます'
      : !isChoice && s.target && s.advance === 'input' ? '▶ 入力・選択すると次へ進みます' : null;
    play.warn = h('div', { class: 'warn' });
    css(play.warn, { display: 'none' });
    if (s.fill) { renderFill(s); tick(); return; }
    if (s.check) { play.checkKey = null; tick(); return; }
    pop.replaceChildren(...[
      h('div', { class: 'ttl', text: s.title || g.name }),
      s.body ? h('div', { class: 'body', text: s.body }) : null,
      choices.length ? h('div', { class: 'choices' }, choices.map((c) => h('button', { class: 'b ch', text: c.label, onclick: () => enter(nextIndex(g, i, c.to), true) }))) : null,
      hint ? h('div', { class: 'hint', text: hint }) : null,
      play.warn,
      h('div', { class: 'nav' },
        h('div', { class: 'cnt', text: 'ステップ ' + (i + 1) + ' / ' + g.steps.length }),
        h('button', { class: 'b', text: '戻る', disabled: play.hist.length < 2, onclick: back }),
        choices.length ? null : h('button', { class: 'b p', text: last ? '完了' : (hint ? 'スキップ' : '次へ'), onclick: () => go(1) }),
        h('button', { class: 'b', text: '終了', onclick: () => { stopPlay(); minimize(false); } })),
    ].filter(Boolean));
    tick();
  }
  function go() {
    if (!play) return;
    const s = play.g.steps[play.i];
    if (play.g.fill) { ++playToken; show(fillNext(play.i)); return; }
    enter(nextIndex(play.g, play.i, s && s.type !== 'choice' ? s.next : null), true);
  }
  function back() {
    if (!play || play.hist.length < 2) return;
    ++playToken;
    play.hist.pop();
    show(play.hist.pop(), true);
  }
  function finishPlay() {
    stopPlay();
    minimize(false);
    toast('ガイド完了');
  }
  function tick() {
    if (!play || play.waiting || play.i < 0) return;
    mount();
    listenAll();
    scanFloats();
    syncTopLayer();
    if (play.auto) { place(play.el && visible(play.el) ? rectOf(play.el) : null, false, true); return; }
    const s = play.g.steps[play.i];
    if (s.check) {
      if (Date.now() - play.lastTry > 500) { play.lastTry = Date.now(); renderCheck(); }
      place(play.el && visible(play.el) ? rectOf(play.el) : null, false);
      return;
    }
    if (!s.target && !s.fill) { place(null, false); return; }
    let el = play.el;
    if (!visible(el)) {
      el = play.el = null;
      const now = Date.now();
      if (now - play.lastTry > 500) {
        play.lastTry = now;
        el = play.el = s.fill ? fillEl(s) : resolve(s.target);
        if (el && !play.scrolled) {
          play.scrolled = true;
          const r = rectOf(el);
          if (r.top < 0 || r.top + r.height > innerHeight || r.left < 0 || r.left + r.width > innerWidth) {
            try { el.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch (e) { /* noop */ }
          }
        }
      }
    }
    // 押した直後に対象が消えた＝押した瞬間に画面が描き直された → クリックしたとみなす
    if (s.type !== 'choice' && s.advance === 'click' && play.downEl && !play.downEl.isConnected && Date.now() - play.downAt < 2000) {
      play.downEl = null;
      advanceFromTarget();
    }
    if (el && s.type !== 'choice' && s.advance === 'input') watchValue(el);
    if (s.fill) {
      if (el) {
        fillWatch(el);
        // すでに入力位置がある欄なら、クリックを待たずに用意する
        if (!s.done && !play.copied && !play.tried && pasteable(el) && isActive(el)) { play.tried = true; fillCopy(); }
        place(rectOf(el), false, play.side = true);
      } else { place(null, true); if (play.lastTry && Date.now() - play.since > 600) fillMissing(s); }
      return;
    }
    if (el) { css(play.warn, { display: 'none' }); place(rectOf(el), false, play.side = /^(INPUT|TEXTAREA)$/.test(el.tagName) && !buttonish(el) || el.tagName === 'SELECT'); }
    else {
      place(null, true);
      if (Date.now() - play.since > 5000) {
        play.warn.textContent = s.type === 'choice'
          ? '枠で示す要素はこの画面にありませんが、答えを選んで進めます。'
          : 'この画面では対象が見つかりません。画面を確認するか「次へ」で飛ばしてください。';
        css(play.warn, { display: 'block' });
      }
    }
  }
  // side: 次の欄や、入力欄の下に出る候補（履歴）を隠さないよう、できれば右か左に出す
  function place(r, notFound, side) {
    const { spot, pop } = play;
    const vw = innerWidth, vh = innerHeight, M = 10, P = 4;
    const pw = pop.offsetWidth || 330, ph = pop.offsetHeight || 160;
    const avoid = floatRects();
    const clampX = (x) => Math.max(M, Math.min(vw - pw - M, x)), clampY = (y) => Math.max(M, Math.min(vh - ph - M, y));
    const spots = [];   // 出す場所の候補（良い順）
    if (!r) {
      css(spot, notFound ? { display: 'none' } : { display: 'block', left: px(vw / 2), top: px(vh / 2), width: '0px', height: '0px', borderWidth: '0px' });
      spots.push([(vw - pw) / 2, Math.max(M, (vh - ph) / 2)]);
    } else {
      css(spot, { display: 'block', left: px(r.left - P), top: px(r.top - P), width: px(r.width + P * 2), height: px(r.height + P * 2), borderWidth: '2px' });
      const x = clampX(r.left), y = clampY(r.top - P);
      const down = r.top + r.height + P + M, up = r.top - P - M - ph, right = r.left + r.width + P + M, left = r.left - P - M - pw;
      const ud = [down + ph <= vh ? [x, down] : null, up >= 0 ? [x, up] : null];
      const lr = [right + pw <= vw ? [right, y] : null, left >= 0 ? [left, y] : null];
      spots.push(...(side ? [...lr, ...ud] : [...ud, ...lr]).filter(Boolean));
      if (!spots.length) spots.push([x, y]);
    }
    const hit = (p, q) => p[0] < q.left + q.width && p[0] + pw > q.left && p[1] < q.top + q.height && p[1] + ph > q.top;
    // 四隅は、画面側のポップアップから逃げるときだけ使う
    const all = avoid.length ? [...spots, [vw - pw - M, M], [M, M], [vw - pw - M, vh - ph - M], [M, vh - ph - M]].map((p) => [clampX(p[0]), clampY(p[1])]) : spots;
    const free = all.find((p) => !avoid.some((q) => hit(p, q)) && !(r && avoid.length && hit(p, r)));
    const at = free || spots[0];
    // 逃げ場が無ければ、薄くしてクリックも画面側に通す
    pop.classList.toggle('yield', !free && avoid.length > 0);
    spot.classList.toggle('soft', avoid.length > 0);
    css(pop, { left: px(at[0]), top: px(at[1]) });
  }
  function stopPlay() {
    SS.del(SKEY);
    ++playToken;
    if (!play) return;
    if (play.auto) play.auto.stop = true;
    if (play.g.fill && OPTS.session) OPTS.session.del(play.g.id);
    clearInterval(play.timer);
    if (layer) { layer = ''; try { host.hidePopover(); host.removeAttribute('popover'); } catch (e) { /* noop */ } }
    play.ws.forEach((w) => { if (w.host) return; ['scroll', 'resize'].forEach((t) => { try { w.removeEventListener(t, onMoveView, true); } catch (e) { /* noop */ } }); PLAY_EVENTS.forEach((t) => { try { w.removeEventListener(t, onPlayEvent, true); } catch (e) { /* noop */ } }); });
    if (mo) mo.disconnect();
    play.spot.remove(); play.pop.remove();
    play = null;
  }

  // ---------- 値を貼って入力 ----------
  // AIなどが作った「欄名と値」を受け取り、欄を枠で示して値をクリップボードに用意する。
  // 貼り付け（Ctrl+V）と提出は人が行う。画面側の値の書き換え・フォーカス移動・クリックはしない。
  const FILL_NAME = ['項目', '項目名', '欄名', '欄', 'name', 'field'];
  const FILL_VALUE = ['値', '内容', 'value'];
  const FILL_LINE = ['行', '行番号', '明細番号', 'no', 'no.', '#', 'line'];
  const FILL_META = ['quote', 'page', 'note', 'tax', '根拠', 'ページ', '根拠の条文'];
  const lower = (s) => norm(String(s).normalize('NFKC')).toLowerCase();
  // 欄名の比較用：全角半角・空白・コロン・必須マークの違いは無視する
  const nameKey = (s) => String(s || '').normalize('NFKC').replace(/[（(]必須[)）]/g, '').replace(/[\s*:：※]/g, '').toLowerCase();
  // 値の比較用：1200000 と 1,200,000、2027-04-01 と 2027/4/1 は同じとみなす
  function canon(v, oneLine) {
    let s = String(v == null ? '' : v).replace(/\r\n?/g, '\n').trim();
    if (oneLine) s = norm(s);
    const t = s.normalize('NFKC').replace(/^[¥\\]\s*|\s*(円|JPY)$/g, '');
    let m = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(t);
    if (m) return 'd:' + m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
    if (/^-?(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(t)) {
      const n = t.replace(/,/g, '');
      return 'n:' + (n.includes('.') ? n.replace(/\.?0+$/, '') : n);
    }
    return 's:' + s;
  }

  // 貼られた文字 → [{ name, line, value, quote, page, note }]
  function parseFill(text) {
    const out = [];
    const find = (o, keys) => { const k = Object.keys(o).find((x) => keys.includes(lower(x))); return k === undefined ? undefined : o[k]; };
    const push = (name, v, line, more) => {
      name = norm(String(name).replace(/\*\*|`/g, ''));
      if (!name) return;
      const e = Object.assign({ name, line: line || 0, value: '', quote: '', page: '', note: '' }, more);
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        e.value = v.value == null ? (v['値'] == null ? '' : v['値']) : v.value;
        e.quote = v.quote || v['根拠'] || '';
        e.page = v.page || v['ページ'] || '';
        e.note = [v.note, v.tax].filter(Boolean).join('／');
      } else e.value = v == null || Array.isArray(v) ? '' : v;
      e.value = String(e.value);
      if (/^(null|なし|不明)$/i.test(e.value.trim())) e.value = '';
      out.push(e);
    };
    const rows = (list) => list.forEach((o, i) => {
      if (!o || typeof o !== 'object') return;
      const nm = find(o, FILL_NAME), hasV = Object.keys(o).some((k) => FILL_VALUE.includes(lower(k)));
      const ln = parseInt(find(o, FILL_LINE), 10);
      const more = { quote: String(o.quote || o['根拠'] || ''), page: String(o.page || o['ページ'] || ''), note: String(o.note || '') };
      if (nm !== undefined && hasV) { push(nm, find(o, FILL_VALUE), ln || 0, more); return; }
      for (const k in o) if (![...FILL_LINE, ...FILL_META].includes(lower(k))) push(k, o[k], ln || i + 1, more);
    });

    const a = text.search(/[[{]/), b = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
    if (a >= 0 && b > a) {
      try {
        const data = JSON.parse(text.slice(a, b + 1));
        if (Array.isArray(data)) rows(data);
        else for (const k in data) { if (Array.isArray(data[k])) rows(data[k]); else push(k, data[k]); }
        return out;
      } catch (e) { /* 下で判定 */ }
    }
    // JSONのつもりなのに読めないもの（途中で切れた・崩れた）を、普通の文として読まない
    if (/^\s*[{[]|```\s*json/im.test(text)) return null;
    // Markdownの表
    const cells = (l) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').replace(/<br\s*\/?>/gi, '\n').replace(/\*\*|`/g, '').trim());
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes('|') && /^[\s|:-]*-[\s|:-]*$/.test(lines[i + 1] || '')) {
        const head = cells(lines[i]);
        const list = [];
        for (i += 2; i < lines.length && lines[i].includes('|'); i++) {
          const o = {}; cells(lines[i]).forEach((c, k) => { if (head[k]) o[head[k]] = c; }); list.push(o);
        }
        i--;
        rows(list);
      } else {
        // 「欄名：値」の行
        const m = /^\s*(?:[-*・]\s+)?(.{1,40}?)\s*[:：]\s*(.+)$/.exec(lines[i].replace(/\*\*/g, ''));
        if (m && !/^https?$/i.test(m[1])) push(m[1], m[2]);
      }
    }
    return out;
  }

  // 画面の欄と、その名前の一覧を作る（読むだけ）
  const FIELDS = 'input,textarea,select,[role=combobox],[role=listbox],[role=textbox],[contenteditable=true],[tabindex]';
  const TEXTISH = /^(text|search|tel|email|url|number|date|month)$/;
  function fillFields() {
    const out = [];
    for (const rt of roots()) {
      let list;
      try {
        list = Array.from(rt.querySelectorAll(FIELDS)).filter((el) => {
          if (host.contains(el) || (el.shadowRoot && el.shadowRoot.querySelector('input,textarea,select')) || !visible(el) || buttonish(el) || /^(TD|TH|TR|TABLE|A)$/.test(el.tagName)) return false;
          if (el.tagName === 'INPUT') return TEXTISH.test(el.type);
          if (el.hasAttribute('tabindex') && !el.matches('textarea,select,[role],[contenteditable=true]')) return !el.querySelector(FIELDS);
          return !/^(DIV|SPAN)$/.test(el.tagName) || !el.querySelector('input:not([type=hidden]),textarea,select');
        });
      } catch (e) { continue; }
      for (const el of list) out.push(fillNames(el));
    }
    return out;
  }
  function fillNames(el) {
    const names = [], d = el.getRootNode(), sh = shadowHost(el);
    const add = (t) => { t = norm(t); if (t && t.length <= 60) names.push(t); };
    if (el.labels) for (const l of el.labels) add(l.textContent);
    if (sh && !names.length) { const x = fillNames(sh); x.names.forEach(add); if (names.length || x.col) return { el, names, col: x.col, table: x.table }; }
    if (el.id && !names.length && d.querySelector) { const l = d.querySelector('[for="' + CSS.escape(el.id) + '"]'); if (l) add(l.textContent); }
    add(el.getAttribute('accessible-name'));
    add((el.getAttribute('aria-labelledby') || '').split(/\s+/).map((i) => i && d.getElementById && d.getElementById(i)).filter(Boolean).map((x) => x.textContent).join(' '));
    add(el.getAttribute('aria-label'));
    // 明細表：同じ列の見出し
    let col = '';
    const cell = el.closest('td,th');
    const table = cell && cell.closest('table');
    if (table && cell.parentElement) {
      const at = cell.cellIndex;
      for (const tr of table.rows) {
        if (tr === cell.parentElement) break;
        const c = tr.cells[at];
        if (tr.cells.length === cell.parentElement.cells.length && tr.cells.length > 1 && !tr.querySelector('input,select,textarea')
          && (c.tagName === 'TH' || /head/i.test(tr.className + ' ' + c.className))) { col = norm(c.textContent); break; }
      }
    }
    // 左隣のセルや直前の文字。間に別の欄があるとき・欄が複数入ったかたまりまで広がったときは、この欄の名前とみなさない
    if (!names.length && !col) {
      const many = (x) => x.querySelectorAll('input:not([type=hidden]),select,textarea').length > 1;
      let a = cell || el;
      for (let k = 0; a && k < 4 && !names.length && !/^(BODY|HTML|FORM)$/.test(a.tagName); k++) {
        if (many(a)) break;
        for (let p = a.previousElementSibling; p; p = p.previousElementSibling) {
          if (p.matches('input,select,textarea') || p.querySelector('input:not([type=hidden]),select,textarea')) break;
          if (norm(p.textContent)) { add(p.textContent); break; }
        }
        a = cell ? a.parentElement && a.parentElement.closest('td,th') : a.parentElement;
      }
    }
    if (!names.length && !col) add(el.getAttribute('title') || el.getAttribute('placeholder'));
    return { el, names, col, table };
  }
  // 項目に合う欄。1つに決まらないときは el を返さない
  function fillFind(f, all) {
    const key = nameKey(f.name);
    all = all || fillFields();
    if (!f.line) {
      const hit = all.filter((x) => x.names.some((n) => nameKey(n) === key));
      const c = hit.length ? hit : all.filter((x) => nameKey(x.col) === key);
      return { el: c.length === 1 ? c[0].el : null, count: c.length };
    }
    const byCol = all.filter((x) => nameKey(x.col) === key);
    const c = byCol.length ? byCol : all.filter((x) => x.table && x.names.some((n) => nameKey(n) === key));
    if (new Set(c.map((x) => x.table)).size > 1) return { el: null, count: c.length };
    return { el: c[f.line - 1] ? c[f.line - 1].el : null, count: c[f.line - 1] ? 1 : 0, rows: c.length };
  }
  const fillEl = (s, all) => (s.picked && visible(s.picked) ? s.picked : s.target ? resolve(s.target) : fillFind(s.fill, all).el);
  // カレンダー型の日付欄は貼り付けが効かない
  const pasteable = (el) => /^(INPUT|TEXTAREA)$/.test(el.tagName) && !/^(date|month)$/.test(el.type) && !el.readOnly && !el.disabled
    && el.getAttribute('role') !== 'combobox' && !el.getAttribute('aria-haspopup');
  function fillMatch(el, value) {
    const one = el.tagName !== 'TEXTAREA';
    const want = canon(value, one);
    if (/^(INPUT|TEXTAREA)$/.test(el.tagName)) return canon(el.value, one) === want;
    if (el.tagName === 'SELECT') return valuesOf(el).some((v) => canon(v, true) === want);
    return norm(el.textContent.replace(/[▾▼▿⌄]/g, '')) === norm(value);
  }
  const fillNow = (el) => (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' ? el.value.trim() : currentValueText(el));
  const fillLabel = (f) => (f.line ? '明細' + f.line + '行目：' : '') + f.name;
  const clip = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s);

  let fillText = '';
  function fillInput() {
    const ta = h('textarea', { class: 'i', name: 'fill-text', value: fillText, placeholder: 'CSV、Excelの表、AIが作った結果（JSON、表、「欄名：値」）をここに貼る', oninput: (e) => { fillText = e.target.value; } });
    css(ta, { minHeight: '170px' });
    const msg = h('div', { class: 'msg' });
    const read = (force) => {
      let items = parseCsv(fillText, force);
      if (items === undefined) items = parseFill(fillText);
      if (!items || !items.length) {
        msg.className = 'msg ng';
        msg.textContent = items ? '欄名と値を読み取れませんでした。' : '途中で切れているか、形が崩れています（引用符「"」の閉じ忘れなど）。';
        return;
      }
      fillReview(items.map((f) => Object.assign(f, { on: !!f.value && !f.off })));
    };
    const load = async (file) => { if (!file) return; fillText = await readText(file); ta.value = fillText; read(/\.(csv|tsv)$/i.test(file.name)); };
    ta.addEventListener('dragover', (e) => e.preventDefault());
    ta.addEventListener('drop', (e) => { if (e.dataTransfer.files.length) { e.preventDefault(); load(e.dataTransfer.files[0]); } });
    const pickFile = () => {
      const inp = h('input', { type: 'file', name: 'fill-file', accept: '.csv,.tsv,.txt,.json,.md' });
      css(inp, { display: 'none' });
      inp.addEventListener('change', () => { const f = inp.files && inp.files[0]; inp.remove(); load(f); });
      root.append(inp); inp.click();
    };
    view([
      h('div', { class: 'msg', text: A ? 'CSVを選ぶか、ここにドロップしてください。Excelの表やAIの結果をそのまま貼っても読めます。提出は自分で押します。' : '欄を順に枠で示し、合う値をコピーして用意します。貼り付け（Ctrl+V）と提出は自分で行います。' }),
      ta, msg,
    ], [
      h('button', { class: 'b' + (A ? ' p' : ''), text: 'CSVを選ぶ', onclick: pickFile }),
      h('button', { class: 'b' + (A ? '' : ' p'), text: '読み取る', onclick: () => read(false) }),
      A ? h('button', { class: 'b', text: 'ひな形CSVを保存', title: 'この画面の欄名が入ったCSVを作ります', onclick: () => {
        const c = fillTemplate();
        if (!c) { msg.className = 'msg ng'; msg.textContent = 'この画面には、名前の分かる入力欄がありません。'; return; }
        const a = h('a', { href: URL.createObjectURL(new Blob(['\ufeff' + c], { type: 'text/csv;charset=utf-8' })), download: 'input-template.csv' });
        root.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      } }) : null,
      h('button', { class: 'b', text: 'AIへの指示をコピー', title: 'この画面の欄名を入れた指示文を作ります', onclick: () => {
        const p = fillPrompt();
        if (!p) { msg.className = 'msg ng'; msg.textContent = 'この画面には、名前の分かる入力欄がありません。'; return; }
        copyText(p).then((ok) => { msg.className = 'msg ' + (ok ? 'ok' : 'ng'); msg.textContent = ok ? 'コピーしました。AIに貼り、契約書を添付してください。' : 'コピーできませんでした。'; });
      } }),
      h('button', { class: 'b', text: '← 一覧', onclick: home }),
    ]);
  }
  const uniqNames = (a) => [...new Set(a.map((n) => norm(n.replace(/[*※]/g, '').replace(/\s*[:：]\s*$/, ''))).filter(Boolean))];
  // この画面の欄名を並べたCSV（今入っている値は含めない）
  function fillTemplate() {
    const all = fillFields(), q = (v) => (/[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
    const heads = uniqNames(all.filter((x) => !x.col && x.names.length).map((x) => x.names[0]));
    const cols = uniqNames(all.filter((x) => x.col).map((x) => x.col));
    if (!heads.length && !cols.length) return '';
    return ['項目,行,値', ...heads.map((n) => q(n) + ',,'), ...cols.map((n) => q(n) + ',1,')].join('\r\n') + '\r\n';
  }
  // この画面の欄名を使った、AIへの指示文（入っている値は含めない）
  function fillPrompt() {
    const all = fillFields();
    const uniq = uniqNames;
    const cols = uniq(all.filter((x) => x.col).map((x) => x.col));
    const heads = uniq(all.filter((x) => !x.col && x.names.length).map((x) => x.names[0]));
    if (!cols.length && !heads.length) return '';
    const o = {};
    heads.forEach((n) => { o[n] = { value: null, quote: '', page: null, note: '' }; });
    if (cols.length) o['明細'] = [cols.reduce((r, n) => Object.assign(r, { [n]: null }), { 行: 1 })];
    return '添付の契約書から次の項目を抜き出し、JSONだけを出力してください。\n\n'
      + '- 項目名は一字一句変えない\n- 契約書に書かれていない値は推測せず null にする\n- quote には根拠の文をそのまま写し、page にはページ番号を入れる\n'
      + '- 日付は YYYY-MM-DD、金額と数量は数字だけにする\n- 迷った点は note に書く\n'
      + (cols.length ? '- 明細は1行ごとに分け、行番号を付ける\n' : '') + '\n' + JSON.stringify(o, null, 2);
  }
  function fillReview(items) {
    const all = fillFields();
    const dup = (f) => items.filter((x) => nameKey(x.name) === nameKey(f.name) && x.line === f.line).length > 1;
    const start = h('button', { class: 'b p', text: '入力を始める', onclick: () => {
      const steps = items.filter((f) => f.on && f.value).map((f) => newStep({ title: fillLabel(f), advance: 'fill', fill: { name: f.name, line: f.line, value: f.value, quote: f.quote, page: f.page, note: f.note } }));
      if (!steps.length) return;
      steps.push(newStep({ title: '入力結果の確認', check: true }));
      startPlay({ id: 'fill-' + uid(), name: '値の入力', steps, fill: true }, 0);
      if (A) autoRun();
    } });
    const refresh = () => { const n = items.filter((f) => f.on && f.value).length; start.disabled = !n; start.textContent = (A ? '全部入力（' : '入力を始める（') + n + '件）'; };
    const rows = items.map((f) => {
      const r = fillFind(f, all);
      const st = dup(f) ? ['ng', '同じ項目名が2つあります'] : r.el ? (fillNow(r.el) && !fillMatch(r.el, f.value) ? (r.el.tagName === 'SELECT' ? ['ok', '欄あり（今「' + clip(fillNow(r.el), 14) + '」）'] : ['ng', '上書き（今「' + clip(fillNow(r.el), 14) + '」）']) : ['ok', A && !autoKind(r.el) ? '欄あり（手で選ぶ）' : '欄あり']) : r.count > 1 ? ['ng', '同じ名前の欄が' + r.count + '個']
        : f.line && r.rows ? ['ng', '行が足りません（今' + r.rows + '行）'] : ['ng', 'この画面に欄なし'];
      const cb = h('input', { type: 'checkbox', checked: f.on, disabled: !f.value, 'aria-label': f.name + 'を入力する', onchange: (e) => { f.on = e.target.checked; refresh(); } });
      const val = h(f.value.includes('\n') ? 'textarea' : 'input', { class: 'i', name: 'fill-value', value: f.value, placeholder: '（値なし）', oninput: (e) => { f.value = e.target.value; f.on = !!f.value; cb.disabled = !f.value; cb.checked = f.on; refresh(); } });
      css(val, { margin: '2px 0' });
      const src = [f.page && 'p.' + f.page, f.quote && '「' + clip(f.quote, 60) + '」', f.note && '※' + clip(f.note, 60)].filter(Boolean).join(' ');
      return h('div', { class: 'row fr' }, cb, h('div', { class: 'n' },
        h('div', null, fillLabel(f), ' ', h('span', { class: 'sub ' + st[0], text: st[1] })), val,
        src ? h('div', { class: 'sub', text: src, title: [f.quote, f.note].filter(Boolean).join('\n') }) : null));
    });
    refresh();
    view([h('div', { class: 'msg', text: '元の書類と見比べて、値を直してから始めてください。' }), rows],
      [start, h('button', { class: 'b', text: '← 貼り直す', onclick: fillInput })]);
  }

  // 次に案内する項目（済み・飛ばした項目は除く。無ければ最後の確認）
  function fillNext(from) {
    const st = play.g.steps, n = st.length - 1;
    for (let k = 1; k <= n; k++) { const j = (from + k) % n; if (!st[j].done && !st[j].skipped) return j; }
    return n;
  }
  function fillCopy() {
    const s = play && play.g.steps[play.i];
    if (!s || !s.fill) return;
    const at = play.i, p = play;
    const done = (ok) => {
      if (play !== p || p.i !== at) return;
      p.copied = ok;
      p.hintEl.textContent = ok ? '▶ コピーしました。Ctrl+V で貼ってください' : 'コピーできませんでした。下の「コピー」を押してください';
    };
    try { navigator.clipboard.writeText(s.fill.value).then(() => done(true), () => done(false)); } catch (e) { done(false); }
  }
  // 欄を選んだ・文字が入ったとき（画面側の動きは止めない）
  function onFillEvent(e) {
    const t = deepTarget(e);
    if (!t || t.nodeType !== 1) return;
    const st = play.g.steps;
    if (e.type === 'input' || e.type === 'change') { if (play.el && t === play.el) fillWatch(play.el); return; }
    if (e.type !== 'focusin') return;
    const all = fillFields();
    const j = st.findIndex((s) => { if (!s.fill) return false; const el = fillEl(s, all); return el && (el === t || el.contains(t)); });
    if (j < 0) return;
    const el = fillEl(st[j], all);
    if (fillMatch(el, st[j].fill.value)) return;
    if (j !== play.i) { ++playToken; st[j].skipped = false; show(j); }
    play.el = el;
    if (pasteable(el)) fillCopy();
  }
  function fillWatch(el) {
    const s = play.g.steps[play.i];
    if (!s || !s.fill) return;
    if (fillMatch(el, s.fill.value)) {
      s.done = true;
      play.hintEl.textContent = '✓ 入りました';
      play.hintEl.className = 'hint okc';
      css(play.warn, { display: 'none' });
      if (!play.stay && play.advancing !== play.i) {
        const at = play.advancing = play.i;
        savePos(at);
        setTimeout(() => { if (play && play.i === at && !play.waiting) go(); }, 350);
      }
      return;
    }
    s.done = false; play.stay = false;
    const now = fillNow(el);
    const paste = pasteable(el);
    if (!play.copied || !paste) play.hintEl.textContent = paste ? '▶ この欄をクリックすると、値がコピーされます'
      : /^(date|month)$/.test(el.type) ? '▶ この欄は貼り付けできません。数字を打つか、カレンダーで選んでください' : '▶ この欄は貼り付けできません。候補から選ぶか、画面の操作で入れてください';
    play.warn.textContent = now ? '今は「' + clip(now, 40) + '」が入っています。' + (paste ? 'Ctrl+A で全部選んでから Ctrl+V してください。' : '') : '';
    css(play.warn, { display: now ? 'block' : 'none' });
  }
  function fillMissing(s) {
    const r = fillFind(s.fill);
    play.warn.textContent = r.count > 1 ? '同じ名前の欄が' + r.count + '個あります。「欄を選ぶ」で指定してください。'
      : s.fill.line && r.rows ? '明細が' + r.rows + '行しかありません。画面で行を追加すると、続きを案内します。'
        : 'この画面では欄が見つかりません。画面を進めるか、「欄を選ぶ」で指定してください。';
    css(play.warn, { display: 'block' });
  }
  function fillPick() {
    const s = play.g.steps[play.i], p = play;
    wait(true);
    startPick((el) => {
      if (play !== p) return;
      minimize(true); css(pill, { display: 'none' });
      wait(false);
      if (el && !el.matches(FIELDS)) { const c = el.querySelectorAll('input:not([type=hidden]),textarea,select'); el = c.length === 1 ? c[0] : null; if (!el) toast('入力欄ではないので、選べませんでした'); }
      if (el) { s.target = describe(el); s.picked = el; }
      renderStep();
    });
  }
  function renderFill(s) {
    const f = s.fill, g = play.g, n = g.steps.length - 1;
    play.copied = false;
    play.hintEl = h('div', { class: 'hint' });
    const src = [f.page && 'p.' + f.page, f.quote && '「' + clip(f.quote, 80) + '」', f.note && '※' + clip(f.note, 80)].filter(Boolean).join(' ');
    // ボタンを押しても、画面側の欄から入力位置を奪わない
    const keep = (e) => e.preventDefault();
    const btn = (text, fn, cls) => h('button', { class: cls || 'b', text, onmousedown: keep, onclick: fn });
    play.pop.replaceChildren(
      h('div', { class: 'ttl', text: fillLabel(f) }),
      h('div', { class: 'val', text: f.value }),
      src ? h('div', { class: 'sub', text: '根拠：' + src }) : '',
      play.hintEl, play.warn,
      h('div', { class: 'nav' }, h('div', { class: 'cnt', text: (play.i + 1) + ' / ' + n }), btn('コピー', fillCopy), btn('欄を選ぶ', fillPick)),
      A ? h('div', { class: 'nav' }, h('div', { class: 'cnt' }), btn('残りを自動で入力', autoRun)) : '',
      h('div', { class: 'nav' }, h('div', { class: 'cnt' }),
        h('button', { class: 'b', text: '戻る', disabled: play.hist.length < 2, onmousedown: keep, onclick: back }),
        btn('飛ばす', () => { s.skipped = true; go(); }), btn('終了', () => { stopPlay(); minimize(false); })));
  }
  // 最後の確認：画面の描き直しで値が消えたり変わったりしていないか、全部の欄を読み直す
  function renderCheck() {
    const st = play.g.steps, all = fillFields();
    const list = st.filter((s) => s.fill).map((s) => {
      const el = fillEl(s, all);
      return { s, j: st.indexOf(s), state: !el ? '欄が見えません' : fillMatch(el, s.fill.value) ? 'ok' : fillNow(el) ? '違う値：' + clip(fillNow(el), 30) : '空です' };
    });
    const ng = list.filter((x) => x.state !== 'ok').length;
    const key = list.map((x) => x.state).join('|');
    let el = null;
    if (!ng) {
      const c = roots().flatMap((r) => Array.from(r.querySelectorAll('a,button,input,[role=button]'))).filter((b) => visible(b) && buttonish(b) && /^(提出|提出する|送信|申請|submit)$/i.test(textOf(b)));
      if (c.length === 1) el = c[0];
    }
    play.el = el;
    if (play.checkKey === key) return;
    play.checkKey = key;
    play.pop.replaceChildren(
      h('div', { class: 'ttl', text: ng ? '確認が必要な欄が' + ng + '件あります' : '✓ 全部の欄が合っています' }),
      h('div', { class: 'list' }, list.map((x) => h('div', { class: 'row' },
        h('div', { class: 'n' }, h('div', { text: fillLabel(x.s.fill) }), h('div', { class: 'sub ' + (x.state === 'ok' ? 'ok' : 'ng'), text: x.state === 'ok' ? '✓ ' + clip(x.s.fill.value, 30) : x.state })),
        x.state === 'ok' ? null : h('button', { class: 'b s', text: 'この欄へ', onclick: () => { x.s.done = x.s.skipped = false; ++playToken; show(x.j); } })))),
      h('div', { class: 'hint', text: '内容を見直して、提出は自分で押してください。' }),
      h('div', { class: 'nav' }, h('div', { class: 'cnt' }), h('button', { class: 'b p', text: '終了', onclick: () => { stopPlay(); minimize(false); home(); } })));
  }

  // ---------- CSVの値を自動で入力 ----------
  // 欄を探す・確かめるのはここ（読むだけ）。文字を打つのは background.js（chrome.debugger で Edge に打たせる）。
  // 提出・保存などのボタンは押さない。候補から選ぶ欄は飛ばし、最後に人が入れる。
  const A = EXT ? OPTS.auto : null;
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  function autoKind(el) {
    if (el.disabled || el.readOnly) return '';
    if (el.tagName === 'SELECT') return el.multiple ? '' : 'select';
    if (el.type === 'date') return 'date';
    return pasteable(el) ? 'text' : '';
  }
  // 画面側のポップアップなどに隠れていないか（ミニガイド自身の枠と吹き出しは数えない）
  function covered(el) {
    let r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    for (let e = el; ;) {
      const top = e.getRootNode().elementsFromPoint(x, y).filter((t) => t !== host)[0];
      if (!top || !(top === e || e.contains(top) || (e.labels && [...e.labels].includes(top)))) return true;
      const sh = shadowHost(e);
      if (sh) { e = sh; const t2 = e.getRootNode().elementsFromPoint(x, y).filter((t) => t !== host)[0]; if (t2 !== e && !e.contains(t2)) return true; }
      const f = e.ownerDocument.defaultView.frameElement;
      if (!f) return false;
      const fr = f.getBoundingClientRect();
      x += fr.left + f.clientLeft; y += fr.top + f.clientTop; e = f;
    }
  }
  // 画面側の通信と描き直しが落ち着くまで待つ
  async function settleAuto(p) {
    await pause(150);
    const limit = Date.now() + 40000;
    for (;;) {
      if (play !== p || p.auto.stop) return;
      await A.idle();
      if (Date.now() - lastMut > 120) return;
      if (Date.now() > limit) throw new Error('画面の動きが止まらないので中断しました');
      await pause(60);
    }
  }
  function renderAuto(text) {
    const p = play, total = p.g.steps.length - 1, done = p.g.steps.filter((s) => s.fill && s.done).length;
    p.pop.replaceChildren(
      h('div', { class: 'ttl', text: '自動で入力しています' }),
      h('div', { class: 'hint', text: text || '準備中…' }),
      h('div', { class: 'nav' }, h('div', { class: 'cnt', text: done + ' / ' + total }),
        h('button', { class: 'b', text: '止める', onmousedown: (e) => e.preventDefault(), onclick: () => { p.auto.stop = true; } })));
  }
  async function autoRun() {
    const p = play;
    if (!A || !p || !p.g.fill || p.auto) return;
    p.auto = { stop: false };
    ++playToken;
    p.el = null; renderAuto();
    const st = p.g.steps.filter((s) => s.fill);
    let err = '';
    try {
      await A.start();
      for (let pass = 0; pass < 2; pass++) {
        for (const s of st) {
          if (s.done || s.skipped || s.hand) continue;
          if (play !== p || p.auto.stop) break;
          renderAuto(fillLabel(s.fill));
          await settleAuto(p);
          let el = null;
          for (let k = 0; k < 6 && !(el = fillEl(s)); k++) { rootCache = null; await pause(100); }
          if (!el) { s.hand = true; continue; }
          p.el = el;
          if (fillMatch(el, s.fill.value)) { s.done = true; continue; }
          const kind = autoKind(el);
          if (!kind) { s.hand = true; continue; }
          el.scrollIntoView({ block: 'center', inline: 'nearest' });
          if (covered(el)) { await pause(1000); if (covered(el)) throw new Error('「' + fillLabel(s.fill) + '」の欄が画面のポップアップに隠れています。閉じてから「残りを自動で入力」を押してください'); }
          if (play !== p || p.auto.stop) break;
          window.__mwFillTarget = el;
          const text = el.tagName === 'TEXTAREA' ? s.fill.value.replace(/\r\n?/g, '\n') : norm(s.fill.value);
          await A.type({ kind, text, date: canon(s.fill.value, true).replace(/^d:/, '') });
          if (el.isConnected ? fillMatch(el, s.fill.value) : true) s.done = true; else s.hand = true;
          savePos(p.i);
        }
        if (play !== p || p.auto.stop) break;
        // 描き直しで消えた欄だけ、もう一度だけ入れる（別の値に変わった欄は触らず、最後の確認に出す）
        await settleAuto(p);
        const all = fillFields(); let again = 0;
        for (const s of st) if (s.done) { const el = fillEl(s, all); if (el && !fillMatch(el, s.fill.value) && !fillNow(el)) { s.done = false; again++; } }
        if (!again) break;
      }
      if (play === p && p.auto.stop) err = '止めました';
    } catch (e) { err = String((e && e.message) || e); }
    window.__mwFillTarget = null;
    await A.stop();
    if (play !== p) return;
    p.auto = null; p.el = null;
    st.forEach((s) => { delete s.hand; });
    if (err) toast(err);
    // 残り（候補から選ぶ欄・見つからない欄）は、人が入れる案内に切り替える
    show(fillNext(p.g.steps.length - 2));
  }

  // CSV・Excelからの貼り付け（タブ区切り）→ 表
  function parseTable(text, sep) {
    const rows = []; let row = [], cell = '', q = false;
    text = text.replace(/^\ufeff/, '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"' && !cell) q = true;
      else if (c === sep) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (q) return null;
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
  }
  // 縦並び（項目,値）と横並び（1行目が欄名）のどちらでも読む。カンマやタブの表でなければ undefined
  function parseCsv(text, force) {
    if (!force && /^\s*([[{]|```)|^\s*\|/.test(text)) return undefined;
    const first = text.replace(/^\ufeff/, '').split(/\r?\n/).find((l) => l.trim()) || '';
    const sep = first.includes('\t') ? '\t' : first.includes(',') ? ',' : first.includes(';') && force ? ';' : '';
    if (!sep) return undefined;
    if (!force && sep === ',' && /^[^,]{1,40}[:：]/.test(first)) return undefined;
    const rows = parseTable(text, sep);
    if (!rows) return null;
    const out = [], head = rows[0], low = head.map(lower);
    const add = (name, value, line) => { if (name) out.push({ name: norm(name), line: line || 0, value: value || '', quote: '', page: '', note: '' }); };
    const ni = low.findIndex((c) => FILL_NAME.includes(c)), vi = low.findIndex((c) => FILL_VALUE.includes(c)), li = low.findIndex((c) => FILL_LINE.includes(c));
    if (ni >= 0 && vi >= 0) { rows.slice(1).forEach((r) => add(r[ni], r[vi], li >= 0 ? parseInt(r[li], 10) || 0 : 0)); return out; }
    const all = fillFields(), known = (n) => all.some((x) => nameKey(x.col) === nameKey(n) || x.names.some((m) => nameKey(m) === nameKey(n)));
    // 見出しの無い2列で、1列目が画面の欄名なら縦並び
    if (rows.every((r) => r.length === 2) && rows.filter((r) => known(r[0])).length > head.filter(known).length) { rows.forEach((r) => add(r[0], r[1])); return out; }
    const body = rows.slice(1);
    head.forEach((name, c) => {
      if (!name || FILL_LINE.includes(low[c])) return;
      const isLine = all.some((x) => nameKey(x.col) === nameKey(name)) && !all.some((x) => !x.col && x.names.some((m) => nameKey(m) === nameKey(name)));
      const vals = body.map((r) => r[c] || '');
      if (isLine) { vals.forEach((v, i) => { if (v) add(name, v, li >= 0 ? parseInt(body[i][li], 10) || i + 1 : i + 1); }); return; }
      const uniq = [...new Set(vals.filter(Boolean))];
      add(name, uniq[0] || '', 0);
      if (uniq.length > 1) Object.assign(out[out.length - 1], { note: '行によって値が違います（' + uniq.slice(0, 3).join('、') + (uniq.length > 3 ? '…' : '') + '）', off: true });
    });
    return out;
  }
  // Excelの「CSV」は Shift_JIS のことがある
  async function readText(file) {
    const buf = await file.arrayBuffer();
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { return new TextDecoder('shift_jis').decode(buf); }
  }

  // ---------- 書き出し・読み込み ----------
  function exportJson() {
    const blob = new Blob([JSON.stringify({ app: 'miniwalk', version: 1, guides }, null, 2)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'miniwalk-guides.json' });
    root.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  function importJson() {
    const inp = h('input', { type: 'file', accept: '.json,application/json' });
    css(inp, { display: 'none' });
    inp.addEventListener('change', () => {
      const f = inp.files && inp.files[0];
      inp.remove();
      if (!f) return;
      f.text().then((txt) => {
        let data;
        try { data = JSON.parse(txt); } catch (e) { toast('JSONとして読めませんでした'); return; }
        const list = Array.isArray(data) ? data : data && data.guides;
        if (!Array.isArray(list)) { toast('ガイドが見つかりません'); return; }
        let n = 0;
        for (const g of normalize(list)) {
          const at = guides.findIndex((x) => x.id === g.id);
          if (at >= 0) guides[at] = g; else guides.push(g);
          n++;
        }
        save(); home(); toast(n + ' 件のガイドを読み込みました');
      });
    });
    root.append(inp);
    inp.click();
  }

  // ---------- 配布用ブックマークレット ----------
  function distribute() {
    const picks = new Map(guides.map((g) => [g, true]));
    const out = h('div');
    const make = () => {
      const sel = guides.filter((g) => picks.get(g)).map((g) => ({ id: g.id, name: g.name, steps: g.steps }));
      if (!sel.length) { out.replaceChildren(h('div', { class: 'msg ng', text: '1つ以上選んでください。' })); return; }
      const code = 'javascript:' + encodeURIComponent('void((' + miniWalk.toString() + ')(' + JSON.stringify(sel) + '))');
      const link = h('a', { class: 'bm', href: code, text: '📌 ' + (sel.length === 1 ? sel[0].name : 'ガイド集') });
      link.addEventListener('click', (e) => { e.preventDefault(); toast('クリックではなく、お気に入りバーへドラッグしてください'); });
      const copy = h('button', { class: 'b', text: 'コードをコピー', onclick: () => copyText(code).then((ok) => toast(ok ? 'コピーしました' : 'コピーできませんでした')) });
      out.replaceChildren(
        h('div', { class: 'msg', text: '下のリンクをお気に入りバーへドラッグ、またはコードをコピーしてお気に入りのURL欄に貼り付けてください（' + Math.ceil(code.length / 1024) + ' KB）。' }),
        link, h('div', null, copy));
    };
    view([
      h('div', { class: 'msg', text: '選んだガイドを埋め込んだ「再生専用」のブックマークレットを作ります。同僚はそれをお気に入りに入れて、対象の画面でクリックするだけで使えます。' }),
      guides.map((g) => {
        const cb = h('input', { type: 'checkbox', checked: true, onchange: (e) => picks.set(g, e.target.checked) });
        return h('label', { class: 'ck' }, cb, g.name || '（無題）');
      }),
      out,
    ], [
      h('button', { class: 'b p', text: '作成', onclick: make }),
      h('button', { class: 'b', text: '← 一覧', onclick: home }),
    ]);
  }
  function copyText(t) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t).then(() => true, () => fallback());
    return Promise.resolve(fallback());
    function fallback() {
      const ta = h('textarea', { value: t });
      css(ta, { position: 'fixed', left: '-9999px' });
      root.append(ta); ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { /* noop */ }
      ta.remove();
      return ok;
    }
  }

  // ---------- 起動・終了 ----------
  const keeper = setInterval(mount, 1000);
  function destroy() {
    if (picker) picker.cancel();
    stopPlay();
    clearInterval(keeper);
    guard.disconnect();
    host.remove();
    delete window.__miniWalk;
  }
  window.__miniWalk = {
    show: () => { if (!play && !picker) minimize(false); },
    destroy,
    // 拡張機能のアイコン／ショートカット：開いていれば閉じる、閉じていれば開く
    toggle: () => {
      if (picker) { picker.cancel(); return; }
      if (play) { stopPlay(); minimize(false); return; }
      if (panel.style.display !== 'none') destroy(); else minimize(false);
    },
    // 別のタブで編集されたガイドを反映（一覧を表示中なら描き直す）
    // 編集中・再生中は差し替えない（編集中のデータを失わないため。次に保存した方が残る）
    setGuides: (list) => {
      if (VIEWER || !Array.isArray(list) || !onHome || play || picker) return;
      guides = normalize(list);
      home();
    },
  };

  borrowLook();
  home();
  // 画面遷移で消えたあと、もう一度起動したら続きから再生する
  const resume = SS.get(SKEY, null);
  if (resume && resume.fill) {
    if (EXT && OPTS.session) OPTS.session.get(resume.fill).then((v) => { if (v && v.g && !play) startPlay(v.g, resume.i, resume.hist); });
  } else if (resume && !!resume.viewer === VIEWER) {
    const g = guides.find((x) => x.id === resume.gid);
    if (g) startPlay(g, resume.i, resume.hist);
  }
}
