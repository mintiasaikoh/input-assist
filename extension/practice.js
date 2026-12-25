// 練習用の業務システム風の画面（インストールページと拡張機能の練習ページで共用）
{
// ---- 練習用画面：描画のたびにIDを振り直す（業務システムの動きをまねる）----
const EMPTY = { page: 1, title: '', date: '', account: '', contract: '', open: '', ship: '通常', modal: false, modalPick: '', saved: '', memo: '' };
const fresh = () => ({ items: [], dd: { vendor: '', approval: '', dept: '' } });
const state = Object.assign({}, EMPTY, fresh());
const ACCTS = ['消耗品費', '通信費', '外注費', '保守費'];
const VENDORS = ['A商事', 'Bシステムズ', 'C工業'];
// div で作ったプルダウン（対象システムの Dropdown / Chooser と同じく本物の select ではない）
const DD = { vendor: VENDORS, approval: ['通常承認', '特急承認'], dept: ['経理部', '調達部', '情報システム部'] };
const dd = (key) => `<div class="chooser" tabindex="0" id="${rid()}" data-act="dd-open" data-key="${key}"><span>${esc(state.dd[key] || '（選択してください）')}</span><span class="arrow">▾</span></div>
  ${state.open === key ? `<div class="list">${DD[key].map((v) => `<div class="opt" id="${rid()}" data-act="dd" data-key="${key}" data-v="${esc(v)}">${esc(v)}</div>`).join('')}</div>` : ''}`;
const SHIPS = ['通常', '至急'];
const rid = () => '_' + Math.random().toString(36).slice(2, 8);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const catalog = `<!DOCTYPE html><html><body style="margin:0;padding:10px;font-family:'Meiryo UI',sans-serif;font-size:14px">
  <div style="font-weight:bold;margin-bottom:6px">カタログ検索</div>
  <input type="text" placeholder="キーワード" style="font-size:14px;padding:4px 6px;width:240px">
  <button type="button" style="font-size:14px;padding:4px 12px">検索</button></body></html>`;

function render() {
  const app = document.getElementById('app');
  if (state.page === 1) {
    app.innerHTML = `
      <div class="ab-title">購買依頼の作成</div>
      <table class="form">
        <tr><td class="lb">タイトル：</td><td><input type="text" id="${rid()}" data-k="title" value="${esc(state.title)}"></td></tr>
        <tr><td class="lb">必要日：</td><td><input type="date" id="${rid()}" data-k="date" value="${esc(state.date)}"></td></tr>
        <tr><td class="lb">勘定科目：</td><td><div class="inl"><select id="${rid()}" data-k="account">
          ${['', ...ACCTS].map((v) => `<option ${v === state.account ? 'selected' : ''} value="${v}">${v || '（選択してください）'}</option>`).join('')}
        </select><a class="w-btn sm" id="${rid()}" href="#" data-act="modal-open">検索…</a></div></td></tr>
        ${state.account === '外注費' ? `<tr><td class="lb">契約書番号：</td><td><input type="text" id="${rid()}" data-k="contract" value="${esc(state.contract)}"></td></tr>` : ''}
        <tr><td class="lb">購入先：</td><td class="rel">${dd('vendor')}</td></tr>
        <tr><td class="lb">承認区分</td><td class="rel">${dd('approval')}</td></tr>
        <tr><td class="lb">配送方法：</td><td><div class="radios">${SHIPS.map((v) => `<div class="rb${state.ship === v ? ' on' : ''}" id="${rid()}" data-act="ship" data-v="${v}"><input type="radio" tabindex="-1" hidden ${state.ship === v ? 'checked' : ''}><span class="dot"></span>${v}</div>`).join('')}</div></td></tr>
        <tr><td class="lb">備考：</td><td><textarea id="${rid()}" data-k="memo">${esc(state.memo)}</textarea></td></tr>
      </table>
      <div class="fields"><div class="field"><div class="fl">部門</div><div class="fv rel">${dd('dept')}</div></div></div>
      ${state.items.length ? `<table class="items"><tr><th>#</th><th>品目</th><th>数量</th></tr>${state.items.map((it, i) => `<tr><td>${i + 1}</td><td><input type="text" id="${rid()}" data-i="${i}" data-f="name" value="${esc(it.name)}"></td><td><input type="text" id="${rid()}" data-i="${i}" data-f="qty" value="${esc(it.qty)}"></td></tr>`).join('')}</table>` : ''}
      <div class="btns">
        <a class="w-btn" id="${rid()}" href="#" data-act="add">品目を追加</a>
        <a class="w-btn" id="${rid()}" href="#" data-down="draft">下書き保存</a>
        <a class="w-btn pri" id="${rid()}" href="#" data-act="next">次へ</a>
      </div>
      ${state.saved ? `<p class="saved">下書きを保存しました（${esc(state.saved)}）</p>` : ''}
      <iframe srcdoc="${esc(catalog)}" title="カタログ"></iframe>
      ${state.modal ? `<div class="mb"></div>
      <div class="modal" role="dialog" aria-label="勘定科目の選択">
        <div class="mt">勘定科目の選択</div>
        <div class="ml">${ACCTS.map((v) => `<label class="mi"><input type="radio" name="acct" id="${rid()}" value="${v}" ${state.modalPick === v ? 'checked' : ''}> ${v}</label>`).join('')}</div>
        <div class="btns"><a class="w-btn pri" id="${rid()}" href="#" data-act="modal-ok">OK</a><a class="w-btn" id="${rid()}" href="#" data-act="modal-cancel">キャンセル</a></div>
      </div>` : ''}`;
    if (state.modal) { const r = app.querySelector('.modal input'); if (r) r.focus(); }
  } else if (state.page === 2) {
    app.innerHTML = `
      <div class="ab-title">内容の確認</div>
      <table class="form">
        <tr><td class="lb">タイトル：</td><td>${esc(state.title || '（未入力）')}</td></tr>
        <tr><td class="lb">必要日：</td><td>${esc(state.date || '（未入力）')}</td></tr>
        <tr><td class="lb">勘定科目：</td><td>${esc(state.account || '（未選択）')}</td></tr>
        ${state.account === '外注費' ? `<tr><td class="lb">契約書番号：</td><td>${esc(state.contract || '（未入力）')}</td></tr>` : ''}
        <tr><td class="lb">購入先：</td><td>${esc(state.dd.vendor || '（未選択）')}</td></tr>
        <tr><td class="lb">承認区分：</td><td>${esc(state.dd.approval || '（未選択）')}</td></tr>
        <tr><td class="lb">部門：</td><td>${esc(state.dd.dept || '（未選択）')}</td></tr>
        <tr><td class="lb">配送方法：</td><td>${esc(state.ship)}</td></tr>
        <tr><td class="lb">品目数：</td><td>${state.items.length}</td></tr>
      </table>
      <div class="btns">
        <a class="w-btn" id="${rid()}" href="#" data-act="back">戻る</a>
        <a class="w-btn pri" id="${rid()}" href="#" data-act="submit">送信</a>
      </div>`;
  } else {
    app.innerHTML = `<div class="ab-title">送信完了</div><p class="done">購買依頼を送信しました（練習なので実際には何も送っていません）。</p>
      <div class="btns"><a class="w-btn" id="${rid()}" href="#" data-act="reset">最初から</a></div>`;
  }
}
// サーバーとのやり取りを待つ間の「処理中」表示（対象システムの待ち表示のまね）
function busyThen(fn, ms) {
  const app = document.getElementById('app');
  const b = document.createElement('div');
  b.className = 'busy'; b.textContent = '処理中';
  app.append(b);
  let n = 0;
  const t = setInterval(() => { b.textContent = '処理中' + '.'.repeat(++n % 4); }, 150);
  setTimeout(() => { clearInterval(t); fn(); }, ms);
}
const app = document.getElementById('app');
app.addEventListener('input', (e) => { const k = e.target.dataset.k; if (k) state[k] = e.target.value; if (e.target.dataset.i) state.items[e.target.dataset.i][e.target.dataset.f] = e.target.value; });
app.addEventListener('change', (e) => {
  if (e.target.name === 'acct') { state.modalPick = e.target.value; return; }
  const k = e.target.dataset.k;
  if (!k) return;
  state[k] = e.target.value;
  // 勘定科目しだいで入力欄が増減する（外注費なら契約書番号）。待ち時間は window.__renderDelay で変えられる
  if (k === 'account') { const d = window.__renderDelay || 200; d > 300 ? busyThen(render, d) : setTimeout(render, d); }
});
// 押した瞬間（mousedown）に描き直すボタン
app.addEventListener('mousedown', (e) => {
  if (!e.target.closest('[data-down]')) return;
  state.saved = new Date().toLocaleTimeString('ja-JP');
  render();
});
app.addEventListener('click', (e) => {
  const a = e.target.closest('[data-act],[data-down]');
  if (!a) return;
  if (a.matches('label, input')) return;
  e.preventDefault();
  const act = a.dataset.act;
  if (!act) return;
  // 業務システムのように少し待ってから画面を描き直す
  setTimeout(() => {
    if (act === 'add') state.items.push({ name: '', qty: '' });
    if (act === 'next') { state.page = 2; state.open = ''; }
    if (act === 'back') state.page = 1;
    if (act === 'submit') state.page = 3;
    if (act === 'reset') Object.assign(state, EMPTY, fresh());
    if (act === 'dd-open') state.open = state.open === a.dataset.key ? '' : a.dataset.key;
    if (act === 'dd') { state.dd[a.dataset.key] = a.dataset.v; state.open = ''; }
    if (act === 'ship') state.ship = a.dataset.v;
    if (act === 'modal-open') { state.modal = true; state.modalPick = state.account; }
    if (act === 'modal-cancel') state.modal = false;
    if (act === 'modal-ok') { state.modal = false; if (state.modalPick) state.account = state.modalPick; }
    render();
  }, act === 'dd' || act === 'modal-ok' ? 300 : 200);
});
// よくあるモーダルの作り：Escで閉じる／外側を押すと閉じる／Enterで OK／フォーカスを外に出さない
document.addEventListener('keydown', (e) => {
  if (!state.modal) return;
  if (e.key === 'Escape') { state.modal = false; render(); }
  if (e.key === 'Enter') { e.preventDefault(); state.modal = false; if (state.modalPick) state.account = state.modalPick; render(); }
});
document.addEventListener('mousedown', (e) => {
  if (state.modal && !(e.target.closest && e.target.closest('.modal'))) { state.modal = false; render(); }
});
document.addEventListener('focusin', (e) => {
  if (state.modal && !(e.target.closest && e.target.closest('.modal'))) { const r = app.querySelector('.modal input'); if (r) r.focus(); }
});
render();
}
