import os
from playwright.sync_api import sync_playwright, expect
with sync_playwright() as p:
    browser=p.chromium.launch(channel=os.environ.get('PLAYWRIGHT_CHANNEL'),headless=True)
    page=browser.new_page(viewport={'width':1280,'height':800})
    requests=[]
    available=[{'cwd':'C:\\Example','name':'Existing'}]
    def api(route):
        url=route.request.url
        if '/api/events' in url:route.fulfill(body='',content_type='text/event-stream');return
        if '/api/workspaces' in url:
            requests.append(url);value={'data':list(available)}
        elif '/api/canvas' in url:value={'canvas':{'cwd':'C:\\Example','threadIds':[]},'graph':{'nodes':[],'edges':[],'uncertain':[]}}
        elif '/api/threads?' in url:value={'data':[],'nextCursor':None}
        elif '/api/approvals' in url:value={'approvals':[]}
        else:value={'data':[]}
        route.fulfill(json=value)
    page.route('**/api/**',api)
    page.goto('http://127.0.0.1:5175');page.wait_for_load_state('networkidle')
    picker=page.get_by_role('combobox',name='切换工作区')
    expect(picker.locator('option')).to_have_count(1)
    available.append({'cwd':'C:\\New','name':'New native project'})
    picker.focus()
    expect(picker.locator('option')).to_have_count(2)
    expect(picker.locator('option',has_text='New native project')).to_have_count(1)
    available.pop()
    page.evaluate('window.dispatchEvent(new Event("focus"))')
    expect(picker.locator('option')).to_have_count(1)
    expect(picker.locator('option',has_text='切换工作区')).to_have_count(0)
    expect(page.get_by_role('button',name='工作区切换说明')).to_have_attribute('data-tooltip', '这里列出 Codex Desktop 已有的工作区。选择后，左侧根会话和中间画布切换到该工作区；不会创建新工作区，也不会修改其它工作区的会话。')
    assert len(requests)>=3
    print('PASS workspace options refresh when dropdown gains focus and window resumes; removed projects disappear')
    browser.close()
