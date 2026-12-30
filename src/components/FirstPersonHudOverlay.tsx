import { icons, type Effect } from '../lib/battleEffects'
import { SkillWheel } from './SkillWheel'
import { getFactionRelation } from '../lib/worldFactions'
import type { Diplomacy } from '../lib/worldCombatDiplomacy'
import { Eye, Gamepad2, Volume2, VolumeX } from 'lucide-react'
import { memo, useEffect, useState } from 'react'
import { localizeWorldEntityDefinition, worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { skillKey, skillLoadout } from '../lib/firstPersonSkills'
import { getBuffMeta, getSkillMeta, getSkillTooltipLines } from '../lib/skillPresentation'
import { getVisibleWorldCombatNumbers } from '../lib/worldCombatPresentation'
import { useI18n } from '../lib/i18n'
import { useFirstPersonHudSelector } from '../stores/firstPersonHudStore'
import type { BrickColor, BrickDefinition } from '../types/bricks'
import type { WorldEntity } from '../types/world'
import { CombatNumbers } from './CombatNumbers'
import { HoverTip } from './HoverTip'
import { LazyBrickGlyph } from './LazyBrickGlyph'

export type FirstPersonHotbarSlot = {
  brickId: string
  name: string
  kind: BrickDefinition['kind']
  footprint: BrickDefinition['footprint']
  color: BrickColor
}

type FirstPersonHudOverlayProps = Diplomacy & {
  controlledEntity: WorldEntity
  entities: WorldEntity[]
  elapsedSeconds: number
  paused: boolean
  watching: boolean
  canControl: boolean
  onWatch: () => void
  onControl: () => void
  isPointerLocked: boolean
  sfxMuted: boolean
  mode?: 'combat' | 'build'
  onSetMode?: (mode: 'combat' | 'build') => void
  brickRotationDegrees?: number
  hotbarIndex: number
  hotbar: FirstPersonHotbarSlot[]
  onToggleSfxMute: () => void
  onSelectHotbarIndex: (index: number) => void
  onExit: () => void
}

const COMPASS_CARDINALS: ReadonlyArray<{ label: string; angle: number }> = [
  { label: 'N', angle: Math.PI },
  { label: 'NE', angle: Math.PI * 0.75 },
  { label: 'E', angle: Math.PI * 0.5 },
  { label: 'SE', angle: Math.PI * 0.25 },
  { label: 'S', angle: 0 },
  { label: 'SW', angle: -Math.PI * 0.25 },
  { label: 'W', angle: -Math.PI * 0.5 },
  { label: 'NW', angle: -Math.PI * 0.75 },
]

export const FirstPersonHudOverlay = memo(({
  controlledEntity, factions, factionRelations,
  entities,
  elapsedSeconds,
  paused,
  watching,
  canControl,
  onWatch,
  onControl,
  isPointerLocked,
  sfxMuted,
  mode = 'combat',
  onSetMode,
  brickRotationDegrees = 0,
  hotbarIndex,
  hotbar,
  onToggleSfxMute,
  onSelectHotbarIndex,
  onExit,
}: FirstPersonHudOverlayProps) => {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const compassPose = useFirstPersonHudSelector((hud) => hud.compassPose)
  const energy = useFirstPersonHudSelector(hud => Math.ceil(hud.stamina?.value ?? 100))
  const exhausted = useFirstPersonHudSelector(hud => hud.stamina?.exhausted)
  const running = useFirstPersonHudSelector(hud => hud.stamina?.running)
  const damage = useFirstPersonHudSelector(hud => hud.hitDamage)
  const defeats = useFirstPersonHudSelector(hud => hud.hitDefeats)
  const hitmarkerTone = useFirstPersonHudSelector((hud) => hud.hitmarkerTone)
  const weaponCooldown = useFirstPersonHudSelector((hud) => hud.weaponCooldown)
  const skillReadyAt = useFirstPersonHudSelector((hud) => hud.skillReadyAt)
  const equippedSkill = useFirstPersonHudSelector((hud) => hud.equippedSkill)
  const brickBreakProgress = useFirstPersonHudSelector((hud) => hud.brickBreakProgress)
  const isShieldBlocking = useFirstPersonHudSelector((hud) => hud.isShieldBlocking)
  const squadCommandToast = useFirstPersonHudSelector((hud) => hud.squadCommandToast)
  const loadout = skillLoadout(controlledEntity.definitionId, controlledEntity.autonomy.decisionKey ?? controlledEntity.id)
  const weaponLabel = t(`worldEntity.skill.${controlledEntity.definitionId}`)
  const hasActiveCooldown = mode === 'combat' && loadout.skills.some((id) => (skillReadyAt[skillKey(controlledEntity.id, id)] ?? 0) > performance.now() / 1000)
  const [cdNow, setCdNow] = useState(() => performance.now() / 1000)
  useEffect(() => {
    if (!hasActiveCooldown) return
    setCdNow(performance.now() / 1000)
    const timer = window.setInterval(() => setCdNow(performance.now() / 1000), 100)
    return () => window.clearInterval(timer)
  }, [hasActiveCooldown, skillReadyAt])

  const relPercent = (angle: number) => {
    const delta = Math.atan2(Math.sin(angle - compassPose.yaw), Math.cos(angle - compassPose.yaw))
    return 50 - (delta / (Math.PI * 0.65)) * 50
  }

  const controlledDef = worldEntityDefinitionById.get(controlledEntity.definitionId)
  const hpRatio = Math.max(0, Math.min(1, controlledEntity.health / Math.max(1, controlledEntity.maxHealth)))
  const hpTone = hpRatio > 0.6 ? 'healthy' : hpRatio > 0.3 ? 'warning' : 'critical'
  const isRecentlyHit = controlledEntity.combat.lastDamagedAtSeconds !== undefined
    && elapsedSeconds >= controlledEntity.combat.lastDamagedAtSeconds
    && elapsedSeconds - controlledEntity.combat.lastDamagedAtSeconds < 0.45
  const combatNumbers = getVisibleWorldCombatNumbers(controlledEntity.combat, elapsedSeconds)

  return (
    <>
      {!watching && <SkillWheel key={controlledEntity.id + ':' + controlledEntity.definitionId} actorId={controlledEntity.id} decisionKey={controlledEntity.autonomy.decisionKey} role={controlledEntity.definitionId}
        zh={zh} weapon={weaponLabel}
        equipped={mode === 'combat'} mode={mode} onSetMode={onSetMode} />}
      {!watching && mode === 'build' && hotbar[hotbarIndex] && (
        <span className="fp-equipped" data-build-hud="true">
          {hotbar[hotbarIndex].name} · {hotbar[hotbarIndex].footprint.widthStuds}×{hotbar[hotbarIndex].footprint.depthStuds} · {brickRotationDegrees}°
        </span>
      )}
      {!watching && <div className="fp-compass-bar" aria-hidden="true">
        {COMPASS_CARDINALS.map((c) => {
          const left = relPercent(c.angle)
          if (left < 4 || left > 96) return null
          return (
            <span key={c.label} className="fp-compass-tick" style={{ left: `${left.toFixed(1)}%` }}>
              {c.label}
            </span>
          )
        })}
        {entities.map((other) => {
          if (other.id === controlledEntity.id || other.health <= 0) return null
          const dx = other.transform.x - compassPose.x
          const dz = other.transform.z - compassPose.z
          if (dx * dx + dz * dz > 36 * 36) return null
          const bearing = Math.atan2(dx, dz)
          const left = relPercent(bearing)
          if (left < 3 || left > 97) return null
          const relation = getFactionRelation({factions, factionRelations}, controlledEntity.factionId, other.factionId)
          const tone = relation === 'allied' ? 'ally' : relation === 'hostile' || !(factions?.length || factionRelations?.length) ? 'enemy' : 'neutral'
          return (
            <span
              key={other.id}
              className={`fp-compass-blip ${tone}`}
              style={{ left: `${left.toFixed(1)}%` }}
            />
          )
        })}
      </div>}

      {!watching && squadCommandToast && (
        <div className="fp-squad-toast" role="status">{squadCommandToast}</div>
      )}

      {isRecentlyHit && (
        <div className="first-person-damage-vignette" aria-hidden="true" />
      )}

      {!watching && isPointerLocked && (
        <div className="third-person-crosshair" aria-hidden="true">
          {hitmarkerTone === 'enemy' && !!damage && <span className="fp-damage">
            {Math.round(damage)}{!!defeats && (locale === 'zh-CN' ? ' 击败 ×' : ' KO ×') + defeats}
          </span>}
          {hitmarkerTone !== 'none' && (
            <span className={`third-person-hitmarker tone-${hitmarkerTone}`} />
          )}
          {mode === 'build' && brickBreakProgress > 0 && (
            <svg className="fp-break-ring" viewBox="0 0 36 36" aria-hidden="true">
              <circle className="fp-break-track" cx="18" cy="18" r="14" />
              <circle
                className="fp-break-fill"
                cx="18"
                cy="18"
                r="14"
                strokeDasharray={87.96}
                strokeDashoffset={87.96 * (1 - brickBreakProgress)}
              />
            </svg>
          )}
        </div>
      )}

      {!watching && !isPointerLocked && (
        <button
          type="button"
          className="third-person-relock-banner"
          onClick={() => window.dispatchEvent(new Event('brick-flow-third-person-relock'))}
        >
          {t('worldEntity.clickToLockMouse')}
        </button>
      )}

      <div className="third-person-hud-stack">
        <div className="third-person-hud" data-mode={watching ? 'watch' : 'control'} data-actor-id={controlledEntity.id}>
          <strong title={controlledEntity.name}>{controlledEntity.name}</strong>
          <div className="first-person-mode-switch" role="group" aria-label={locale === 'zh-CN' ? '第一人称' : 'First person'}>
            <button type="button" data-mode="control" aria-pressed={!watching} disabled={!canControl}
              title={!canControl ? (locale === 'zh-CN' ? '当前场景不允许操控此角色' : 'Control restricted by scene settings') : t('worldEntity.enterThirdPerson')}
              onClick={onControl}>
              <Gamepad2 size={15} />{locale === 'zh-CN' ? '操控' : 'Control'}
            </button>
            <button type="button" data-mode="watch" aria-pressed={watching} onClick={onWatch}>
              <Eye size={15} />{locale === 'zh-CN' ? '观看' : 'Watch'}
            </button>
          </div>
          <span className="first-person-hint">
            {watching
              ? (zh ? '拖动环顾 · 可点剧情选项' : 'Drag to look · Click story choices')
              : mode === 'build'
                ? (zh ? '1-9 积木 · 左键放砖 / 长按拆砖 · 右键/R 旋转 · 按住 Tab 轮盘' : '1-9 Build · Click place / Hold break · RMB/R rotate · Hold Tab: Wheel')
                : zh
                  ? `${loadout.skills.length > 1 ? `1 普攻 · 2-${loadout.skills.length} 技能` : '1 普攻'} · 按住 Tab 轮盘 · Q 集结 · G 标记 · E 互动${controlledEntity.definitionId === 'knight' ? ' · 右键举盾' : ''}`
                  : `${loadout.skills.length > 1 ? `1 Attack · 2-${loadout.skills.length} Skills` : '1 Attack'} · Hold Tab: Wheel · Q Rally · G Ping · E Interact${controlledEntity.definitionId === 'knight' ? ' · RMB Block' : ''}`}
          </span>
          <button
            type="button"
            className="third-person-mute-button"
            aria-label={sfxMuted ? t('worldEntity.unmuteSfx') : t('worldEntity.muteSfx')}
            title={sfxMuted ? t('worldEntity.unmuteSfx') : t('worldEntity.muteSfx')}
            onClick={onToggleSfxMute}
          >
            {sfxMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
          <button
            type="button"
            className="third-person-exit-button"
            onClick={onExit}
          >
            {watching ? (locale === 'zh-CN' ? '退出观看 (Esc)' : 'Exit (Esc)') : t('worldEntity.exitThirdPerson')}
          </button>
        </div>

        {!watching && <div className={`first-person-status-bar${isRecentlyHit ? ' damaged' : ''}`} aria-label={locale === 'zh-CN' ? '角色状态与数值' : 'Character health and stats'}>
          <div className="fp-vitals">
            <div className="fp-health-group">
              <span className="fp-health-label">HP</span>
              <div className="fp-health-track">
                <div className={`fp-health-fill ${hpTone}`} style={{ width: `${(hpRatio * 100).toFixed(1)}%` }} />
                {controlledEntity.combat.buffs?.ward && controlledEntity.combat.buffs.ward.power > 0 && (
                  <div
                    className="fp-shield-fill"
                    style={{ width: `${Math.min(100, (controlledEntity.combat.buffs.ward.power / Math.max(24, controlledEntity.maxHealth * 0.4)) * 100).toFixed(1)}%` }}
                  />
                )}
              </div>
              <strong className="fp-health-value">{Math.ceil(controlledEntity.health)} / {controlledEntity.maxHealth}</strong>
              {controlledEntity.combat.buffs?.ward && controlledEntity.combat.buffs.ward.power > 0 && (
                <span className="fp-shield-badge">⬡ {Math.ceil(controlledEntity.combat.buffs.ward.power)}</span>
              )}
              <div className="fp-combat-number-anchor" key={controlledEntity.id}>
                <CombatNumbers entries={combatNumbers} elapsedSeconds={elapsedSeconds} paused={paused} />
              </div>
              {isShieldBlocking && (
                <span className="fp-block-badge">{locale === 'zh-CN' ? '举盾 -50%' : 'BLOCK -50%'}</span>
              )}
            </div>
            {controlledEntity.kind === 'actor' && (
              <div className={`fp-stamina${exhausted ? ' exhausted' : running ? ' running' : ''}`}>
                <span>{zh ? '体力' : 'STA'}</span>
                <div className="fp-health-track" role="meter" aria-label={zh ? '体力' : 'Stamina'}
                  aria-valuemin={0} aria-valuemax={100} aria-valuenow={energy}>
                  <div className="fp-stamina-fill" style={{ transform: `scaleX(${energy / 100})` }} />
                </div>
                <span>{exhausted ? (zh ? '恢复中' : 'Resting') : running ? (zh ? '奔跑中' : 'Running') : (zh ? 'Shift 跑步' : 'Shift Run')}</span>
              </div>
            )}
          </div>
          {controlledDef && (
            <div className="fp-stats-group">
              <span className="fp-stat-chip role-chip">
                <i className={`faction-${controlledEntity.factionId}`} style={{backgroundColor:factions?.find(f=>f.id===controlledEntity.factionId)?.color}} />
                {localizeWorldEntityDefinition(controlledDef, locale).displayName}
              </span>
              {controlledEntity.combat.buffs && Object.entries(controlledEntity.combat.buffs).map(([id, buff]) => {
                const bMeta = getBuffMeta(id as Effect, zh)
                const remain = Math.max(0, Math.ceil(buff.until - elapsedSeconds))
                const detail = id === 'ward'
                  ? (zh ? `剩余护盾 ${Math.ceil(buff.power)} · ${remain}s` : `Shield ${Math.ceil(buff.power)} · ${remain}s`)
                  : (zh ? `剩余 ${remain}s` : `${remain}s left`)
                return (
                  <HoverTip key={id} title={`${bMeta.icon} ${bMeta.label}`} description={bMeta.description} meta={detail}>
                    <span className="fp-stat-chip">
                      {icons[id as Effect]} {remain}s
                    </span>
                  </HoverTip>
                )
              })}
              <span className="fp-stat-chip">{locale === 'zh-CN' ? '攻击' : 'ATK'} <strong>{controlledDef.combat.damage}</strong></span>
              {controlledDef.support?.heal && (
                <span className="fp-stat-chip heal-chip">{locale === 'zh-CN' ? '治疗' : 'HEAL'} <strong>+{controlledDef.support.heal.amount}</strong></span>
              )}
              <span className="fp-stat-chip">{locale === 'zh-CN' ? '射程' : 'RNG'} <strong>{controlledEntity.definitionId === 'priest' ? 11 : controlledDef.combat.attackRangeStuds}</strong></span>
              <span className="fp-stat-chip">{locale === 'zh-CN' ? '冷却' : 'CD'} <strong>{controlledDef.combat.cooldownSeconds}s</strong></span>
              <span className="fp-stat-chip">{locale === 'zh-CN' ? '移速' : 'SPD'} <strong>{controlledDef.movement.speedStudsPerSecond}</strong></span>
            </div>
          )}
        </div>}

        {!watching && <div className="third-person-hotbar" data-mode={mode} aria-label={t('worldEntity.hotbarAria')}>
          {mode === 'combat' ? (
            loadout.skills.map((skillId, index) => {
              const meta = getSkillMeta(skillId, weaponLabel, zh)
              const tip = getSkillTooltipLines(skillId, controlledDef, weaponLabel, zh)
              const Icon = meta.Icon
              const active = equippedSkill === skillId
              const remaining = (skillReadyAt[skillKey(controlledEntity.id, skillId)] ?? 0) - cdNow
              return (
                <HoverTip key={skillId} title={`${index + 1}. ${tip.title}`} description={tip.description} meta={tip.stats || undefined}>
                  <button
                    type="button"
                    data-hotbar-skill={skillId}
                    className={`third-person-hotbar-slot weapon-slot${active ? ' active' : ''}`}
                    onClick={() => window.dispatchEvent(new CustomEvent('brick-flow-equip', { detail: skillId }))}
                  >
                    <span className="hotbar-index">{index + 1}</span>
                    <Icon size={18} style={{ color: active ? undefined : meta.accent }} />
                    {active && weaponCooldown.durationSeconds > 0 && (
                      <span
                        key={weaponCooldown.key}
                        className="hotbar-cooldown-sweep"
                        style={{ animationDuration: `${weaponCooldown.durationSeconds}s` }}
                        aria-hidden="true"
                      />
                    )}
                    {remaining > 0 && (
                      <span className="hotbar-skill-cd">{remaining >= 1 ? Math.ceil(remaining) : remaining.toFixed(1)}</span>
                    )}
                  </button>
                </HoverTip>
              )
            })
          ) : (
            hotbar.map((slot, index) => (
              <button
                key={`${index}:${slot.brickId}`}
                type="button"
                data-hotbar-brick-slot={index}
                className={`third-person-hotbar-slot${hotbarIndex === index ? ' active' : ''}`}
                title={`${index + 1}: ${slot.name}`}
                onClick={() => onSelectHotbarIndex(index)}
              >
                <span className="hotbar-index">{index + 1}</span>
                <LazyBrickGlyph
                  brickId={slot.brickId}
                  kind={slot.kind}
                  footprint={slot.footprint}
                  color={slot.color}
                  className="hotbar-glyph"
                />
              </button>
            ))
          )}
        </div>}
      </div>
    </>
  )
})

FirstPersonHudOverlay.displayName = 'FirstPersonHudOverlay'
