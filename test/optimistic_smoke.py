import os,json,re
from pathlib import Path
Path("test-results").mkdir(exist_ok=True)
from playwright.sync_api import sync_playwright,expect
with sync_playwright() as p:
    browser=p.chromium.launch(channel=os.environ.get('PLAYWRIGHT_CHANNEL') or None)
    page=browser.new_page(viewport={'width':1440,'height':1000})
    requests=[];posts=[];checks=[];selections=[];pending=[];operations={};cwd='C:/Example'
    def node(id,thread,title):return {'id':id,'type':'turn','position':{'x':60,'y':100},'data':{'title':title,'summary':'真实回答','originalPrompt':title,'threadId':thread,'threadTitle':'Study','status':'completed','turnIndex':0,'structural':False}}
    roots={'C:/Example':[node('seed','seed-thread','原有学习记录')],'C:/Other':[]}
    def canvas():return {'canvas':{'cwd':cwd,'threadIds':[n['data']['threadId'] for n in roots[cwd]],'viewport':{'x':0,'y':0,'zoom':1}},'graph':{'nodes':roots[cwd],'edges':[],'uncertain':[]}}
    def api(route):
        global cwd
        u=route.request.url;requests.append(u)
        if route.request.method=='POST' and u.endswith('/api/threads'):
            body=route.request.post_data_json;posts.append(body);pending.append(route);return
        if '/api/operations/' in u:
            id=u.rsplit('/',1)[1];checks.append(id);value=operations.get(id)
            if value is None:route.fulfill(status=404,json={'error':'未找到创建记录；请先检查会话列表'});return
        elif u.endswith('/api/workspace'):
            cwd=route.request.post_data_json['cwd'];value=canvas()
        elif '/api/events' in u:route.fulfill(body='',content_type='text/event-stream');return
        elif '/api/canvas' in u:
            if route.request.method=='PUT':selections.append(route.request.post_data_json)
            value=canvas()
        elif '/api/threads?' in u:value={'data':[{'id':n['data']['threadId'],'name':n['data']['title']} for n in roots[cwd]],'nextCursor':None}
        elif '/api/workspaces' in u:value={'data':[{'cwd':'C:/Example','name':'Example'},{'cwd':'C:/Other','name':'Other'}]}
        elif '/api/approvals' in u:value={'approvals':[]}
        else:value={'data':[]}
        route.fulfill(json=value)
    page.add_init_script("""const originalFetch=window.fetch;window.creationPaints=[];window.fetch=function(input,init){const url=String(input);if(init?.method==='POST' && url.endsWith('/api/threads')){const body=JSON.parse(init.body);const el=document.querySelector('.react-flow__node[data-id="pending:'+body.requestId+'"]');const area=document.querySelector('.canvas-area')?.getBoundingClientRect();const b=el?.getBoundingClientRect();window.creationPaints.push(Boolean(b&&area&&b.width>0&&b.height>0&&b.right>area.left&&b.left<area.right&&b.bottom>area.top&&b.top<area.bottom));}return originalFetch.apply(this,arguments);};""")
    page.route('**/api/**',api);page.on('request',lambda req: requests.append(req.url) if '/assets/' in req.url else None)
    page.goto('http://127.0.0.1:5175');page.wait_for_load_state('networkidle')
    assert not any('/assets/Composer-' in url or '/assets/ConversationPanel-' in url for url in requests)
    def submit(text):
        page.get_by_role('button',name='新建根会话').click();page.get_by_role('combobox',name='提问标题与发送内容').fill(text)
        assert not any('/api/composer-options' in url for url in requests)
        page.get_by_role('button',name=re.compile('^创建会话')).click();expect(page.locator('.composer-modal')).to_have_count(0)
        expect(page.locator('.pending-creation')).to_be_visible();page.wait_for_function('true')
        for _ in range(100):
            if pending:break
            page.wait_for_timeout(20)
        assert pending,'preview must paint before dispatch'
        expect(page.locator('.pending-creation')).to_be_visible()
    submit('先预览，再创建')
    assert any('/assets/Composer-' in url for url in requests)
    assert not any('/assets/ConversationPanel-' in url for url in requests)
    expect(page.locator('.turn-card').filter(has_text='原有学习记录')).to_have_count(1)
    page.get_by_role('button',name='收起对话栏').click();expect(page.locator('.pending-creation')).to_be_visible();page.get_by_role('button',name='展开对话栏').click()
    page.screenshot(path='test-results/optimistic-pending.png')
    roots[cwd].append(node('real1','thread1','先预览，再创建'));pending.pop(0).fulfill(json={'threadId':'thread1','turnId':'real1'})
    expect(page.locator('.pending-creation')).to_have_count(0);expect(page.locator('.turn-card').filter(has_text='先预览，再创建')).to_have_count(1)
    submit('响应丢失也不能重复创建');body=posts[-1];pending.pop(0).abort();expect(page.locator('.status.creationError')).to_be_visible()
    roots[cwd].append(node('real2','thread2','响应丢失也不能重复创建'));operations[body['requestId']]={'status':'completed','result':{'threadId':'thread2','turnId':'real2'}}
    page.locator('.creation-check').click();expect(page.locator('.pending-creation')).to_have_count(0);assert len(posts)==2 and len(checks)==1
    submit('工作区切换期间创建');page.get_by_role('combobox',name='切换工作区').select_option('C:/Other');expect(page.locator('.pending-creation')).to_have_count(0)
    roots['C:/Example'].append(node('real3','thread3','工作区切换期间创建'));pending.pop(0).fulfill(json={'threadId':'thread3','turnId':'real3'});page.wait_for_timeout(100)
    expect(page.locator('.turn-card')).to_have_count(0)
    page.get_by_role('combobox',name='切换工作区').select_option('C:/Example');expect(page.locator('.pending-creation')).to_have_count(0);expect(page.locator('.turn-card')).to_have_count(4)
    assert len(posts)==3
    assert page.locator('.workbench-loading').count()==0
    # Two creations can resolve together; both threads remain selected.
    page.get_by_role('button',name='新建根会话').click();page.get_by_role('combobox',name='提问标题与发送内容').fill('并发节点一');page.get_by_role('button',name=re.compile('^创建会话')).click()
    expect(page.locator('.pending-creation')).to_have_count(1)
    page.get_by_role('button',name='新建根会话').click();page.get_by_role('combobox',name='提问标题与发送内容').fill('并发节点二');page.get_by_role('button',name=re.compile('^创建会话')).click()
    expect(page.locator('.pending-creation')).to_have_count(2)
    for _ in range(100):
        if len(pending)==2:break
        page.wait_for_timeout(20)
    assert len(pending)==2
    roots['C:/Example'].extend([node('real4','thread4','并发节点一'),node('real5','thread5','并发节点二')])
    pending.pop(0).fulfill(json={'threadId':'thread4','turnId':'real4'});pending.pop(0).fulfill(json={'threadId':'thread5','turnId':'real5'})
    expect(page.locator('.pending-creation')).to_have_count(0)
    assert 'thread4' in selections[-1]['threadIds'] and 'thread5' in selections[-1]['threadIds']
    # An unknown result is never replayed after the server loses its operation record.
    submit('服务重启后先检查');pending.pop(0).abort();expect(page.locator('.status.creationError')).to_be_visible();before=len(posts);page.locator('.creation-check').click();expect(page.locator('.pending-creation')).to_have_count(1);assert len(posts)==before
    page.locator('.pending-creation').click();expect(page.locator('.right-column')).to_contain_text('未找到创建记录')
    assert page.evaluate('window.creationPaints.every(Boolean) && window.creationPaints.length > 0')
    Path('test-results').mkdir(exist_ok=True);page.screenshot(path='test-results/optimistic-complete.png')
    print('PASS lazy composer/answer/catalog, painted preview before POST, nonblocking canvas, replacement, check-only recovery and workspace isolation')
    browser.close()
