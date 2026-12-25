// ミニガイド：ツールバーのアイコン（または Alt+Shift+G）で開閉する
// ・対象システムのページ（*.ariba.com）では、待機している content.js に開閉を伝える
// ・それ以外のページでは、押したときだけ本体を差し込む（activeTab：押したタブにだけ一時的に許可される）
// ・差し込めないページ（edge:// など）では、練習ページを開く
const PRACTICE = chrome.runtime.getURL('practice.html');

async function toggle(tab) {
  if (!tab || tab.id == null) return;
  // 練習ページ（拡張機能自身のページ）には直接伝える
  if (tab.url && tab.url.startsWith(PRACTICE)) {
    chrome.runtime.sendMessage({ type: 'miniwalk-toggle', tabId: tab.id }).catch(() => {});
    return;
  }
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'miniwalk-toggle' });
    return;
  } catch (e) { /* このページにはまだ本体がいない */ }
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['core.js', 'monitor.js', 'content.js'] });
    await chrome.tabs.sendMessage(tab.id, { type: 'miniwalk-toggle' });
  } catch (e) {
    chrome.tabs.create({ url: PRACTICE });
  }
}

chrome.action.onClicked.addListener(toggle);
// ポップアップの窓にはツールバーが無く、アイコン扱いのショートカット（_execute_action）が効かないので、独立したコマンドにする
chrome.commands.onCommand.addListener((name, tab) => { if (name === 'toggle-guide') toggle(tab); });

// 「値を貼って入力」の途中経過：メモリ上の保存領域に置く（ディスクに書かず、ブラウザを閉じると消える）
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== 'miniwalk-session' || sender.id !== chrome.runtime.id || !/^fill-/.test(msg.id)) return;
  const S = chrome.storage.session;
  if (msg.op === 'set') S.set({ [msg.id]: msg.value }).then(() => reply(true), () => reply(false));
  else if (msg.op === 'del') S.remove(msg.id).then(() => reply(true), () => reply(false));
  else S.get(msg.id).then((o) => reply(o[msg.id] || null), () => reply(null));
  return true;
});

// ---------- 自動入力（chrome.debugger）----------
// ・動くのは *.ariba.com と練習ページだけ。つなぐのは入力している間だけで、終わる・閉じる・画面が変わると必ず外す
// ・することは、指定された欄を選ぶ → 全選択 → 文字を打つ → 欄から抜ける だけ。Enter・Tab やボタンのクリックは送らない
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'miniwalk-auto') return;
  const s = port.sender, tabId = s && s.tab && s.tab.id;
  let okUrl = false;
  try { const u = new URL(s.url); okUrl = s.id === chrome.runtime.id && ((u.protocol === 'https:' && u.hostname.endsWith('.ariba.com')) || s.url.startsWith(PRACTICE)); } catch (e) { /* noop */ }
  if (tabId == null || !okUrl || s.frameId) { port.onMessage.addListener((m) => port.postMessage({ id: m.id, error: 'この画面では自動入力を使えません' })); return; }

  const target = { tabId };
  const cdp = (m, p) => chrome.debugger.sendCommand(target, m, p || {});
  let on = false, gone = '', ctx = null;
  const busy = new Map();   // 終わっていない通信（中身は読まない）
  const onEvent = (src, m, p) => {
    if (src.tabId !== tabId) return;
    if (m === 'Network.requestWillBeSent' && !/^(EventSource|Ping|WebSocket)$/.test(p.type)) busy.set(p.requestId, Date.now());
    else if (m === 'Network.loadingFinished' || m === 'Network.loadingFailed') busy.delete(p.requestId);
    else if (m === 'Runtime.executionContextCreated') {
      const c = p.context, a = c.auxData || {};
      if (c.origin === 'chrome-extension://' + chrome.runtime.id && a.frameId === mainFrame) ctx = c.id;
    }
  };
  const onDetach = (src, why) => { if (src.tabId === tabId) { on = false; gone = why === 'canceled_by_user' ? 'デバッグの帯で「キャンセル」が押されたので止めました' : '接続が切れました'; } };
  let mainFrame = '';
  const ev = async (expression, byValue = true) => {
    const r = await cdp('Runtime.evaluate', { expression, contextId: ctx, returnByValue: byValue });
    if (r.exceptionDetails) throw new Error('欄が無くなりました');
    return byValue ? r.result.value : r.result.objectId;
  };
  const press = async (key, code, vk, extra) => {
    await cdp('Input.dispatchKeyEvent', Object.assign({ type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk }, extra));
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers: (extra && extra.modifiers) || 0 });
  };
  const char = (c) => cdp('Input.dispatchKeyEvent', { type: 'char', text: c, unmodifiedText: c, key: c });
  const ACTIVE = '(()=>{const e=window.__mwFillTarget;return !!e&&e.isConnected&&e.getRootNode().activeElement===e})()';
  const ops = {
    async start() {
      chrome.debugger.onEvent.addListener(onEvent); chrome.debugger.onDetach.addListener(onDetach);
      try { await chrome.debugger.attach(target, '1.3'); } catch (e) { throw new Error('自動入力を始められません（会社の設定で止められているか、開発者ツールが使用中です）：' + e.message); }
      on = true;
      mainFrame = (await cdp('Page.getFrameTree')).frameTree.frame.id;
      await cdp('Network.enable'); await cdp('Runtime.enable');
      await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
      if (ctx == null) throw new Error('画面を読み取れませんでした');
    },
    async idle() {
      const limit = Date.now() + 30000;
      let since = Date.now();
      for (;;) {
        if (!on) throw new Error(gone || '接続が切れました');
        // 20秒を超えて終わらない通信は、待ち受け用とみなして数えない
        if ([...busy.values()].some((t) => Date.now() - t < 20000)) since = Date.now();
        if (Date.now() - since >= 60) return;
        if (Date.now() > limit) throw new Error('画面の応答が終わらないので中断しました');
        await new Promise((r) => setTimeout(r, 30));
      }
    },
    async type({ kind, text, date }) {
      const objectId = await ev('window.__mwFillTarget', false);
      if (!objectId) throw new Error('欄が無くなりました');
      await cdp('DOM.focus', { objectId });
      if (!await ev(ACTIVE)) throw new Error('欄を選べませんでした');
      if (kind === 'text') {
        await press('a', 'KeyA', 65, { modifiers: 2, commands: ['selectAll'] });
        if (!await ev(ACTIVE)) throw new Error('途中で別の欄に移ったので止めました');
        await cdp('Input.insertText', { text });
      } else if (kind === 'select') {
        for (const c of text) await char(c);
      } else if (kind === 'date') {
        const [y, m, d] = String(date).split('-');
        if (!d) return;
        const val = { year: y, month: m, day: d };
        const order = new Intl.DateTimeFormat(chrome.i18n.getUILanguage()).formatToParts(new Date()).map((x) => x.type).filter((x) => val[x]);
        for (const k of order) { for (const c of val[k]) { await press(c, 'Digit' + c, 48 + +c); await char(c); } if (k === 'year' && k !== order[2]) await press('ArrowRight', 'ArrowRight', 39); }
      }
      // Tab で抜けると、Edge の入力履歴の候補が確定されて別の値に化けることがある。キーを使わずに欄から抜ける
      await ev('(window.__mwFillTarget && window.__mwFillTarget.blur(), 0)');
    },
    async stop() { await finish(); },
  };
  async function finish() {
    chrome.debugger.onEvent.removeListener(onEvent); chrome.debugger.onDetach.removeListener(onDetach);
    if (on) { on = false; await chrome.debugger.detach(target).catch(() => {}); }
  }
  port.onDisconnect.addListener(finish);
  port.onMessage.addListener(async (m) => {
    const back = (x) => { try { port.postMessage(Object.assign({ id: m.id }, x)); } catch (e) { /* 画面が閉じた */ } };
    try {
      if (!Object.hasOwn(ops, m.op)) throw new Error('不明な操作です');
      if (m.op !== 'start' && m.op !== 'stop' && !on) throw new Error(gone || '接続が切れました');
      back({ value: await ops[m.op](m) });
    } catch (e) { back({ error: gone || e.message }); }
  });
});
