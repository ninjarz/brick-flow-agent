import { expect, test } from '@playwright/test'

test('v44 scenes reopen from the real library, update explicitly, survive reload, and duplicate without overwriting', async ({page}) => {
  test.setTimeout(150_000)
  await page.addInitScript(()=>localStorage.setItem('brick-flow-agent:locale:v1','zh-CN'))
  await page.route('**/brick-flow-visuals/**', route => route.abort())
  await page.goto('./?preset=robot', {waitUntil:'domcontentloaded'})
  await expect(page.locator('main[data-workspace-storage="saved"]')).toBeVisible({timeout:45_000})
  await page.evaluate(async ()=>{
    const world = {
      id:'world-original',planId:'original',randomSeed:42,elapsedSeconds:0,paused:true,
      entities:[],parties:[],events:[],pendingImpacts:[],hiddenTargets:[{kind:'brick',id:'one'}],
      narrative:{processedEventIds:[],memoriesByEntityId:{},cluesByEntityId:{},relationshipsByEntityId:{},stories:[],directorTurns:[]},
      scenarios:[{id:'story',assetId:'story',title:'旧剧情',description:'',processedEventIds:[],graph:{nodes:[{id:'start',kind:'start',position:{x:0,y:0}}],edges:[]}}]
    }
    const plan={id:'original',source:'template-local',prompt:'old',title:'旧版个人场景',bricks:[{id:'one',brickId:'brick-2x2',color:'blue',pose:{xStud:0,yStud:0,zStud:0,rotationQuarterTurns:0}}],steps:[]}
    const open=indexedDB.open('brick-flow-agent')
    const db=await new Promise<IDBDatabase>((ok,fail)=>{open.onsuccess=()=>ok(open.result);open.onerror=()=>fail(open.error)})
    const tx=db.transaction('large-values','readwrite'),store=tx.objectStore('large-values')
    store.put([{id:'original-entry',name:plan.title,planId:plan.id,savedAt:1,revision:2,partCount:1,storylineCount:1,characterCount:0}],'personal-scene-library:index:v1')
    store.put({world,plan,prompt:plan.prompt},'personal-scene-library:content:v1:original-entry')
    await new Promise<void>((ok, fail)=>{tx.oncomplete=()=>ok();tx.onabort=()=>fail(tx.error)})
    db.close()
  })
  const library=page.getByRole('button',{name:'作品与素材',exact:true})
  await library.click()
  const modal=page.getByRole('dialog')
  await modal.getByRole('button',{name:'场景',exact:true}).click()
  await modal.getByRole('button',{name:'我的场景',exact:true}).click()
  page.once('dialog',d=>d.accept())
  await modal.getByRole('button',{name:'打开编辑'}).click()
  await expect(page.getByLabel('当前作品名称',{exact:true})).toHaveText('旧版个人场景')
  await library.click()
  await modal.getByRole('button',{name:'当前作品',exact:true}).click()
  const name=modal.getByLabel('场景名称',{exact:true})
  await name.fill('更新后的场景')
  await modal.getByRole('button',{name:'更新场景'}).click()
  await expect(modal.getByRole('status')).toContainText('已保存')
  await name.fill('第二份')
  await modal.getByRole('button',{name:'另存为',exact:true}).click()
  await expect.poll(async()=>page.evaluate(async ()=>{
    const read = <T,>(request:IDBRequest<T>)=>new Promise<T>((ok,fail)=>{request.onsuccess=()=>ok(request.result);request.onerror=()=>fail(request.error)})
    const db=await read(indexedDB.open('brick-flow-agent'))
    try {
      const store=db.transaction('large-values','readonly').objectStore('large-values')
      const [entries,snapshot]=await Promise.all([read(store.get('personal-scene-library:index:v1')),read(store.get('personal-scene-library:content:v1:original-entry'))])
      return {names:entries.map((e:{name:string})=>e.name),rev:entries.find((e:{id:string})=>e.id==='original-entry').revision,hidden:snapshot.world.hiddenTargets}
    } finally {db.close()}
  })).toEqual({names:['第二份','更新后的场景'],rev:3,hidden:[{kind:'brick',id:'one'}]})
  await page.reload()
  await library.click()
  await modal.getByRole('button',{name:'场景',exact:true}).click()
  await modal.getByRole('button',{name:'我的场景',exact:true}).click()
  await expect(modal.getByRole('heading',{name:'第二份'})).toBeVisible()
  await modal.getByText('历史版本', { exact: true }).click()
  page.once('dialog', d => d.accept())
  await modal.getByRole('button', { name: '打开为副本 · v2' }).click()
  await expect(page.getByLabel('当前作品名称', { exact: true })).toHaveText('旧版个人场景')
  await library.click()
  await modal.getByRole('button', { name: '当前作品', exact: true }).click()
  await expect(modal.getByRole('button', { name: '更新场景' })).toHaveCount(0)
})
