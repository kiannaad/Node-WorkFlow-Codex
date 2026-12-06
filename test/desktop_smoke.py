import os, json, re
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

resource=Path('test-results/desktop.html').read_text(encoding='utf-8')
nodes=[{'id':'t1','type':'turn','position':{'x':60,'y':100},'data':{'title':'Desktop demo','summary':'Example','originalPrompt':'Example','threadId':'root','threadTitle':'Demo','status':'completed','turnIndex':0,'structural':False}}]
canvas={'canvas':{'cwd':'C:\\Example','threadIds':['root'],'viewport':{'x':0,'y':0,'zoom':1}},'graph':{'nodes':nodes,'edges':[],'uncertain':[]}}
host='''<script>
const canvas=CANVAS;
window.creationRequest=null;
window.openFileRequests=[];
window.finishCreation=()=>{
 const pending=window.creationRequest;
 const request=JSON.parse(pending.request.params.arguments.body);
 const id='desktop-created-turn';
 canvas.graph.nodes.push({id,type:'turn',position:{x:400,y:100},data:{title:request.prompt,summary:'Created',originalPrompt:request.prompt,threadId:'desktop-created',threadTitle:'Created',status:'completed',turnIndex:0,structural:false}});
 canvas.canvas.threadIds.push('desktop-created');
 pending.source.postMessage({jsonrpc:'2.0',id:pending.request.id,result:{structuredContent:{value:{threadId:'desktop-created',turnId:id}},content:[]}},'*');
};
window.addEventListener('message',event=>{
 const request=event.data;if(request?.jsonrpc!=='2.0'||request.id===undefined)return;
 let result={};
 if(request.method==='tools/call'){
  const path=request.params.arguments.path;let value={data:[]};
  if(path==='/api/threads' && request.params.arguments.method==='POST'){window.creationRequest={request,source:event.source};return;}
  if(path==='/api/open-file')window.openFileRequests.push(JSON.parse(request.params.arguments.body));
  if(path.includes('/api/canvas'))value=canvas;
  else if(path.includes('/answer'))value={data:[{turnId:'t1',item:{type:'agentMessage',phase:'final_answer',text:'[agent.ts](D:/DeepseekHarness/resources/app/dsh/node_modules/@deepseek-ai/dsh-agent-loop/src/agent.ts)\\n\\n```mermaid\\nflowchart LR\\n A --> B\\n```'}}]};
  else if(path.includes('/api/threads?'))value={data:canvas.graph.nodes.map(node=>({id:node.data.threadId,name:node.data.threadTitle})),nextCursor:null};
  else if(path.includes('/api/revision'))value={revision:1};
  else if(path.includes('/api/approvals'))value={approvals:[]};
  result={structuredContent:{value},content:[]};
 }
 event.source.postMessage({jsonrpc:'2.0',id:request.id,result},'*');
});
</script>'''.replace('CANVAS',json.dumps(canvas))
with sync_playwright() as p:
    browser=p.chromium.launch(channel=os.environ.get('PLAYWRIGHT_CHANNEL'),headless=True)
    page=browser.new_page(viewport={'width':1440,'height':900})
    errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.on('console',lambda message:print('CONSOLE:',message.text[:200],flush=True) if message.type=='error' else None)
    page.route('http://desktop.example.test/**',lambda route:route.fulfill(body=resource,content_type='text/html'))
    page.set_content(host+'<iframe id="app" sandbox="allow-scripts" style="width:1400px;height:850px;border:0" src="http://desktop.example.test/app"></iframe>',wait_until='domcontentloaded')
    frame=page.frame_locator('#app')
    expect(frame.locator('.turn-card')).to_have_count(1,timeout=10000)
    frame.get_by_role('button',name='使用说明').click()
    expect(frame.get_by_role('dialog',name='把对话看成一棵树')).to_be_visible()
    frame.get_by_role('button',name='关闭使用说明').click()
    frame.locator('.turn-card').click()
    link=frame.locator('.final-answer a').first
    expect(link).to_be_visible()
    link.click(button='right')
    frame.get_by_role('menuitem',name='在资源管理器中显示').dispatch_event('pointerdown',{'pointerType':'mouse','button':0})
    page.wait_for_function('window.openFileRequests.length === 1')
    expect(frame.locator('.link-status')).to_contain_text('已发送打开请求')
    assert page.evaluate('window.openFileRequests[0].mode')=='reveal'
    link.click(button='right')
    frame.get_by_role('menuitem',name='在 VS Code 中打开').click()
    page.wait_for_function('window.openFileRequests.length === 2')
    assert page.evaluate('window.openFileRequests[1].mode')=='editor'
    expect(frame.locator('.mermaid-diagram svg')).to_have_count(1,timeout=30000)
    frame.get_by_role('button',name='单独浏览图表').click()
    expect(frame.get_by_role('dialog')).to_be_visible()
    frame.get_by_role('button',name='关闭',exact=True).click()
    frame.get_by_role('button',name='新建根会话').click()
    frame.get_by_role('combobox',name='提问标题与发送内容').fill('Desktop opaque-frame preview')
    frame.get_by_role('button',name=re.compile('^创建会话')).click()
    expect(frame.locator('.composer-modal')).to_have_count(0)
    expect(frame.locator('.pending-creation')).to_be_visible()
    page.wait_for_function('window.creationRequest !== null')
    expect(frame.locator('.pending-creation')).to_be_visible()
    page.evaluate('window.finishCreation()')
    expect(frame.locator('.pending-creation')).to_have_count(0)
    expect(frame.locator('.turn-card').filter(has_text='Desktop opaque-frame preview')).to_have_count(1)
    assert not errors,errors
    print('PASS packaged self-contained Desktop HTML inside opaque sandbox iframe, mocked MCP bridge, lazy component, Mermaid and preview-before-creation')
    browser.close()
