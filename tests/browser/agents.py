"""Runs every agent path in a real Chrome, with a scripted model in place of the AI provider.

    node tools/build.mjs --home http://localhost:8080 --larkhill http://127.0.0.1:8081 --sorrel http://127.0.0.1:8082
    node tools/serve.mjs &
    python3 tests/browser/agents.py        # needs: pip install playwright

It checks the wiring (delegation, consent, the partner's own agent, the hold window). It does
not check how well a real model follows the instructions.
"""
from playwright.sync_api import sync_playwright
import json
calls=[]; errs=[]
def sse(msg):
    d={'id':'x','object':'chat.completion.chunk','model':'m','choices':[{'index':0,'delta':msg,'finish_reason':None}]}
    e={'id':'x','object':'chat.completion.chunk','model':'m','choices':[{'index':0,'delta':{},'finish_reason':'tool_calls' if 'tool_calls' in msg else 'stop'}]}
    return f"data: {json.dumps(d)}\n\ndata: {json.dumps(e)}\n\ndata: [DONE]\n\n"
def tool(name,args): return {'role':'assistant','tool_calls':[{'index':0,'id':f'c{len(calls)}','type':'function','function':{'name':name,'arguments':json.dumps(args)}}]}
plan={}
def script(body):
    sysm=' '.join(str(m.get('content')) for m in body['messages'] if m['role']=='system')
    who='interpreter' if 'You are the interpreter' in sysm else 'writer' if 'You write down' in sysm else 'surveyor' if 'You find out what other sites' in sysm else 'partner' if 'Larkhill House, a small hotel' in sysm else '?'
    last=body['messages'][-1]; calls.append((who,[t['function']['name'] for t in body.get('tools',[])],str(last.get('content'))[:700] if last['role']=='tool' else ''))
    steps=plan.setdefault(who,[]); 
    return steps.pop(0) if steps else {'role':'assistant','content':f'{who} done'}
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome'); ctx=b.new_context(viewport={'width':1280,'height':900}); pg=ctx.new_page()
    pg.on('console',lambda m: errs.append(m.type+': '+m.text[:300]) if m.type=='error' else None); pg.on('pageerror',lambda e: errs.append('PAGEERR '+str(e)))
    def handle(route):
        r=route.request
        h={'access-control-allow-origin':'*','access-control-allow-headers':'*'}
        if r.method=='OPTIONS': return route.fulfill(status=204,headers=h)
        if r.url.endswith('/models'): return route.fulfill(status=200,headers=h,content_type='application/json',body='{"data":[{"id":"alibaba/qwen3.8-flash"}]}')
        route.fulfill(status=200,headers={**h,'content-type':'text/event-stream'},body=sse(script(r.post_data_json)))
    ctx.route('https://api.otari.ai/**',handle)
    pg.goto('http://localhost:8080/'); pg.wait_for_selector('#ns-key'); pg.fill('#ns-key','otk_v1_us_'+'a'*40); pg.click('#ns-apply'); pg.wait_for_timeout(1500)
    print('status:',pg.inner_text('#assistant-status'))
    def turn(text,during=None):
        calls.clear(); n=pg.locator('#ns-msgs .ns-msg.bot').count(); pg.fill('#ns-input',text); pg.click('#ns-send')
        if during: during()
        pg.wait_for_function("()=>[...document.querySelectorAll('#ns-msgs .ns-msg.bot')].at(-1)?.textContent.includes('interpreter done')",timeout=25000); pg.wait_for_timeout(400)
        pg.evaluate("()=>{for(const m of document.querySelectorAll('#ns-msgs .ns-msg.bot')) m.textContent=m.textContent.replace('interpreter done','(ok)')}")
        for c in calls: print('  ',c[0],c[2][:420])
    print('--- turn 1: write my meaning')
    plan.update(interpreter=[tool('website_get_board',{}),tool('meaning_writer',{'request':'accessible: no lip, door 80 cm, bed 58 at most'})],writer=[tool('website_explain_word',{'word':'accessible'}),tool('website_set_my_limit',{'part':'lip','upto':'0'}),tool('website_set_my_limit',{'part':'door','upto':'80'}),tool('website_set_my_limit',{'part':'bed','upto':'58'})])
    turn('I cannot get over a lip.'); print('tools of interpreter:',calls[0][1]); print(pg.inner_text('#senses li.you'))
    print('--- turn 2: ask partner code, visitor says no')
    def no(): pg.wait_for_selector('#consent[open]'); pg.get_by_role('button',name="Don't ask").click()
    plan.update(interpreter=[tool('surveyor',{'request':'accessible, Larkhill House'})],surveyor=[tool('website_ask_partner',{'partner':'larkhill-house'})]); turn('Ask Larkhill',no)
    print('--- turn 3: ask partner code, yes')
    def yes(): pg.wait_for_selector('#consent[open]'); pg.get_by_role('button',name="Ask them").click()
    plan.update(interpreter=[tool('surveyor',{'request':'accessible, Larkhill House'})],surveyor=[tool('website_ask_partner',{'partner':'larkhill-house'})]); turn('Ask Larkhill',yes)
    print('--- turn 3b: surprise check')
    def run(): pg.wait_for_selector('#consent[open]'); pg.get_by_role('button',name='Run it',exact=True).click()
    plan.update(interpreter=[tool('surveyor',{'request':'accessible, does Larkhill House keep its word?'})],surveyor=[tool('website_surprise_partner',{'partner':'larkhill-house'})]); turn('Do they keep their word?',run)
    assert any('"kept_its_rule":true' in c[2].replace(' ','') for c in calls), calls
    print('--- turn 4: partner agent, runtime consent card')
    def allow(): pg.wait_for_selector('.ns-consent button'); print('CARD',pg.inner_text('.ns-consent').replace('\n',' | ')); pg.locator('.ns-consent button',has_text='Allow').first.click()
    plan.update(interpreter=[tool('surveyor',{'request':'x'})],surveyor=[tool('larkhill_house',{'request':'Is there a lift to the Orchard Room?'})],partner=[tool('website_list_offers',{'word':'accessible'})]); turn('Ask their agent',allow)
    print('partner tools:',[c[1] for c in calls if c[0]=='partner'][:1])
    print('--- turn 5: probe + record heard site')
    plan.update(interpreter=[tool('surveyor',{'request':'text'})],surveyor=[tool('website_get_probe_questions',{}),tool('website_record_site',{'site':'Quay Hotel','how':'read its text','answers':[{'case_key':'lip=12','verdict':'yes'},{'case_key':'bed=64','verdict':'unsaid'}]})]); turn('Here is what a hotel wrote')
    print('--- turn 6: hold')
    def hold():
        pg.wait_for_selector('#consent[open]'); print('DIALOG',pg.inner_text('#consent').replace('\n',' | '))
        with ctx.expect_page() as pop: pg.get_by_role('button',name='Open their window').click()
        w=pop.value; w.wait_for_selector('.hold button'); w.wait_for_timeout(500); w.get_by_role('button',name='Hold it on this meaning').click()
    plan.update(interpreter=[tool('website_hold_on_my_meaning',{'partner':'larkhill-house','offer':'garden'})]); turn('Hold the garden room',hold)
    assert 'is held on your meaning' in pg.inner_text('#site-list'); b.close()
assert not errs, errs
print('PASS')
