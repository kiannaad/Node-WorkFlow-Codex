import os
from playwright.sync_api import sync_playwright, expect
with sync_playwright() as p:
    browser=p.chromium.launch(channel=os.environ.get("PLAYWRIGHT_CHANNEL"),headless=True)
    page=browser.new_page(viewport={'width':1440,'height':900})
    scripts=[]; answers=[]
    page.on('request',lambda request:scripts.append(request.url) if request.resource_type=='script' else None)
    nodes=[{'id':f't{i}','type':'turn','position':{'x':60+(i-1)*300,'y':100},'data':{'title':f'Demo {i}','summary':'Example','originalPrompt':'Example','threadId':'root','threadTitle':'Demo','status':'completed','turnIndex':i-1,'structural':False}} for i in [1,2]]
    def api(route):
        u=route.request.url
        if '/api/events' in u:route.fulfill(body='',content_type='text/event-stream');return
        if '/answer' in u:
            answers.append(u)
            text='A plain answer.' if '/t1/' in u else '```mermaid\nflowchart LR\n A[Input] --> B[Output]\n```\n\n```mermaid\nsequenceDiagram\n participant A\n participant B\n A->>B: Hello\n```'
            v={'data':[{'turnId':'t1','item':{'type':'agentMessage','phase':'final_answer','text':text}}]}
        elif '/api/canvas' in u:v={'canvas':{'cwd':'C:\\Example','threadIds':['root'],'viewport':{'x':0,'y':0,'zoom':1}},'graph':{'nodes':nodes,'edges':[],'uncertain':[]}}
        elif '/api/threads?' in u:v={'data':[{'id':'root','name':'Demo'}],'nextCursor':None}
        elif '/api/approvals' in u:v={'approvals':[]}
        else:v={'data':[]}
        route.fulfill(json=v)
    page.route('**/api/**',api)
    page.goto('http://127.0.0.1:5175');page.wait_for_load_state('networkidle')
    assert not any('MermaidDiagram' in url for url in scripts)
    page.locator('.turn-card').first.click();expect(page.locator('.final-answer')).to_have_text('A plain answer.')
    assert not any('MermaidDiagram' in url for url in scripts)
    page.locator('.turn-card').nth(1).click()
    previews=page.get_by_role('button',name='单独浏览图表')
    expect(previews).to_have_count(2,timeout=30000)
    assert any('MermaidDiagram' in url for url in scripts)
    assert page.locator('.mermaid-diagram svg').count()==2
    previews.first.click();expect(page.get_by_role('dialog')).to_be_visible()
    page.get_by_role('button',name='放大',exact=True).click();expect(page.get_by_text('125%',exact=True)).to_be_visible()
    page.keyboard.press('Escape');expect(page.get_by_role('dialog')).to_have_count(0)
    page.locator('.turn-card').first.click();expect(page.locator('.final-answer')).to_have_text('A plain answer.')
    assert len(answers)==2,'completed answer revisit must use the client cache'
    print('PASS lazy browser diagram engine, flowchart/sequence rendering, modal zoom/Esc, completed-answer revisit cache')
    browser.close()
