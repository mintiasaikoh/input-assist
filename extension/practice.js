/*
 * 業務システムに似た動きをするテスト用の画面。
 *  ・欄を出ると通信し、フォーム全体を作り直す（IDも毎回変わる）
 *  ・レイアウト用の表が入れ子になっている
 *  ・サーバー側で値が書き直される欄がある
 */
const $ = id => document.getElementById(id);
const data = { title: '', amount: '', start: '', owner: '山田', note: '', l1: '', l2: '' };
const count = { submit: 0, dom: 0, fake: 0, draw: 0 };
let seq = 100;

function show() {
  for (const k of Object.keys(count)) {
    $('c-' + k).textContent = count[k];
    $('c-' + k).className = k !== 'draw' && count[k] ? 'bad' : '';
  }
  watcher.takeRecords(); // 自分で変えた分は数えない
}
const watcher = new MutationObserver(m => { count.dom += m.length; show(); });
function own(change) { // このページ自身による変更
  count.dom += watcher.takeRecords().length;
  change();
  show();
}

function draw() {
  const id = () => '_' + (seq++).toString(36);
  const amt = id();
  $('form').innerHTML = `<table><tr><td>メニュー</td><td>
    <h2>購入申請（テスト）</h2>
    <table>
      <tr><td><span>契約名：</span><b>*</b></td><td><table><tr><td><input id="${id()}" data-k="title"></td></tr></table></td></tr>
      <tr><td><label for="${amt}">金額</label></td><td><input id="${amt}" data-k="amount"></td></tr>
      <tr><td>開始日：</td><td><input id="${id()}" data-k="start"></td></tr>
      <tr><td>取引先：</td><td><input id="${id()}" role="combobox" aria-expanded="false"></td></tr>
      <tr><td>申請者：</td><td><input id="${id()}" data-k="owner" readonly></td></tr>
      <tr><td>備考：</td><td><textarea id="${id()}" data-k="note" rows="2"></textarea></td></tr>
    </table>
    <h2>明細</h2>
    <table class="lines">
      <tr><th>No</th><th>品名</th><th>数量</th></tr>
      <tr><td>1</td><td><input aria-label="品名" data-k="l1"></td><td><input></td></tr>
      <tr><td>2</td><td><input aria-label="品名" data-k="l2"></td><td><input></td></tr>
    </table>
  </td></tr></table>`;
  for (const el of $('form').querySelectorAll('[data-k]')) {
    el.value = data[el.dataset.k];
    el.addEventListener('change', () => send(el.dataset.k, el.value));
  }
}

async function send(k, value) {
  own(() => { $('state').textContent = '通信中…'; $('state').className = 'busy'; });
  if (location.protocol === 'https:') await fetch('/save?k=' + k).then(r => r.text());
  else await new Promise(r => setTimeout(r, 500));
  data[k] = k === 'amount' && /^\d+$/.test(value) ? Number(value).toLocaleString('ja-JP') : value;
  own(() => { draw(); count.draw++; $('state').textContent = ''; });
}

for (const t of ['keydown', 'keyup', 'input', 'change', 'click', 'focusin'])
  document.addEventListener(t, e => { if (!e.isTrusted) own(() => { count.fake++; }); }, true);
$('submit').addEventListener('click', () => own(() => { count.submit++; }));
$('popup').addEventListener('click', () => own(() => {
  const m = document.createElement('div');
  m.id = 'modal';
  m.innerHTML = '<div>ポップアップ（テスト）<br><button>閉じる</button></div>';
  m.querySelector('button').addEventListener('click', () => own(() => m.remove()));
  document.body.append(m);
}));

draw();
// 読み込みの途中を数えないよう、読み終わってから監視を始める
document.addEventListener('DOMContentLoaded', () => {
  watcher.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
});
