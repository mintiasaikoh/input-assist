"""CSV自動入力の通しテスト。s1.ariba.com は手元のサーバーに向けるので、本物のサイトには接続しない"""
import asyncio, ssl, subprocess, sys, tempfile, threading, time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from playwright.async_api import async_playwright
import os
HERE = os.path.dirname(os.path.abspath(__file__))
EXT = os.path.join(os.path.dirname(HERE), 'extension')
MOCK = os.path.join(HERE, 'mock')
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
        elif self.path == '/practice.js': t, b = 'text/javascript', open(MOCK + '/practice.js', 'rb').read()
        elif self.path == '/mw.js': t, b = 'text/javascript', open(EXT + '/practice.js', 'rb').read()
        elif self.path == '/mw': t, b = 'text/html', '<!doctype html><meta charset=utf-8><div class=ab-body id=app style="position:relative"></div><script src=/mw.js></script>'.encode()
        elif self.path == '/ui': t, b = 'text/html', open(MOCK + '/ui.html', 'rb').read()
        elif self.path == '/frame': t, b = 'text/html', b'<iframe src="/app" width=1000 height=900></iframe>'
        else: t, b = 'text/html', open(MOCK + '/app.html', 'rb').read()
        self.send_response(200); self.send_header('content-type', t + ';charset=utf-8')
        if self.path != '/ui': self.send_header('content-security-policy', "default-src 'self'; style-src 'unsafe-inline'")
        self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)

d = tempfile.mkdtemp()
subprocess.run(f'openssl req -x509 -newkey rsa:2048 -nodes -keyout {d}/k -out {d}/c -days 2 -subj /CN=s1.ariba.com', shell=True, check=True, capture_output=True)
srv = ThreadingHTTPServer(('127.0.0.1', 8443), H)
cx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); cx.load_cert_chain(d + '/c', d + '/k')
srv.socket = cx.wrap_socket(srv.socket, server_side=True)
threading.Thread(target=srv.serve_forever, daemon=True).start()

import time as T
X = EXT
async def main():
    async with async_playwright() as p:
        c=await p.chromium.launch_persistent_context(tempfile.mkdtemp(),executable_path=EDGE,headless=False,ignore_https_errors=True,no_viewport=True,ignore_default_args=['--disable-extensions','--enable-automation','--disable-popup-blocking'],
          args=['--no-sandbox','--no-first-run','--window-size=1300,950','--no-proxy-server','--disable-features=DisableLoadExtensionCommandLineSwitch,Translate',f'--disable-extensions-except={X}',f'--load-extension={X}','--host-resolver-rules=MAP s1.ariba.com:443 127.0.0.1:8443,MAP example.com:443 127.0.0.1:8443'])
        sw=c.service_workers[0] if c.service_workers else await c.wait_for_event('serviceworker')
        errs=[]
        def P(pg): pg.on('pageerror',lambda e:errs.append(str(e))); return pg
        async def toggle(pg): await sw.evaluate("async u=>{const t=(await chrome.tabs.query({})).filter(t=>(t.url||'').startsWith(u)).pop()||(await chrome.tabs.query({active:true,currentWindow:true}))[0];await toggle(t)}",pg.url); await pg.wait_for_timeout(400)
        async def watch(pg): await pg.evaluate("""()=>{window.X=[];window.F=0;window.EN=0;window.CL=0;const host=n=>n.nodeName=='MINIWALK-HOST';
             new MutationObserver(m=>m.forEach(x=>{if(host(x.target)||[...x.addedNodes].some(host)||x.target.closest&&x.target.closest('#check,#form,#state,#app'))return;X.push(x.type+x.target.nodeName)})).observe(document,{subtree:true,childList:true,attributes:true,characterData:true});
             for(const t of ['input','change','click','focusin','keydown'])document.addEventListener(t,e=>{if(!e.isTrusted&&e.target.nodeName!='MINIWALK-HOST')F++;if(e.key=='Enter')EN++;if(t=='click'&&e.target.nodeName!='MINIWALK-HOST')CL++},true)}""")
        async def load(pg,name,data):
            await pg.get_by_role('button',name='CSVから入力').click()
            async with pg.expect_file_chooser() as fc: await pg.get_by_role('button',name='CSVを選ぶ').click()
            await (await fc.value).set_files({'name':name,'mimeType':'text/csv','buffer':data}); await pg.wait_for_timeout(300); return await pg.locator('.bd').inner_text()
        async def go(pg,limit=60):
            t=T.time(); await pg.locator('.ft button.p').click(); await pg.wait_for_timeout(100)
            while T.time()-t<limit:
                if await pg.locator('.pop .ttl').count() and '自動で' not in await pg.locator('.pop .ttl').inner_text(): break
                await asyncio.sleep(.05)
            dt=T.time()-t; await pg.wait_for_timeout(700); return dt,await pg.locator('.pop').inner_text()
        async def zero(pg,n): v=await pg.evaluate('[X.length,F,EN,CL]'); ok(n+'：DOM書換0・偽装0・Enter0・クリック0',v==[0,0,0,0],(v,await pg.evaluate('X.slice(0,5)')))
        async def det(): return await sw.evaluate("async()=>(await chrome.debugger.getTargets()).filter(t=>t.attached&&t.type=='page').length")
        base0=await det()

        print('--- 縦のCSV・応答の遅い画面(3秒)'); pg=P(c.pages[0]); await pg.goto('https://s1.ariba.com/app'); await watch(pg); await toggle(pg)
        await pg.get_by_role('button',name='CSVから入力').click()
        async with pg.expect_download() as dl: await pg.get_by_role('button',name='ひな形CSVを保存').click()
        tp=open(await (await dl.value).path(),encoding='utf-8-sig').read(); print(repr(tp)); ok('ひな形',all(x in tp for x in ('契約名,,','金額,,','数量,1,')) and '山田' not in tp,tp); await pg.get_by_role('button',name='← 一覧').click()
        csv='項目,値\r\n契約名,保守契約2026\r\n金額,"1,200,000"\r\n開始日,2027-04-01\r\n備考,"一行目\r\n二行目 ""引用"""\r\n取引先,A商事\r\n申請者,佐藤\r\n'
        t=await load(pg,'a.csv',csv.encode('cp932')); print(t.replace('\n',' | ')); ok('Shift_JISのCSVを読む','文字化け' not in t and '全部入力（6件）' in await pg.locator('.ft').inner_text(),t)
        dt,m=await go(pg); print(round(dt,1),'秒',m.replace('\n',' | ')); d=await pg.evaluate('({...data})'); ok('4欄が入った',d['title']=='保守契約2026' and d['amount']=='1,200,000' and d['start']=='2027-04-01' and d['note']=='一行目\n二行目 "引用"',d)
        ok('候補欄・読取専用は人に回す','取引先' in m,m); ok('提出0',await pg.inner_text('#c-submit')=='0'); await zero(pg,'遅い画面'); ok('終わったらデバッガーを外す',await det()==base0,await det())
        await pg.get_by_role('button',name='終了').click()

        print('--- 横のCSV(明細20行)・普通の速さ'); DELAY.clear()
        await pg.goto('https://s1.ariba.com/mw')
        for _ in range(20): await pg.locator('[data-act=add]').click(); await pg.wait_for_timeout(60)
        await pg.wait_for_timeout(500); await watch(pg); await toggle(pg)
        rows='タイトル,必要日,勘定科目,品目,数量\n'+''.join(f'年間保守,2027/4/1,保守費,品{i+1},{i+1}\n' for i in range(20))
        t=await load(pg,'b.csv',rows.encode()); ok('43件に展開','43件' in await pg.locator('.ft').inner_text(),t[:300])
        dt,m=await go(pg,90); print(round(dt,1),'秒',m[:200].replace('\n',' | ')); d=await pg.evaluate("({title:document.querySelector('[data-k=title]').value,date:document.querySelector('[data-k=date]').value,account:document.querySelector('[data-k=account]').value,items:[...document.querySelectorAll('[data-f=name]')].map((e,i)=>({name:e.value,qty:document.querySelectorAll('[data-f=qty]')[i].value}))})"); print({k:d[k] for k in('title','date','account')})
        ok('明細40欄',[(x['name'],x['qty']) for x in d['items']]==[(f'品{i+1}',str(i+1)) for i in range(20)],d['items'][:4]); ok('日付とプルダウンも',d['date']=='2027-04-01' and d['account']!='' ,(d['date'],d['account'])); ok('全部一致','全部の欄が合って' in m,m[:300]); await zero(pg,'明細')
        await pg.get_by_role('button',name='終了').click()

        print('--- ポップアップの窓・Excelの貼り付け'); await pg.goto('https://s1.ariba.com/app')
        async with c.expect_page() as pi: await pg.evaluate("()=>{window.open('/app','x','popup,width=900,height=700')}")
        pop=P(await pi.value); await pop.wait_for_load_state(); await watch(pop); await sw.evaluate("async()=>{const w=(await chrome.windows.getAll({windowTypes:['popup'],populate:true}))[0];await toggle(w.tabs[0])}"); await pop.wait_for_timeout(500)
        await pop.get_by_role('button',name='CSVから入力').click(); await pop.locator('textarea[name=fill-text]').fill('契約名\t金額\t品名\t数量\n窓契約\t500\tA\t1\n窓契約\t500\tB\t2'); await pop.get_by_role('button',name='読み取る').click(); await pop.wait_for_timeout(200)
        t=await pop.locator('.bd').inner_text(); dt,m=await go(pop); print(round(dt,1),'秒',m.replace('\n',' | ')); d=await pop.evaluate('({...data})'); ok('ポップアップの窓で入る',d['title']=='窓契約' and d['amount']=='500' and d['l1']=='A' and d['l2']=='B',d); await zero(pop,'ポップアップ'); await pop.close()

        print('--- 止める・隠れ・行不足・違う値'); await pg.reload(); await watch(pg); DELAY.update({'title':3}); await toggle(pg)
        t=await load(pg,'c.csv','契約名,金額,開始日\nA,1,2027-01-01\nB,1,2027-01-01\n'.encode()); ok('行で値が違えば外す','行によって値が違います' in t and '2件' in await pg.locator('.ft').inner_text(),t)
        await pg.get_by_role('button',name='← 貼り直す').click(); await pg.locator('textarea[name=fill-text]').fill('契約名,金額,開始日\nA,1,2027-01-01'); await pg.get_by_role('button',name='読み取る').click(); await pg.locator('.ft button.p').click(); await pg.wait_for_timeout(900); await pg.get_by_role('button',name='止める').click(); await pg.wait_for_timeout(4000)
        m=await pg.locator('.pop').inner_text(); d=await pg.evaluate('({...data})'); ok('途中で止まる',d['title']=='A' and d['start']=='',d); ok('外れている',await det()==base0)
        await pg.click('#popup',force=True); await pg.wait_for_timeout(300); await pg.get_by_role('button',name='残りを自動で入力').click(); await pg.wait_for_timeout(2500); d=await pg.evaluate('({...data})'); ok('ポップアップ下には入れない',d['start']=='',d); await pg.locator('#modal button').click(force=True); await pg.wait_for_timeout(500)
        await pg.get_by_role('button',name='残りを自動で入力').click(); await pg.wait_for_timeout(5000); m=await pg.locator('.pop').inner_text(); ok('続きから入る','全部の欄が合って' in m,m); await pg.get_by_role('button',name='終了').click()
        await pg.goto(sw.url.replace('background.js','practice.html')); await pg.click('#start'); await pg.wait_for_timeout(400); await load(pg,'p.csv','項目,値\n購入先,A商事\nタイトル,練習\n備考,メモ'.encode()); dt,m=await go(pg); ok('練習ページでも動く',await pg.locator('[data-k=title]').input_value()=='練習' and '購入先' in m,m)
        await pg.goto('https://example.com/app'); r=await sw.evaluate("async()=>{const t=(await chrome.tabs.query({active:true}))[0];await chrome.scripting.executeScript({target:{tabId:t.id},func:()=>1}).catch(e=>e.message);return 1}")
        print('--- Shadow DOM・iframe'); await pg.goto('https://s1.ariba.com/ui'); await toggle(pg); await load(pg,'d.csv','契約名,金額,備考\nX,5,b'.encode()); dt,m=await go(pg); ok('Shadow DOMの中',await pg.locator('#f1 input').input_value()=='X' and await pg.locator('#f2 input').input_value()=='5' and '全部の欄が' in m,m); ok('提出0(2)',await pg.evaluate('S')==0); await pg.get_by_role('button',name='終了').click()
        await pg.goto('https://s1.ariba.com/frame'); await pg.wait_for_timeout(500); await toggle(pg); await load(pg,'e.csv','契約名,開始日\nF,2027-01-02'.encode()); dt,m=await go(pg); d=await pg.frames[1].evaluate('({...data})'); ok('iframeの中',d['title']=='F' and d['start']=='2027-01-02',(d,m))
        ok('ページのエラーなし',not errs,errs); await c.close()
asyncio.run(asyncio.wait_for(main(),260)); print('NG', bad); sys.exit(bad)
