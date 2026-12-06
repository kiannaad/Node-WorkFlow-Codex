import os
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as p:
    browser = p.chromium.launch(channel=os.environ.get('PLAYWRIGHT_CHANNEL'), headless=True)
    page = browser.new_page(viewport={'width': 1400, 'height': 900})
    calls = []
    node = {'id': 't1', 'type': 'turn', 'position': {'x': 80, 'y': 100}, 'data': {'title': '代码', 'summary': '', 'originalPrompt': '代码', 'threadId': 'root', 'threadTitle': '代码', 'status': 'completed', 'turnIndex': 0, 'structural': False}}
    def api(route):
        url = route.request.url
        if '/api/events' in url: route.fulfill(body='', content_type='text/event-stream'); return
        if '/api/open-file' in url:
            calls.append(route.request.post_data_json)
            route.fulfill(json={'ok': True}); return
        if '/answer' in url:
            value = {'data': [{'turnId': 't1', 'item': {'type': 'agentMessage', 'phase': 'final_answer', 'text': '[index.ts](C:/work/index.ts) and [line](C:/work/index.ts#L42)'}}]}
        elif '/api/canvas' in url: value = {'canvas': {'cwd': 'C:\\work', 'threadIds': ['root']}, 'graph': {'nodes': [node], 'edges': [], 'uncertain': []}}
        elif '/api/threads?' in url: value = {'data': [{'id': 'root', 'name': '代码'}], 'nextCursor': None}
        elif '/api/approvals' in url: value = {'approvals': []}
        else: value = {'data': []}
        route.fulfill(json=value)
    page.route('**/api/**', api)
    page.goto('http://127.0.0.1:5175')
    page.locator('.turn-card').first.click()
    link = page.locator('.final-answer a').first
    expect(link).to_be_visible()
    link.click()
    expect(page.get_by_role('menu', name='文件打开方式')).to_have_count(0)
    expect(page.locator('.link-status')).to_contain_text('已发送打开请求')
    assert len(calls) == 1 and calls[-1]['path'] == 'C:/work/index.ts' and calls[-1].get('mode') is None
    link.click(button='right')
    menu = page.get_by_role('menu', name='文件打开方式')
    expect(menu).to_be_visible()
    menu.get_by_role('menuitem', name='在 VS Code 中打开').dispatch_event('pointerdown', {'pointerType': 'mouse', 'button': 0})
    assert calls[-1]['mode'] == 'editor'
    expect(menu).to_have_count(0)
    link.click(button='right'); menu.get_by_role('menuitem', name='使用默认应用打开').click()
    assert calls[-1]['mode'] == 'default'
    link.click(button='right'); menu.get_by_role('menuitem', name='在资源管理器中显示').click()
    assert calls[-1]['mode'] == 'reveal'
    link.click(button='right'); page.keyboard.press('Escape'); expect(menu).to_have_count(0)
    link.click(button='right'); page.locator('.link-menu-dismiss').click(position={'x': 10, 'y': 10}); expect(menu).to_have_count(0)
    page.locator('.final-answer a').nth(1).click()
    assert calls[-1]['path'].endswith('#L42')
    print('PASS local file link menu, open modes, Escape and line link')
    browser.close()
