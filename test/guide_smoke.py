import os
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
Path('test-results').mkdir(exist_ok=True)
with sync_playwright() as p:
    browser=p.chromium.launch(channel=os.environ.get('PLAYWRIGHT_CHANNEL') or None)
    page=browser.new_page(viewport={'width':1280,'height':900})
    posts=[]
    def api(route):
        u=route.request.url
        if route.request.method=='POST':posts.append(u)
        if '/api/events' in u:route.fulfill(body='',content_type='text/event-stream');return
        if '/api/workspaces' in u:value={'data':[{'cwd':'C:/Example','name':'Example'}]}
        elif '/api/canvas' in u:value={'canvas':{'cwd':'C:/Example','threadIds':[]},'graph':{'nodes':[],'edges':[],'uncertain':[]}}
        elif '/api/threads?' in u:value={'data':[],'nextCursor':None}
        elif '/api/approvals' in u:value={'approvals':[]}
        else:value={'data':[]}
        route.fulfill(json=value)
    page.route('**/api/**',api)
    page.goto('http://127.0.0.1:5175');page.wait_for_load_state('networkidle')
    page.get_by_role('button',name='使用说明').click()
    guide=page.get_by_role('dialog',name='把对话看成一棵树')
    expect(guide).to_be_visible()
    for label in ['根会话','轮次节点','分支','从这里开始','使用前知道']:
        expect(guide.get_by_text(label,exact=True).first).to_be_visible()
    page.screenshot(path='test-results/guide.png')
    page.keyboard.press('Escape');expect(guide).to_have_count(0)
    page.get_by_role('button',name='使用说明').click();expect(guide).to_be_visible()
    guide.get_by_role('button',name='开始使用').click();expect(guide).to_have_count(0)
    assert not posts
    print('PASS persistent guide entry, concepts, steps, keyboard close, reopen and no session mutations')
    browser.close()
