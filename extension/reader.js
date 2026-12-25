/*
 * ページの欄名と値を「読むだけ」の処理。
 * ページのスクリプトとは別の場所（isolated world）で動く。
 * 要素の追加、値や属性の書き換え、イベントの発生はしない。
 */
function pageReader() {
  const norm = s => (s || '').normalize('NFKC').replace(/[\s*:：＊]/g, '');
  const show = s => (s || '').replace(/\s+/g, ' ').trim();
  const TYPES = ['text', 'search', 'tel', 'email', 'url', 'number'];
  let crossFrames = 0;

  function roots(root, out) {
    out.push(root);
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) roots(el.shadowRoot, out);
      if (el.tagName === 'IFRAME' || el.tagName === 'FRAME') {
        let d = null;
        try { d = el.contentDocument; } catch (e) { /* 別ドメイン */ }
        if (d) roots(d, out); else crossFrames++;
      }
    }
    return out;
  }
  function visible(el) {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 &&
      el.ownerDocument.defaultView.getComputedStyle(el).visibility !== 'hidden';
  }
  function names(el) {
    const out = [];
    const add = s => { s = show(s); if (s && s.length <= 60) out.push(s); };
    for (const l of el.labels || []) add(l.innerText);
    for (const id of (el.getAttribute('aria-labelledby') || '').split(/\s+/)) {
      if (id) { const n = el.getRootNode().getElementById(id); if (n) add(n.innerText); }
    }
    add(el.getAttribute('aria-label'));
    if (!out.length) {
      // ラベル指定が無いときは、表の左隣のセルの文字を欄名とみなす
      let cell = el.closest('td,th');
      for (let i = 0; cell && i < 3 && !out.length; i++) {
        // 入力欄が複数入ったセルまで広がったら、隣の文字はこの欄の名前ではない
        if (cell.querySelectorAll('input,select,textarea').length > 1) break;
        for (let p = cell.previousElementSibling; p; p = p.previousElementSibling) {
          if (p.querySelector('input,select,textarea')) break;
          if (show(p.innerText)) { add(p.innerText); break; }
        }
        cell = cell.parentElement && cell.parentElement.closest('td,th');
      }
    }
    return [...new Set(out)];
  }
  function fields() {
    crossFrames = 0;
    const list = [];
    for (const r of roots(document, [])) {
      for (const el of r.querySelectorAll('input,textarea')) {
        if (el.tagName === 'INPUT' && !TYPES.includes(el.type)) continue;
        if (visible(el)) list.push({ el, names: names(el) });
      }
    }
    return list;
  }
  function manualReason(el) {
    if (el.disabled || el.readOnly) return 'この欄は入力できない状態です';
    if (el.getAttribute('role') === 'combobox' || el.hasAttribute('aria-haspopup') || el.hasAttribute('list'))
      return '候補から選ぶ欄なので、手で入力してください';
    return '';
  }
  return {
    list() {
      const n = fields().flatMap(f => f.names);
      return { names: [...new Set(n)], crossFrames };
    },
    find(name) {
      const hit = fields().filter(f => f.names.some(n => norm(n) === norm(name)));
      this.el = hit.length === 1 ? hit[0].el : null;
      return {
        count: hit.length, crossFrames,
        value: this.el ? this.el.value : null,
        multiline: !!this.el && this.el.tagName === 'TEXTAREA',
        manual: this.el ? manualReason(this.el) : ''
      };
    },
    // ポップアップなどに隠れていないか
    covered() {
      let el = this.el, r = el.getBoundingClientRect();
      let x = r.left + r.width / 2, y = r.top + r.height / 2;
      for (;;) {
        const top = el.getRootNode().elementFromPoint(x, y);
        if (top !== el) return true;
        const f = el.ownerDocument.defaultView.frameElement;
        if (!f) return false;
        const fr = f.getBoundingClientRect();
        x += fr.left + f.clientLeft; y += fr.top + f.clientTop; el = f;
      }
    },
    focused() { return this.el.isConnected && this.el.getRootNode().activeElement === this.el; },
    value() { return this.el.value; }
  };
}
