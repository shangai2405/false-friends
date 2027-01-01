import time, json
from playwright.sync_api import sync_playwright
U='https://shangai2405.github.io/false-friends/'
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome'); ctx=b.new_context(viewport={'width':1280,'height':900}); pg=ctx.new_page(); t0=time.time()
    T=lambda: f'{time.time()-t0:6.2f}'
    pg.on('console',lambda m: print(T(),'CONSOLE',m.type,m.text[:400])); pg.on('pageerror',lambda e: print(T(),'PAGEERROR',str(e)[:400]))
    pg.on('requestfailed',lambda r: print(T(),'FAILED',r.url[:140],r.failure)); pg.on('response',lambda r: (r.status>=400 or 'github.io' not in r.url) and print(T(),'RESP',r.status,r.url[:140]))
    pg.on('request',lambda r: 'github.io' not in r.url and print(T(),'REQ',r.method,r.url[:140]))
    def h(route):
        r=route.request; print(T(),'MODEL',r.method,r.url); hd={'access-control-allow-origin':'*','access-control-allow-headers':'*'}
        if r.method=='OPTIONS': return route.fulfill(status=204,headers=hd)
        if r.url.endswith('/models'): return route.fulfill(status=200,headers=hd,content_type='application/json',body='{"data":[{"id":"alibaba/qwen3.8-flash"}]}')
        d={'id':'x','object':'chat.completion.chunk','model':'m','choices':[{'index':0,'delta':{'role':'assistant','content':'hello done'},'finish_reason':None}]}; e={**d,'choices':[{'index':0,'delta':{},'finish_reason':'stop'}]}
        route.fulfill(status=200,headers={**hd,'content-type':'text/event-stream'},body=f"data: {json.dumps(d)}\n\ndata: {json.dumps(e)}\n\ndata: [DONE]\n\n")
    ctx.route('https://api.otari.ai/**',h)
    pg.goto(U); print(T(),'loaded'); pg.wait_for_selector('#ns-key'); print(T(),'key field')
    pg.fill('#ns-key','otk_v1_us_'+'a'*40); pg.click('#ns-apply'); print(T(),'applied'); pg.wait_for_timeout(2500); print(T(),'status',pg.inner_text('#assistant-status')[:200])
    pg.fill('#ns-input','This is an automated check of this site. Please use one of your tools to help me.'); pg.press('#ns-input','Enter'); print(T(),'sent')
    for i in range(8): pg.wait_for_timeout(2500); print(T(),'box=',repr(pg.input_value('#ns-input')[:30]),'msgs=',[m[:160] for m in pg.locator('#ns-msgs .ns-msg').all_inner_texts()],'turn=',pg.locator('.ns-turn-status').all_inner_texts())
    pg.screenshot(path='probe.png'); b.close()
