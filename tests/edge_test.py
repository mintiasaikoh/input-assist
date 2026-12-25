import asyncio, json, ssl, subprocess, sys, tempfile, threading, time, urllib.request
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from playwright.async_api import async_playwright
import websockets
import os
EXT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'extension')
EDGE = os.environ.get('EDGE', '/usr/bin/microsoft-edge')
DELAY = {'title': 3, 'amount': 2.5}
bad = 0
def ok(n, c, i=''):
    global bad; bad += (not c); print('OK' if c else 'NG', n, '' if c else repr(i), flush=True)

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path.startswith('/save'):
            time.sleep(DELAY.get(self.path.split('=')[1], .2)); t, b = 'text/plain', b'ok'
        elif self.path == '/practice.js': t, b = 'text/javascript', open(EXT + '/practice.js', 'rb').read()
        elif self.path == '/frame': t, b = 'text/html', b'<iframe src="/app" width=1000 height=900></iframe>'
        else: t, b = 'text/html', open(EXT + '/practice.html', 'rb').read()
        self.send_response(200); self.send_header('content-type', t + ';charset=utf-8')
        self.send_header('content-security-policy', "default-src 'self'; style-src 'unsafe-inline'")
        self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)

d = tempfile.mkdtemp()
subprocess.run(f'openssl req -x509 -newkey rsa:2048 -nodes -keyout {d}/k -out {d}/c -days 2 -subj /CN=s1.ariba.com', shell=True, check=True, capture_output=True)
srv = ThreadingHTTPServer(('127.0.0.1', 8443), H)
cx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); cx.load_cert_chain(d + '/c', d + '/k')
srv.socket = cx.wrap_socket(srv.socket, server_side=True)
threading.Thread(target=srv.serve_forever, daemon=True).start()

class Panel:
    """本物のサイドパネルを、マウスとキーで操作する"""
    n = 0
    async def open(self, page):
        s = await page.context.new_cdp_session(page)
        r = await s.send('Runtime.evaluate', {'expression': 'chrome.windows.getCurrent().then(w=>w.id)', 'awaitPromise': True, 'returnByValue': True})
        r = await s.send('Runtime.evaluate', {'expression': f"chrome.sidePanel.open({{windowId:{r['result']['value']}}}).then(()=>'ok',e=>e.message)", 'awaitPromise': True, 'userGesture': True, 'returnByValue': True})
        print('sidePanel.open:', r['result']['value'])
        for _ in range(50):
            ts = json.load(urllib.request.urlopen('http://127.0.0.1:9333/json/list'))
            t = [t for t in ts if t['url'].endswith('/panel.html')]
            if t: break
            await asyncio.sleep(.2)
        print('panel target:', t[0]['type'])
        self.ws = await websockets.connect(t[0]['webSocketDebuggerUrl'], max_size=None, proxy=None)
        await asyncio.sleep(1)
    async def cmd(self, m, **p):
        self.n += 1; await self.ws.send(json.dumps({'id': self.n, 'method': m, 'params': p}))
        while True:
            r = json.loads(await self.ws.recv())
            if r.get('id') == self.n:
                if 'error' in r: raise Exception(r)
                return r['result']
    async def ev(self, e):
        return (await self.cmd('Runtime.evaluate', expression=e, awaitPromise=True, returnByValue=True))['result'].get('value')
    async def click(self, i):
        r = await self.ev(f"(()=>{{const e=document.getElementById('{i}');e.scrollIntoView();const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2,e.disabled]}})()")
        assert not r[2], i + ' disabled'
        for t in ('mousePressed', 'mouseReleased'):
            await self.cmd('Input.dispatchMouseEvent', type=t, x=r[0], y=r[1], button='left', clickCount=1)
    async def msg(self):
        await asyncio.sleep(.1)
        for _ in range(400):
            m = await self.ev("document.getElementById('msg').innerText")
            if m != '実行中…': return m
            await asyncio.sleep(.1)
        return m
    async def find(self, n, v):
        for i, x in (('name', n), ('val', v)):
            await self.click(i); await self.ev(f"document.getElementById('{i}').select()")
            await self.cmd('Input.insertText', text=x)
        await self.click('find'); return await self.msg()
    async def type(self):
        await self.click('type'); t = time.time(); m = await self.msg(); self.t = time.time() - t; return m
    async def both(self, n, v):
        m = await self.find(n, v); return await self.type() if '見つかりました' in m else m

async def counts(f): return [await f.inner_text('#c-' + k) for k in ('submit', 'dom', 'fake', 'draw')]

async def main():
    async with async_playwright() as p:
        c = await p.chromium.launch_persistent_context(tempfile.mkdtemp(), executable_path=EDGE, headless=False,
            ignore_default_args=['--disable-extensions', '--enable-automation'], ignore_https_errors=True, no_viewport=True, env={**os.environ},
            args=['--no-sandbox', '--no-first-run', '--window-size=1400,1000', '--remote-debugging-port=9333', '--no-proxy-server',
                  '--disable-features=DisableLoadExtensionCommandLineSwitch', f'--disable-extensions-except={EXT}', f'--load-extension={EXT}',
                  '--host-resolver-rules=MAP s1.ariba.com:443 127.0.0.1:8443,MAP example.com:443 127.0.0.1:8443'])
        sw = c.service_workers[0] if c.service_workers else await c.wait_for_event('serviceworker', timeout=20000)
        base = sw.url.rsplit('/', 1)[0]; print(c.browser.version if c.browser else '', base)
        pg = c.pages[0]; await pg.goto(base + '/practice.html'); await pg.bring_to_front()
        P = Panel(); await P.open(pg)
        print('--- 拡張機能内のテスト用ページ')
        await pg.reload(); await pg.click('#popup'); await pg.click('#modal button')
        k = await counts(pg); ok('拡張機能を使わない状態で0', k == ['0', '0', '0', '0'], k)
        await P.click('list'); m = await P.msg(); print(m)
        ok('欄名一覧が正しい', m.split('\n')[1:] == ['契約名：*', '金額', '開始日：', '申請者：', '備考：', '品名'] or 'メニュー' not in m and '取引先：' in m, m)
        m = await P.both('契約名', '保守契約2026'); print(m); ok('契約名', '✓' in m, m)
        m = await P.both('金額', '1200000'); ok('金額は警告', '1,200,000' in m and '変わりました' in m, m)
        m = await P.both('品名', 'x'); ok('品名は2個で停止', '2個' in m, m)
        m = await P.both('取引先', 'x'); ok('候補欄は手動', '手で' in m, m)
        m = await P.both('申請者', 'x'); ok('読取専用は停止', '入力できない' in m, m)
        m = await P.both('備考', '一行目\n二行目 "引用" ①㈱𠮷'); ok('改行・記号・特殊文字', '✓' in m, m)
        m = await P.find('開始日', '2027-04-01'); await pg.click('#popup'); m = await P.type(); ok('ポップアップで停止', '隠れて' in m, m)
        await pg.click('#modal button')
        k = await counts(pg); print(k); ok('提出0・DOM0・偽装0', k[:3] == ['0', '0', '0'], k)
        await pg.evaluate("()=>{window.L=[];new MutationObserver(m=>m.forEach(x=>L.push([x.type,x.target.nodeName,x.attributeName,[...x.addedNodes].map(n=>n.nodeName+':'+(n.textContent||'').slice(0,60)).join()]))).observe(document,{subtree:true,childList:true,attributes:true,characterData:true})}")
        await pg.wait_for_timeout(8000)
        k = await counts(pg); ok('8秒放置しても0（翻訳の表示中）', k[1] == '0', k)
        await pg.evaluate("()=>{window.L.length=0}")
        await pg.screenshot(path=d + '/page.png'); print('撮影だけで増えた数', await counts(pg), await pg.evaluate('L.slice(0,4)'))
        await pg.reload()
        for z in (1.5,):
            await sw.evaluate("async z=>{const [t]=await chrome.tabs.query({active:true});await chrome.tabs.setZoom(t.id,z)}", z)
            m = await P.both('開始日', '2027-04-01'); ok('拡大150%', '✓' in m, m)
        print('--- s1.ariba.com 相当（応答3秒・CSPあり）')
        await pg.goto('https://s1.ariba.com/app')
        m = await P.both('契約名', '遅い応答'); print(m, round(P.t, 1)); ok('3秒の応答を待って確定', '✓' in m and P.t >= 3, (m, P.t))
        m = await P.both('金額', '500000'); ok('遅れて変わる値も検知', '500,000' in m and '変わりました' in m, m)
        for i in range(20):
            m = await P.both('開始日', f'2027-04-{i+1:02}')
            if '✓' not in m: ok(f'連続{i+1}回目', False, m); break
        else: ok('連続20回', True)
        k = await counts(pg); print(k); ok('提出0・DOM0・偽装0', k[:3] == ['0', '0', '0'], k)
        await pg.goto('https://s1.ariba.com/frame'); await pg.wait_for_timeout(500)
        m = await P.both('契約名', '枠の中'); ok('iframe内', '✓' in m, m)
        k = await counts(pg.frames[1]); ok('iframe内も0', k[:3] == ['0', '0', '0'], k)
        await pg.goto('https://example.com/'); m = await P.find('契約名', 'x'); ok('他サイトは拒否', '対象の画面' in m, m)
        await pg.goto(base + '/practice.html')
        await pg.evaluate("()=>{document.body.setAttribute('x','1');document.querySelector('#form input').dispatchEvent(new Event('input',{bubbles:true}))}")
        await pg.wait_for_timeout(200); k = await counts(pg); ok('わざと干渉すると数える', k[1] == '1' and k[2] == '1', k)
        await c.close()
asyncio.run(asyncio.wait_for(main(), 240))
print('NG', bad); sys.exit(bad)
