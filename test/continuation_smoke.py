import os,json,re
from playwright.sync_api import sync_playwright,expect
with sync_playwright() as p:
    browser=p.chromium.launch(channel=os.environ.get('PLAYWRIGHT_CHANNEL') or None)
    page=browser.new_page(viewport={'width':1440,'height':900})
    sent=[]
    node={'id':'t1','type':'turn','position':{'x':60,'y':100},'data':{'title':'TypeScript 学习','summary':'学习笔记','originalPrompt':'学习','threadId':'root','threadTitle':'Study','status':'completed','turnIndex':0,'structural':False}}
    canvas={'canvas':{'cwd':'C:/Example','threadIds':['root'],'viewport':{'x':0,'y':0,'zoom':1}},'graph':{'nodes':[node],'edges':[],'uncertain':[]}}
    def api(route):
        url=route.request.url
        if '/messages' in url:
            body=route.request.post_data_json;sent.append(body);value={'threadId':'branch' if body['forceFork'] else 'root','turnId':'new','action':'forked' if body['forceFork'] else 'continued'}
        elif '/api/events' in url:route.fulfill(body='',content_type='text/event-stream');return
        elif '/api/canvas' in url:value=canvas
        elif '/api/threads?' in url:value={'data':[],'nextCursor':None}
        elif '/api/workspaces' in url:value={'data':[{'cwd':'C:/Example','name':'Example'}]}
        elif '/api/approvals' in url:value={'approvals':[]}
        else:value={'data':[]}
        route.fulfill(json=value)
    page.route('**/api/**',api);page.goto('http://127.0.0.1:5175');page.wait_for_load_state('networkidle')
    for force in [False,True]:
        page.get_by_role('button',name='从此轮继续或创建分支').click()
        checkbox=page.get_by_role('checkbox',name='强制新建独立分支');expect(checkbox).not_to_be_checked()
        if force:checkbox.check()
        page.get_by_role('combobox',name='提问标题与发送内容').fill('继续 TypeScript 练习')
        page.get_by_role('button',name=re.compile('^发送')).click()
        expect(page.locator('.composer-modal')).to_have_count(0)
        for _ in range(100):
            if len(sent) >= (2 if force else 1):break
            page.wait_for_timeout(20)
        assert sent[-1]['forceFork']==force and sent[-1]['turnId']=='t1'
    assert len(sent)==2
    print('PASS node sends use continuation endpoint by default; explicit branch mode is transmitted without changing original anchor')
    browser.close()
