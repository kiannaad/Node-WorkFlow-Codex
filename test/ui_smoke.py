import os,re
from pathlib import Path
Path("test-results").mkdir(exist_ok=True)
from playwright.sync_api import sync_playwright, expect
with sync_playwright() as p:
    browser=p.chromium.launch(channel=os.environ.get("PLAYWRIGHT_CHANNEL"),headless=True)
    page=browser.new_page(viewport={'width':1440,'height':900})
    pending=[]
    nodes=[{'id':f't{i}','type':'turn','position':{'x':60+(i-1)*300,'y':100},'data':{'title':f'节点{i}','summary':'摘要','originalPrompt':'问题','threadId':'root','threadTitle':'会话标题','status':'completed','turnIndex':i-1,'structural':False}} for i in [1,2]]
    canvas={'canvas':{'cwd':'D:\\test','threadIds':['root'],'viewport':{'x':0,'y':0,'zoom':1}},'graph':{'nodes':nodes,'edges':[{'id':'turn:t1:t2','source':'t1','target':'t2','type':'smoothstep'}],'uncertain':[]}}
    def api(route):
        u=route.request.url
        if '/api/events' in u:route.fulfill(body='',content_type='text/event-stream');return
        if '/api/canvas' in u or '/api/threads?' in u or '/answer' in u or u.endswith('/api/workspace'):pending.append(route);return
        if '/api/workspaces' in u:v={'data':[{'cwd':'D:\\test','name':'测试'},{'cwd':'D:\\other','name':'其它'}]}
        elif '/api/approvals' in u:v={'approvals':[]}
        else:v={'data':[]}
        route.fulfill(json=v)
    def resolve(part,value):
        page.wait_for_function('true')
        for r in list(pending):
            if part in r.request.url:r.fulfill(json=value);pending.remove(r)
    page.route('**/api/**',api)
    page.goto('http://127.0.0.1:5175',wait_until='domcontentloaded')
    expect(page.locator('.skeleton-host.list[aria-busy=true]')).to_be_visible()
    expect(page.locator('.skeleton-host.answer[aria-busy=true]')).to_be_visible()
    overlay=page.locator('.workbench-loading')
    expect(overlay).to_be_visible()
    def confined():
        o=overlay.bounding_box();c=page.locator('.canvas-area').bounding_box()
        assert all(abs(o[k]-c[k])<1 for k in ['x','y','width','height'])
    confined()
    page.get_by_placeholder('搜索根会话').fill('测试')
    page.get_by_role('button',name='收起对话栏').click();page.wait_for_timeout(300);confined()
    page.get_by_role('button',name='展开对话栏').click();page.wait_for_timeout(300);confined()
    page.get_by_role('button',name='新建根会话').click();expect(page.locator('.composer-modal')).to_be_visible()
    page.locator('.composer-modal .icon-button').click()
    page.screenshot(path='test-results/local-loading.png')
    resolve('/api/canvas',canvas);expect(overlay).to_have_count(0)
    # List remains independently loading while the canvas is already interactive.
    expect(page.locator('.skeleton-host.list[aria-busy=true]')).to_be_visible()
    page.get_by_placeholder('搜索根会话').fill('')
    resolve('/api/threads?',{'data':[{'id':'root','name':'测试根会话'}],'nextCursor':None})
    expect(page.get_by_role('button',name='测试根会话')).to_be_visible()
    page.locator('.turn-card').first.click()
    right=page.locator('.right-column');head=page.locator('.conversation-head');tools=page.locator('.conversation-actions')
    before=[x.bounding_box() for x in [right,head,tools]]
    expect(page.locator('.skeleton-host.answer[aria-busy=true]')).to_be_visible()
    assert overlay.count()==0
    resolve('/answer',{'data':[{'turnId':'t1','item':{'type':'agentMessage','phase':'final_answer','text':'## 第一条回答\n\n真实内容。'}}]})
    expect(page.locator('.final-answer h2')).to_have_text('第一条回答')
    expect(page.locator('.conversation-head h2')).to_have_text('节点1')
    page.get_by_role('combobox',name='节点标题模式').select_option('precise')
    expect(page.locator('.turn-card').first.locator('h3')).to_have_text('节点1')
    expect(page.locator('.conversation-head h2')).to_have_text('节点1')
    page.get_by_role('combobox',name='节点标题模式').select_option('question')
    expect(page.locator('.conversation-head h2')).to_have_text('节点1')
    expect(page.locator('.right-column .skeleton-cover.is-leaving')).to_have_count(1)
    page.wait_for_timeout(220);expect(page.locator('.skeleton-cover')).to_have_count(0)
    after=[x.bounding_box() for x in [right,head,tools]]
    for a,b in zip(before,after):
        for key in ['x','y','width','height']:assert abs(a[key]-b[key])<1
    page.locator('.turn-card').nth(1).click()
    expect(page.locator('.skeleton-host.answer[aria-busy=true]')).to_be_visible()
    page.get_by_placeholder('搜索根会话').fill('测试')
    assert overlay.count()==0
    resolve('/answer',{'data':[{'turnId':'t2','item':{'type':'agentMessage','phase':'final_answer','text':'第二条回答'}}]})
    expect(page.locator('.final-answer')).to_have_text('第二条回答')
    page.get_by_role('button',name='测试根会话').click(button='right')
    page.get_by_role('menuitem',name='定位尾部节点').click()
    expect(page.locator('.turn-card').nth(1)).to_have_class(re.compile(r'\bselected\b'))
    page.get_by_role('button',name='测试根会话').click(button='right')
    page.get_by_role('menuitem',name='定位头部节点').click()
    expect(page.locator('.turn-card').first).to_have_class(re.compile(r'\bselected\b'))
    expect(page.get_by_role('button',name='标题模式说明')).to_have_attribute('data-tooltip',re.compile('已有节点不会更改.*'))
    page.get_by_role('button',name='标题模式说明').hover()
    page.wait_for_function("getComputedStyle(document.querySelector('.toolbar-tools .title-mode-help'),'::after').opacity === '1'")
    page.get_by_role('combobox',name='切换工作区').select_option('D:\\other')
    expect(overlay).to_be_visible();confined()
    expect(page.locator('.skeleton-host.list[aria-busy=true]')).to_be_visible()
    page.get_by_role('button',name='收起会话栏').click();page.wait_for_timeout(300);confined()
    resolve('/api/workspace',{**canvas,'canvas':{**canvas['canvas'],'cwd':'D:\\other'}})
    expect(overlay).to_have_count(0)
    print('PASS independent skeletons, canvas-only overlay, sidebar collapse during loading, other-area interaction, crossfade, stable sidebar geometry, workspace switch')
    browser.close()
