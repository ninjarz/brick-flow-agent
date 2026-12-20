import { useState } from 'react'
import { useI18n } from '../lib/i18n'
import type { PersonalSceneEntry } from '../lib/personalSceneLibrary'
export type PersonalControls = {
  canOpen: boolean; canSave: boolean; busy: boolean; active?: PersonalSceneEntry; entries: PersonalSceneEntry[]
  status?: { error: boolean; text: string }; save: (name: string, update: boolean) => void; open: (entry: PersonalSceneEntry, revision?: number) => void
}
export function PersonalSave({ controls: c, title }: { controls: PersonalControls; title: string }) {
  const {t} = useI18n()
  const [name, setName] = useState(c.active?.name ?? title)
  const disabled = !c.canSave || c.busy || !name.trim()
  return <section className="asset-create"><h3>{t('asset.personalSceneHeading')}</h3>
    <p>{t(c.canSave ? 'asset.personalSceneHint' : 'asset.personalSceneSaveUnavailable')}</p>
    <label className="plan-title-field"><span>{t('asset.personalSceneName')}</span><input disabled={!c.canSave} maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></label>
    <div className="personal-scene-actions">{c.active && <button disabled={disabled} onClick={()=>c.save(name,true)}>{t('asset.personalSceneUpdate')}</button>}
      <button className="primary compact-primary" disabled={disabled} onClick={()=>c.save(name,false)}>{t(c.active?'asset.personalSceneDuplicate':'asset.personalSceneSave')}</button></div>
    {c.status && <p role={c.status.error?'alert':'status'}>{c.status.text}</p>}
  </section>
}
export function PersonalList({controls:c,query}:{controls:PersonalControls;query:string}) {
  const {t, locale} = useI18n()
  const items = c.entries.filter(e=>e.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  return <><p>{t('asset.personalSceneLocal')}</p>{!c.canOpen && <p>{t('asset.personalSceneOpenUnavailable')}</p>}
    {c.status?.error && <p role="alert">{c.status.text}</p>}
    <div className="asset-list scenario-list">{items.map(e=><article className="asset-card scenario-card" key={e.id}><div>
      <span className="asset-status scenario">{t('asset.sceneStoryBadge')}</span><h3>{e.name}</h3>
      <small>{t('common.parts',{count:e.partCount})} · {t('asset.scenarioEntities',{count:e.characterCount})} · {t('asset.personalSceneStorylines',{count:e.storylineCount})}</small></div>
      <button disabled={!c.canOpen || c.busy} onClick={()=>c.open(e)}>{t('asset.personalSceneOpen')}</button>
      {e.history?.length ? <details><summary>{locale === 'zh-CN' ? '历史版本' : 'Version history'}</summary>
        {e.history.map(r => <button key={r} disabled={!c.canOpen || c.busy} onClick={() => c.open(e, r)}>
          {locale === 'zh-CN' ? '打开为副本' : 'Open as copy'} · v{r}
        </button>)}</details> : null}</article>)}
      {!items.length && <p>{t(query.trim()?'asset.noScenarioMatches':'asset.personalSceneEmpty')}</p>}</div></>
}
