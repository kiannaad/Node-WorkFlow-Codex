import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
with sync_playwright() as p:
    browser=p.chromium.launch(channel=os.environ.get('PLAYWRIGHT_CHANNEL') or None)
    page=browser.new_page(viewport={'width':1400,'height':1000})
    options=[{'id':'skill:study','name':'study','label':'Study 学习','description':'系统学习与逐题练习','kind':'skill','path':'C:/skills/study/SKILL.md'},{'id':'plugin:docs','name':'docs','label':'Documents','description':'创建与编辑文档','kind':'mention','path':'plugin://docs@example'}]+[{'id':f'skill:item{i}','name':f'item{i}','label':f'技能 {i}','description':'可用技能','kind':'skill','path':f'C:/skills/item{i}/SKILL.md'} for i in range(18)]
    def api(route):
        url=route.request.url
        if '/api/composer-options' in url: value={'data':options}
        elif '/api/workspaces' in url:value={'data':[{'cwd':'C:/Example','name':'Example'}]}
        elif '/api/canvas' in url:value={'canvas':{'cwd':'C:/Example','threadIds':[]},'graph':{'nodes':[],'edges':[],'uncertain':[]}}
        elif '/api/threads?' in url:value={'data':[],'nextCursor':None}
        elif '/api/approvals' in url:value={'approvals':[]}
        else:value={'data':[]}
        route.fulfill(json=value)
    page.route('**/api/**',api)
    page.goto('http://127.0.0.1:5175');page.wait_for_load_state('networkidle')
    page.get_by_role('button',name='新建根会话').click()
    editor=page.get_by_role('combobox',name='提问标题与发送内容')
    editor.fill('未发送的根会话草稿')
    page.get_by_role('button',name='×').click()
    page.get_by_role('button',name='新建根会话').click()
    editor=page.get_by_role('combobox',name='提问标题与发送内容')
    expect(editor).to_have_value('未发送的根会话草稿')
    page.reload();page.wait_for_load_state('networkidle')
    page.get_by_role('button',name='新建根会话').click()
    editor=page.get_by_role('combobox',name='提问标题与发送内容')
    expect(editor).to_have_value('未发送的根会话草稿')
    editor.fill('/');expect(page.get_by_role('listbox')).to_be_visible();expect(page.get_by_role('listbox').get_by_role('option')).to_have_count(19)
    editor.press('ArrowDown');expect(page.locator('#composer-option-1')).to_have_attribute('aria-selected','true')
    editor.press('Escape');expect(page.get_by_role('listbox')).to_have_count(0)
    editor.fill('/stu');editor.press('Tab');expect(editor).to_have_value('/study ');page.wait_for_function('document.querySelector(".command-editor textarea").selectionStart === 7');expect(page.locator('.command-token')).to_have_text('/study')
    editor.press('End');editor.press('Space');editor.type('@doc');expect(page.get_by_role('listbox').get_by_role('option')).to_have_count(1);box=page.get_by_role('listbox').get_by_role('option').bounding_box();page.mouse.click(box['x']+box['width']/2,box['y']+box['height']/2);expect(page.locator('.command-token')).to_have_count(2)
    expect(page.locator('.command-hint')).to_contain_text('2 个引用已识别')
    editor.fill('/unknown ');expect(page.locator('.command-token')).to_have_count(0)
    editor.fill('@');expect(page.get_by_role('listbox').get_by_role('option')).to_have_count(20)
    popup=page.get_by_role('listbox');assert popup.evaluate('(e)=>e.scrollHeight>e.clientHeight')
    popup.hover();page.mouse.wheel(0,500);page.wait_for_function('document.querySelector(".command-popup").scrollTop > 0')
    page.get_by_text('提问标题与发送内容',exact=True).click();expect(popup).to_have_count(0)
    editor.fill('/study 请帮我学习 TypeScript，使用 @docs 记录笔记。')
    # Clipboard images and copied video files enter the same attachment list as drag-and-drop.
    editor.evaluate("""element => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array([137,80,78,71])], 'image.png', {type:'image/png'}));
      element.dispatchEvent(new ClipboardEvent('paste', {bubbles:true, cancelable:true, clipboardData:transfer}));
    }""")
    expect(page.locator('.composer-attachments li')).to_contain_text('粘贴图片-')
    editor.evaluate("""element => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array([0,0,0,24])], 'clip.mp4', {type:'video/mp4'}));
      element.dispatchEvent(new ClipboardEvent('paste', {bubbles:true, cancelable:true, clipboardData:transfer}));
    }""")
    expect(page.locator('.composer-attachments li')).to_have_count(2)
    expect(page.locator('.composer-attachments li').nth(1)).to_contain_text('clip.mp4')
    # A mention followed directly by punctuation stays ordinary text; recognized tokens require a complete name.
    Path('test-results').mkdir(exist_ok=True)
    page.screenshot(path='test-results/composer-commands.png')
    page.get_by_role('button',name='创建会话').click()
    expect(page.locator('.composer-modal')).to_have_count(0)
    page.get_by_role('button',name='新建根会话').click()
    expect(page.get_by_role('combobox',name='提问标题与发送内容')).to_have_value('')
    print('PASS slash/at filtering, keyboard/click selection, token highlighting, scroll, unknown tokens and outside dismissal')
    browser.close()
