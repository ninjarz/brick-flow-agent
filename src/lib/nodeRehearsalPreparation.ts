import type { BuildPlan } from '../types/bricks'
import type { WorldEvent, WorldScenarioAction, WorldScenarioConditionGroup, WorldScenarioGraphNode, WorldScenarioRuntime, WorldState } from '../types/world'
import { applyScenarioAction, evaluateWorldScenarioConditions } from './worldScenarioRuntime'
import { applyScenarioEffects, type ScenarioEffect } from './worldScenarioExtensions'
import { startGraphAtNode } from './worldScenarioGraphAuthoring'
import { stageWorldScenarioRehearsal } from './worldScenarioPlaytest'

export type NodeRehearsalPreparation =
  | { kind: 'ready'; world: WorldState; warnings: string[] }
  | { kind: 'choose'; key: string; title: string; options: { id: string; label: string }[] }
  | { kind: 'blocked'; reason: string }
type Options = { plan?: BuildPlan; choices?: Record<string, string>; locale?: 'zh-CN' | 'en-US' }
type Stop = Exclude<NodeRehearsalPreparation, { kind:'ready' }>
class PreparationStop { constructor(readonly result: Stop) {} }

/** Non-gameplay authoring tool. Replay only the authored consequences of a route into an
 * isolated snapshot; never forge combat, player inputs or completion events in the game log. */
export function prepareNodeRehearsal(baseline: WorldState, scenarioId: string, nodeId: string, options: Options = {}): NodeRehearsalPreparation {
  const zh = options.locale !== 'en-US', t = (cn: string, en: string) => zh ? cn : en
  const stop = (reason: string): never => { throw new PreparationStop({kind:'blocked',reason}) }
  const warn = new Set<string>(), active = new Set<string>()
  const applied = new Map<string, Set<string>>()
  const portsTaken = new Map<string, string>()
  const target = baseline.scenarios.find(s=>s.id===scenarioId)
  if (!target?.graph.nodes.some(n=>n.id===nodeId)) return {kind:'blocked',reason:t('找不到所选节点。','The selected node no longer exists.')}
  // Never apply relationship deltas twice to an already-running snapshot.
  if (target.graphState?.tokens.some(token=>token.nodeId===nodeId)) {
    const world = structuredClone(baseline)
    return {kind:'ready',world:{...world,paused:true,scenarios:world.scenarios.map(s=>s.id===scenarioId?s:{...s,enabled:false})},warnings:[]}
  }
  if (baseline.scenarios.some(s=>s.outcomeId || Object.entries(s.graphState?.nodeRunCounts ?? {}).some(([id,count])=>
    count>0 && s.graph.nodes.find(n=>n.id===id)?.kind!=='start'))) {
    return {kind:'blocked',reason:t('这个快照已经运行过剧情，不能重复叠加前置效果。请使用开玩前的原始场景，或保留当前进度试演。','This snapshot already contains story progress. Choose the original opening or rehearse with the current state.')}
  }
  let world = structuredClone(baseline), budget = 0
  const line = (id: string) => world.scenarios.find(s=>s.id===id)!
  const replaceLine = (s: WorldScenarioRuntime) => {world={...world,scenarios:world.scenarios.map(v=>v.id===s.id?s:v)}}
  const runAction = (s: WorldScenarioRuntime, node: WorldScenarioGraphNode, action: WorldScenarioAction) => {
    const effects: ScenarioEffect[]=[]
    // Only the executor's provenance ID is needed. This is NOT a gameplay event.
    const source: WorldEvent={id:'rehearsal:'+s.id+':'+node.id,type:'interaction',actorId:s.id,timeSeconds:world.elapsedSeconds}
    if(action.type==='start-voyage' || action.type==='world-object')
      stop(t('“'+(node.title||node.id)+'”需要实际船程或场景积木变化，请从存档试演。','This route needs a live voyage or brick-state change: '+(node.title||node.id)))
    if(action.type==='issue-command' && ['attack','revive','move','interact','patrol','wander'].includes(action.command.type)) {
      warn.add(t('前序行动只回放编剧写明的状态，不模拟战斗、寻路或随机移动。','Only authored state changes are replayed; combat and navigation are not simulated.'))
      return // do not enqueue stale commands to unexpectedly run *after* entering the chosen node.
    }
    const before=world
    world=applyScenarioAction(world,s,action,source,options.plan,effects)
    if(world.narrative.stories!==before.narrative.stories && /^(Scenario action skipped|Scenario command rejected)$/.test(world.narrative.stories.at(-1)?.title??''))
      stop(t('无法还原节点“'+(node.title||node.id)+'”的实际动作。','Could not apply the authored action at '+(node.title||node.id)))
    if(effects.length)world={...world,scenarios:applyScenarioEffects(world.scenarios,effects,world.elapsedSeconds)}
  }
  const visit = (lineId:string,endId:string,includeEnd:boolean) => {
    if(active.has(lineId)) stop(t('剧情线之间存在循环依赖，需要真实进度。','Circular storyline prerequisites require a live checkpoint.'))
    const appliedNodes = applied.get(lineId) ?? new Set<string>()
    applied.set(lineId, appliedNodes)
    if (includeEnd && appliedNodes.has(endId)) return
    active.add(lineId)
    const s=line(lineId), graph=s.graph
    const byId=new Map(graph.nodes.map(n=>[n.id,n]))
    const outgoing=new Map<string,typeof graph.edges>(), incoming=new Map<string,string[]>()
    for(const edge of graph.edges){
      const o=outgoing.get(edge.from.nodeId)??[];o.push(edge);outgoing.set(edge.from.nodeId,o)
      const i=incoming.get(edge.to)??[];i.push(edge.from.nodeId);incoming.set(edge.to,i)
    }
    const canReach=(skip:Set<string>)=>{
      const found=new Set<string>(), stack=[endId]
      while(stack.length){const id=stack.pop()!;if(skip.has(id)||found.has(id))continue;found.add(id);stack.push(...(incoming.get(id)??[]))}
      return found
    }
    const relevant=canReach(new Set()), starts=graph.nodes.filter(n=>n.kind==='start'&&relevant.has(n.id))
    if(starts.length!==1)stop(t('没有唯一的可追溯起点：'+s.title,'No unique reachable start in '+s.title))
    const completed=new Set<string>(), joins=new Map<string,Set<string>>(), queue=[{id:starts[0].id,from:''}]
    let reached=false
    const resolveRequired=(group:WorldScenarioConditionGroup)=>{
      if(group.negate||group.mode!=='all'||evaluateWorldScenarioConditions(world,group))return
      // Stage dependencies first, since completing them may consume or replace a clue.
      for (const c of [...group.conditions].sort((a,b)=>Number(a.type==='clue')-Number(b.type==='clue'))) {
        if(evaluateWorldScenarioConditions(world,{mode:'all',conditions:[c]}))continue
        if (c.type==='clue') {
          const causes=world.scenarios.flatMap(src=>active.has(src.id)?[]:src.graph.nodes.flatMap(n=>n.kind==='action'&&n.action.type==='grant-clue'&&n.action.entityId===c.entityId&&n.action.clue.id===c.clueId&&!applied.get(src.id)?.has(n.id)?[{src,n}]:[]))
          if(causes.length===1)visit(causes[0].src.id,causes[0].n.id,true)
          continue
        }
        if((c.type!=='scenario-outcome'&&c.type!=='stage-status')||c.scenarioId===s.id)continue
        const src=world.scenarios.find(v=>v.id===c.scenarioId)
        if(!src)continue
        if(c.type==='stage-status' && c.status==='completed' && (c.minRuns??1)<=1)visit(src.id,c.stageId,true)
        else if(c.type==='scenario-outcome' && c.outcomeId){
          const causes=src.graph.nodes.filter(n=>(n.kind==='outcome'&&n.outcomeId===c.outcomeId)||(n.kind==='action'&&n.action.type==='set-outcome'&&n.action.outcomeId===c.outcomeId))
          if(causes.length===1)visit(src.id,causes[0].id,true)
        }
      }
    }
    while(queue.length){
      if(++budget>2048)stop(t('前置路径过长或有循环，请从实际存档试演。','The route is too long or contains a loop. Use a live checkpoint.'))
      const {id,from}=queue.shift()!, n=byId.get(id)
      if(!n)stop(t('节点引用已失效。','Invalid graph reference.'))
      const node=n!, name=node.title||node.id
      if(node.kind==='join'&&node.mode==='any'&&(incoming.get(id)??[]).length>1)
        stop(t('并行汇合“'+name+'”由实际先后顺序决定，请从现场进度试演。','The winning parallel branch at '+name+' depends on live execution order.'))
      if(id===endId&&!includeEnd){
        // A target wait stays waiting. Restore only its explicit, unambiguous prerequisites,
        // without invoking the selected trigger itself or choosing between multiple available cases.
        if (node.kind==='wait' && node.cases.length===1) {
          const tr=node.cases[0].trigger
          if(tr.conditions && (tr.alternatives??[]).every(a=>JSON.stringify(a.conditions)===JSON.stringify(tr.conditions))) {
            resolveRequired(tr.conditions)
            if(!evaluateWorldScenarioConditions(world,tr.conditions))warn.add(t('所选等待节点仍有现场条件未满足，请按试演快捷行动中的提示验证。','The selected wait still has live conditions to satisfy; check the rehearsal action hint.'))
          }
        }
        if(queue.length)warn.add(t('选中节点同时还有并行活动，本次仅试演所选节点。','Other parallel activities may still be running; only the selected node is rehearsed.'))
        reached=true;break
      }
      if(node.kind==='join'&&node.mode==='all'){
        const arrivals=joins.get(id)??new Set<string>();arrivals.add(from);joins.set(id,arrivals)
        if(!(incoming.get(id)??[]).every(pred=>arrivals.has(pred)))continue
      }
      if(completed.has(id)) stop(t('“'+name+'”有多次执行或先到先得的分支，需要真实进度。','Repeated/racing execution at '+name+' needs a live checkpoint.'))
      const wasApplied=appliedNodes.has(id)
      if(!wasApplied && node.kind==='action')runAction(line(lineId),node,node.action)
      if(!wasApplied && node.kind==='outcome') runAction(line(lineId),node,{type:'set-outcome',outcomeId:node.outcomeId,lock:node.lock,haltCampaign:node.haltCampaign})
      // Completing a dependency wait must at least restore its explicit prerequisites.
      if(id===endId&&includeEnd&&node.kind==='wait'&&!wasApplied) {
        const tr=node.cases.length===1?node.cases[0].trigger:undefined
        if(tr?.conditions)resolveRequired(tr.conditions)
        if(tr?.conditions && !evaluateWorldScenarioConditions(world,tr.conditions))stop(t('关联等待节点“'+name+'”前置条件未满足。','Dependent wait '+name+' has unsatisfied prerequisites.'))
        warn.add(t('关联等待节点按试演路线完成，不伪造现场事件。','A dependent wait is assumed complete for rehearsal, without fabricating a live event.'))
      }
      appliedNodes.add(id)
      if(node.kind==='outcome'&&id!==endId&&node.endStoryline!==false)
        stop(t('前置路线在“'+name+'”已经结束。','The storyline already ends at '+name))
      completed.add(id)
      const now=line(lineId), state=now.graphState??startGraphAtNode(now,id,world)!.graphState!
      replaceLine({...now,graphState:{...state,tokens:[],nodeRunCounts:{...state.nodeRunCounts,[id]:1},nodeLastFiredAt:{...state.nodeLastFiredAt,[id]:world.elapsedSeconds}}})
      if(id===endId){reached=true;break}
      const available=canReach(completed)
      const edges=(outgoing.get(id)??[]).filter(e=>available.has(e.to))
      if(!edges.length)continue
      const ports=[...new Set(edges.map(e=>e.from.port))]
      let port=ports[0]
      const portKey=JSON.stringify([s.id,id])
      const previousPort=portsTaken.get(portKey)
      if(previousPort) {
        if(!ports.includes(previousPort))stop(t('已选前置分支无法到达“'+name+'”。','Previously chosen branch cannot reach '+name))
        port=previousPort
      } else if(node.kind==='check'){
        const first=node.cases.find(c=>evaluateWorldScenarioConditions(world,c.conditions))
        port=first?.id??'else'
        if(!ports.includes(port)) {
          // Restore an explicit external dependency only when a unique route requires it.
          const only=ports.length===1&&node.cases.find(c=>c.id===ports[0])
          if(only)resolveRequired(only.conditions)
          port=node.cases.find(c=>evaluateWorldScenarioConditions(world,c.conditions))?.id??'else'
          if(!ports.includes(port))stop(t('“'+name+'”的判断条件在前置快照中不成立。','The condition at '+name+' is not satisfied by this snapshot.'))
        }
      } else if(ports.length>1){
        const key=JSON.stringify([s.id,id]), chosen=options.choices?.[key]
        if(!chosen||!ports.includes(chosen)){
          const labels=ports.map(p=>{
            const branch=(node.kind==='wait'?node.cases:node.kind==='dialogue'?node.choices:[])?.find(c=>c.id===p)
            const next=byId.get(edges.find(e=>e.from.port===p)!.to)
            return {id:p,label:branch?.label||next?.title||(p==='timeout'?t('超时','Timeout'):p)}
          })
          throw new PreparationStop({kind:'choose',key,title:name,options:labels})
        }
        port=chosen
      }
      portsTaken.set(portKey,port)
      if(node.kind==='wait'&&!wasApplied){
        const trig=node.cases.find(c=>c.id===port)?.trigger
        if(trig){
          const triggers=[trig,...(trig.alternatives??[])]
          if(trig.conditions && triggers.every(v=>JSON.stringify(v.conditions)===JSON.stringify(trig.conditions)))resolveRequired(trig.conditions)
          if(!triggers.some(v=>!v.conditions||evaluateWorldScenarioConditions(world,v.conditions)))
            stop(t('“'+name+'”要求的前置条件未满足；可使用现场进度。','Prerequisites at '+name+' were not met; use a live checkpoint.'))
          if(triggers.some(v=>['health-threshold','downed','defeated','damage','attack','revive','heal'].includes(v.eventType)))
            warn.add(t('前序战斗作为所选剧情路线，不伪造击杀、血量、救援或掉落。','Combat gates are route assumptions, not fabricated kills, health, rescues or loot.'))
          else warn.add(t('已按所选路线略过先前触发事件，不伪造玩家交互或行走轨迹。','Earlier trigger events are treated as route assumptions; player interactions and travel are not fabricated.'))
        }
      }
      if((outgoing.get(id)??[]).some(e=>e.from.port===port&&!available.has(e.to)))
        warn.add(t('没有通向所选节点的并行支线未回放。','Parallel branches outside the selected route were not replayed.'))
      for(const edge of edges.filter(e=>e.from.port===port))queue.push({id:edge.to,from:id})
    }
    if(!reached)stop(t('无法从完整前置路径到达该节点：'+(byId.get(endId)?.title||endId),'No complete route reaches '+(byId.get(endId)?.title||endId)))
    active.delete(lineId)
  }
  try{
    visit(scenarioId,nodeId,false)
    const replayed=line(scenarioId)
    const staged=stageWorldScenarioRehearsal(world,scenarioId,nodeId)!
    const selected=staged.scenarios.find(s=>s.id===scenarioId)!
    const restored={...selected,outcomeId:replayed.outcomeId,outcomeLocked:replayed.outcomeLocked,graphState:{...selected.graphState!,
      nodeRunCounts:replayed.graphState?.nodeRunCounts??{},nodeLastFiredAt:replayed.graphState?.nodeLastFiredAt??{}}}
    return {kind:'ready',world:{...staged,teleportCue:undefined,cameraFocusRequest:undefined,structureCollapseCues:undefined,scenarios:staged.scenarios.map(s=>s.id===scenarioId?restored:s)},warnings:[...warn]}
  }catch(e){if(e instanceof PreparationStop)return e.result; throw e}
}
