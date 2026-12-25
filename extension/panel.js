'use strict';
const $ = id => document.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PRACTICE = chrome.runtime.getURL('practice.html');
let found = null; // { tabId, name, value }：①で確認した内容。②はこれと同じときだけ動く

function say(text, cls = '') { $('msg').textContent = text; $('msg').className = cls; }
function reset() { found = null; $('type').disabled = true; }

async function targetTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let u = null;
  try { u = new URL(tab.url); } catch (e) { /* 許可外のページはURLが見えない */ }
  const target = u && u.protocol === 'https:' && u.hostname.endsWith('.ariba.com');
  if (!target && !(u && u.href.startsWith(PRACTICE)))
    throw new Error('対象の画面（*.ariba.com）かテスト用ページを表示してから押してください。');
  return tab.id;
}

// 接続 → 処理 → 必ず切断
async function withPage(tabId, work) {
  const target = { tabId };
  try { await chrome.debugger.attach(target, '1.3'); }
  catch (e) { throw new Error('接続できませんでした。会社のポリシーで止められている可能性があります。\n' + e.message); }
  const cdp = (method, params = {}) => chrome.debugger.sendCommand(target, method, params);
  let ctx;
  // 画面の通信が終わったかを見るだけ（中身は読まない）
  const busy = new Set();
  const onEvent = (src, method, p) => {
    if (src.tabId !== tabId) return;
    if (method === 'Network.requestWillBeSent' && p.type !== 'EventSource' && p.type !== 'Ping') busy.add(p.requestId);
    if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') busy.delete(p.requestId);
  };
  chrome.debugger.onEvent.addListener(onEvent);
  const open = async () => {
    const { frameTree } = await cdp('Page.getFrameTree');
    ctx = (await cdp('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'input-assist' })).executionContextId;
    await run(`globalThis.R = (${pageReader})(); 0`);
  };
  const run = async (expression, returnByValue = true) => {
    const r = await cdp('Runtime.evaluate', { expression, contextId: ctx, returnByValue });
    if (r.exceptionDetails) throw new Error('画面を読み取れませんでした。' + (r.exceptionDetails.exception?.description || ''));
    return returnByValue ? r.result.value : r.result.objectId;
  };
  try { await open(); return await work({ cdp, run, open, busy }); }
  finally {
    chrome.debugger.onEvent.removeListener(onEvent);
    await chrome.debugger.detach(target).catch(() => {});
  }
}

function checkFound(f, name) {
  const frames = f.crossFrames ? `\n（読めない別ドメインの枠が${f.crossFrames}個あります）` : '';
  if (f.count === 0) throw new Error(`「${name}」という欄が見つかりません。「この画面の欄名を調べる」で確認してください。${frames}`);
  if (f.count > 1) throw new Error(`「${name}」が${f.count}個あります。どれか決められないので入力しません。`);
  if (f.manual) throw new Error(f.manual + '。');
}

async function find() {
  const name = $('name').value.trim();
  if (!name || !$('val').value) throw new Error('欄名と値を入れてください。');
  const tabId = await targetTab();
  const f = await withPage(tabId, p => p.run(`R.find(${JSON.stringify(name)})`));
  checkFound(f, name);
  if (!f.multiline && /[\r\n]/.test($('val').value)) throw new Error('1行の欄なので、値の改行を消してください。');
  found = { tabId, name, value: f.value };
  $('type').disabled = false;
  say(`欄が見つかりました。\n今の値：${f.value || '（空）'}\n入れる値：${$('val').value}\nよければ②を押してください。`);
}

async function type() {
  const want = found, text = $('val').value.replace(/\r\n/g, '\n');
  reset();
  if (await targetTab() !== want.tabId) throw new Error('タブが変わりました。①からやり直してください。');
  const t0 = performance.now();
  await withPage(want.tabId, async ({ cdp, run, open, busy }) => {
    const key = `R.find(${JSON.stringify(want.name)})`;
    const f = await run(key);
    checkFound(f, want.name);
    if (f.value !== want.value) throw new Error('①のあとに欄の値が変わりました。①からやり直してください。');

    await cdp('Network.enable');
    const objectId = await run('R.el', false);
    await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
    await cdp('DOM.scrollIntoViewIfNeeded', { objectId });
    if (await run('R.covered()')) throw new Error('欄が別の表示に隠れています。ポップアップを閉じてください。');
    await cdp('DOM.focus', { objectId });
    if (!await run('R.focused()')) throw new Error('欄を選べませんでした。何も入力していません。');

    // ここから、Edgeに文字入力をさせる（全選択 → 文字 → Tab）
    const ctrlA = { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 };
    await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...ctrlA, commands: ['selectAll'] });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...ctrlA });
    if (!await run('R.focused()')) throw new Error('途中で別の欄に移りました。文字は入力していません。');
    await cdp('Input.insertText', { text });
    const now = await run('R.value()');
    if (now !== text) throw new Error(`入力した値と欄の値が違います。画面を確認してください。\n欄の値：${now}`);
    const tab = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 };
    await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...tab });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...tab });
    const typed = Math.round(performance.now() - t0);

    // 画面が描き直されても値が残っているか。通信が終わり、同じ値が1秒続いたら確定
    let last, settled = false, since = performance.now();
    const limit = since + 30000;
    while (performance.now() < limit) {
      let v = null;
      try { const r = await run(key); v = r.count === 1 ? r.value : null; }
      catch (e) { await open().catch(() => {}); }
      if (v !== last || busy.size) { last = v; since = performance.now(); }
      if (v !== null && performance.now() - since >= 1000) { settled = true; break; }
      await sleep(100);
    }
    if (!settled) say(`画面の応答が終わりません。画面を確認してください。\n欄の値：${last ?? '（読めません）'}`, 'ng');
    else if (last === text) say(`✓ 入力できました（入力 ${typed} ミリ秒）\n欄の値：${last}`, 'ok');
    else say(`入力後に画面側で値が変わりました。確認してください。\n入れた値：${text}\n欄の値：${last || '（空）'}`, 'ng');
  });
}

async function list() {
  const r = await withPage(await targetTab(), p => p.run('R.list()'));
  say((r.names.length ? `見つかった欄名（${r.names.length}個）\n` + r.names.join('\n') : '欄名を読める入力欄がありません。') +
    (r.crossFrames ? `\n\n読めない別ドメインの枠：${r.crossFrames}個` : ''));
}

function button(id, work) {
  $(id).addEventListener('click', async () => {
    const all = ['find', 'type', 'list'];
    if (id !== 'type') reset();
    all.forEach(b => { $(b).disabled = true; });
    say('実行中…');
    try { await work(); } catch (e) { reset(); say(e.message, 'ng'); }
    $('find').disabled = $('list').disabled = false;
    $('type').disabled = !found;
  });
}
button('find', find);
button('type', type);
button('list', list);
$('name').addEventListener('input', reset);
$('val').addEventListener('input', reset);
$('practice').addEventListener('click', () => chrome.tabs.create({ url: PRACTICE }));
