'use client'

import { useState } from 'react'
import { fmtPct } from '@/lib/utils'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import type { AppState, LadderSettings, LadderTier } from '@/lib/types'
import {
  ladderOf, exitPctOf, exitToOf, resolveExit, roundDrawdown, defensiveTargetPct, ladderDefenseTarget, tierBucketTargets, customTargetsIssue, tierEditTargets, editTierTarget, makePeakOverride, withPeakSettings, localDateStr, type DrawdownStatus,
} from '@/lib/ladder'
import { getCategories } from '@/lib/calc'

const fmtWan = (n: number) => `${new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 1 }).format(n / 10000)} 萬`

export default function LadderPanel({ state, dd, tier, reached, blurred, onChange }: {
  state: AppState
  dd: DrawdownStatus
  tier: number            // 實際採用第幾階
  reached: number         // 現在的跌幅碰到第幾階
  blurred: boolean
  onChange: (next: LadderSettings) => void
}) {
  const L = ladderOf(state)
  const [open, setOpen] = useState(false)
  const [peakStr, setPeakStr] = useState('')
  const [peakDate, setPeakDate] = useState('')
  const [peakErr, setPeakErr] = useState('')

  const B = ({ children }: { children: React.ReactNode }) =>
    blurred ? <span className="blur-sm select-none">{children}</span> : <>{children}</>

  const baseDef = defensiveTargetPct(state)
  const cats = getCategories(state)
  const defId = cats.find(c => c.is_cash)?.id ?? 'defensive'
  const ddPct = -dd.drawdown * 100                     // 正數：跌了幾 %
  const maxLine = Math.max(...L.tiers.map(t => t.drawdown_pct), 40)
  const barPct = Math.min(100, (ddPct / maxLine) * 100)
  const nextLine = L.tiers.find(t => ddPct < t.drawdown_pct)
  const manual = L.manual_tier !== undefined && L.manual_tier !== null
  const nowDef = tierBucketTargets(state, tier)[defId] ?? ladderDefenseTarget(baseDef, L.tiers, tier)
  const tierName = (t: number) => (t === 0 ? '平時' : `第 ${t} 階`)

  const patchTier = (i: number, patch: Partial<LadderTier>) =>
    onChange({ ...L, tiers: L.tiers.map((t, j) => (j === i ? { ...t, ...patch } : t)) })
  const numOk = (v: string, max = 100, min = 0) => { const n = parseFloat(v); return isFinite(n) && n >= min && n <= max ? n : null }

  const setBucket = (i: number, cat: string, v: string) => {
    const n = numOk(v)
    if (n === null) return
    const targets = editTierTarget(state, i + 1, cat, n)
    if (targets) patchTier(i, { targets }) // 沒改就不動（免得自動算的階被存成自訂）
  }
  const addTier = () => {
    const last = L.tiers[L.tiers.length - 1]
    onChange({
      ...L,
      tiers: [...L.tiers, {
        drawdown_pct: Math.min(90, (last?.drawdown_pct ?? 0) + 10),
        used_pct: Math.min(100, (last?.used_pct ?? 0) + 20),
        ...(last?.exit_pct !== undefined ? { exit_pct: last.exit_pct } : {}),
      }],
    })
  }
  const removeTier = (i: number) => {
    if (L.tiers.length <= 1) return
    const k = i + 1 // 被刪的是第 k 階：後面的階往前一格，指到它的「換成哪一階」改指前一階
    const shift = (n: number) => (n > k ? n - 1 : n === k ? k - 1 : n)
    const tiers = L.tiers
      .filter((_, j) => j !== i)
      .map(t => (t.exit_to === undefined ? t : { ...t, exit_to: shift(t.exit_to) }))
    onChange({
      ...L,
      tiers,
      round_tier: Math.min(shift(L.round_tier), tiers.length),
      manual_tier: manual ? Math.min(shift(L.manual_tier as number), tiers.length) : L.manual_tier,
    })
  }
  const pickMode = (t: number | null) =>
    onChange({ ...L, manual_tier: t, ...(t !== null ? { enabled: true } : {}) })

  const setPeak = (peak_override: LadderSettings['peak_override']) => onChange(withPeakSettings(state, { ...L, peak_override }))
  const savePeak = () => {
    const n = parseFloat(peakStr) * 10000
    if (!isFinite(n) || n <= 0) return setPeakErr('請填金額（單位是萬）')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(peakDate)) return setPeakErr('請選高點的日期')
    if (peakDate > localDateStr()) return setPeakErr('日期不能是未來')
    setPeakErr('')
    setPeak(makePeakOverride(state, n, peakDate))
    setPeakStr('')
    setPeakDate('')
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <CardTitle className="text-base">下跌加碼、漲回減碼（防禦桶階梯）</CardTitle>
          <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
            <input
              type="checkbox"
              checked={L.enabled}
              onChange={e => onChange({ ...L, enabled: e.target.checked })}
            />
            套用：下方再平衡改用這一階的目標比例（只算建議，不會自動下單）
          </label>
        </div>
        <p className="text-xs text-muted-foreground">
          你自己決定有幾階、跌到哪裡進入哪一階、各桶的目標比例是多少，以及漲回到哪裡退回上一階。
          可以讓程式依跌幅自動判斷，也可以自己指定現在要用哪一階。持倉表顯示的仍是你自己設的原本目標。
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {baseDef <= 0 && (
          <p className="text-sm text-amber-600">防禦桶目標比例是 0%，階梯沒有東西可以調，請先在持倉表設定防禦桶的目標。</p>
        )}

        {/* 用哪一階：自動或手動 */}
        <div className="space-y-1">
          <div className="text-xs text-muted-foreground">現在用哪一階</div>
          <div className="flex flex-wrap gap-1.5">
            {[null, ...Array.from({ length: L.tiers.length + 1 }, (_, t) => t)].map(t => {
              const on = t === null ? !manual : manual && L.manual_tier === t
              return (
                <Button
                  key={t === null ? 'auto' : t}
                  size="sm"
                  variant="outline"
                  className={`border ${on ? 'bg-primary text-primary-foreground border-primary hover:bg-primary hover:text-primary-foreground' : ''}`}
                  onClick={() => pickMode(t)}
                >
                  {t === null ? '自動（依跌幅）' : tierName(t)}
                </Button>
              )
            })}
          </div>
          <p className="text-xs min-h-[2.5rem]">
            {manual
              ? <>手動：固定用<b>{tierName(tier)}</b>，不管跌多少都不會自己換。想讓程式判斷就按「自動」。</>
              : <>自動：目前用<b>{tierName(tier)}</b>（碰過的最深階數會保留，漲回退出線以內才退一階）。</>}
          </p>
        </div>

        {/* 高點區間：看最近幾個月的最高點 */}
        <div className="flex items-center gap-2 text-xs flex-wrap">
          <span className="text-muted-foreground">高點只看最近</span>
          <select
            className="h-7 rounded border bg-background px-2"
            value={L.lookback_months ?? 12}
            onChange={e => onChange(withPeakSettings(state, { ...L, lookback_months: parseInt(e.target.value, 10) }))}
          >
            {[3, 6, 9, 12, 18, 24, 36].map(m => <option key={m} value={m}>{m} 個月</option>)}
            <option value={0}>不限（全部歷史）</option>
          </select>
          <span className="text-muted-foreground">的最高點（太久以前的高點不算；改區間可能會重新判斷階數）</span>
        </div>

        {dd.manual_ignored && <p className="text-xs text-red-500">{dd.manual_ignored}</p>}

        {!dd.ok ? (
          <p className="text-sm text-amber-600">{dd.reason}{!manual && '　（也可以直接按上面的階數手動指定）'}</p>
        ) : (
          <>
            <div className="flex items-end gap-4 flex-wrap">
              <div>
                <div className="text-xs text-muted-foreground">{L.basis === 'total' ? '可配置資產距高點' : '持股距高點'}</div>
                <div className={`text-4xl font-bold ${ddPct >= (L.tiers[0]?.drawdown_pct ?? 15) ? 'text-red-500' : ddPct >= 10 ? 'text-amber-500' : 'text-emerald-600'}`}>
                  {dd.drawdown === 0 ? '新高' : `−${ddPct.toFixed(1)}%`}
                </div>
              </div>
              <div className="text-xs text-muted-foreground pb-1 space-y-0.5">
                <div>{L.basis === 'total' ? '資產現值' : '持股現值'} <B>{fmtWan(dd.value)}</B>　高點（已含你之後的買賣） <B>{fmtWan(dd.high)}</B>{dd.manual && '（手動）'}</div>
                <div>
                  最近{L.lookback_months === 0 ? '（全部歷史）' : ` ${L.lookback_months ?? 12} 個月`}的高點約在 {dd.high_date}
                  {nextLine && `，離下一條線（−${nextLine.drawdown_pct}%）還差 ${(nextLine.drawdown_pct - ddPct).toFixed(1)} 個百分點`}
                </div>
              </div>
            </div>

            <div className="relative h-3 rounded bg-muted">
              <div className="absolute inset-y-0 left-0 rounded bg-red-400/70" style={{ width: `${barPct}%` }} />
              {L.tiers.map((t, i) => (
                <div key={i} className="absolute -top-1 bottom-[-4px] w-px bg-foreground/60"
                  style={{ left: `${Math.min(100, (t.drawdown_pct / maxLine) * 100)}%` }} title={`−${fmtPct(t.drawdown_pct)}%`} />
              ))}
            </div>
            <div className="relative h-4 text-[10px] text-muted-foreground">
              {L.tiers.map((t, i) => (
                <span key={i} className="absolute -translate-x-1/2" style={{ left: `${Math.min(100, (t.drawdown_pct / maxLine) * 100)}%` }}>
                  −{fmtPct(t.drawdown_pct)}%
                </span>
              ))}
            </div>
          </>
        )}

        {/* 階梯表：直接在表上改 */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-muted-foreground text-xs">
                <th className="text-left py-2">階</th>
                <th className="text-right">跌到 %<br />進入這階</th>
                <th className="text-right" title="填負數＝漲到比這輪起跌的高點還高多少 %，例如 −10 ＝ 高過高點 10%">漲回後<br />跌幅剩 % 以內<br /><span className="font-normal">（負數＝高過高點）</span></th>
                <th className="text-right">就換成</th>
                <th className="text-right">累計動用<br />防禦桶 %</th>
                {cats.map(c => <th key={c.id} className="text-right">{c.name.replace('資產', '')}<br />目標 %</th>)}
                <th className="text-center">狀態</th>
                <th />
              </tr>
            </thead>
            <tbody>
              <tr className="border-b">
                <td className="py-2">平時</td>
                <td className="text-right">—</td>
                <td className="text-right">—</td>
                <td className="text-right">—</td>
                <td className="text-right">0</td>
                {cats.map(c => <td key={c.id} className="text-right">{(tierBucketTargets(state, 0)[c.id] ?? 0).toFixed(1)}</td>)}
                <td className="text-center">{tier === 0 && <Badge className="text-xs">目前</Badge>}</td>
                <td />
              </tr>
              {L.tiers.map((t, i) => {
                const m = tierEditTargets(state, i + 1)
                const issue = customTargetsIssue(state, i + 1)
                const usedShown = t.targets ? Math.round((1 - (m[defId] ?? 0) / (baseDef || 1)) * 100) : t.used_pct
                return (
                  <tr key={i} className="border-b align-top">
                    <td className="py-2">第 {i + 1} 階</td>
                    <td className="text-right">
                      <Input key={`d${i}-${t.drawdown_pct}`} type="number" className="w-16 h-7 ml-auto" defaultValue={t.drawdown_pct}
                        onBlur={e => { const n = numOk(e.target.value, 95, 1)
                          const lo = L.tiers[i - 1]?.drawdown_pct ?? 0
                          const hi = L.tiers[i + 1]?.drawdown_pct ?? 100
                          // 每一階要比上一階深、比下一階淺，不能相同
                          if (n === null || n <= lo || n >= hi) { e.target.value = String(t.drawdown_pct); return }
                          if (n !== t.drawdown_pct) patchTier(i, { drawdown_pct: n }) }} />
                    </td>
                    <td className="text-right">
                      <Input key={`e${i}-${exitPctOf(L, i + 1)}`} type="number" className="w-16 h-7 ml-auto" defaultValue={exitPctOf(L, i + 1)}
                        onBlur={e => { const n = parseFloat(e.target.value); if (isFinite(n) && n >= -100 && n <= 90 && n !== exitPctOf(L, i + 1)) patchTier(i, { exit_pct: n }) }} />
                    </td>
                    <td className="text-right">
                      <select key={`t${i}-${exitToOf(L, i + 1)}`} className="h-7 rounded border bg-background px-1 text-xs" defaultValue={exitToOf(L, i + 1)}
                        onChange={e => patchTier(i, { exit_to: parseInt(e.target.value, 10) })}>
                        {Array.from({ length: i + 1 }, (_, k) => <option key={k} value={k}>{tierName(k)}</option>)}
                      </select>
                    </td>
                    <td className="text-right">
                      <Input key={`u${i}-${usedShown}-${!!t.targets}`} type="number" className="w-16 h-7 ml-auto" defaultValue={usedShown}
                        onBlur={e => {
                          const n = numOk(e.target.value)
                          if (n === null || n === usedShown) return
                          const { targets: _x, ...rest } = t
                          onChange({ ...L, tiers: L.tiers.map((x, j) => (j === i ? { ...rest, used_pct: n } : x)) })
                        }} />
                    </td>
                    {cats.map(c => (
                      <td key={c.id} className="text-right">
                        <Input key={`b${i}-${c.id}-${m[c.id] ?? ''}`} type="number" className="w-16 h-7 ml-auto" placeholder="未填" defaultValue={m[c.id] ?? ''}
                          onBlur={e => { if (numOk(e.target.value) === null) e.target.value = String(m[c.id] ?? ''); else setBucket(i, c.id, e.target.value) }} />
                      </td>
                    ))}
                    <td className="text-center py-2">
                      {tier === i + 1
                        ? <Badge className="text-xs">目前</Badge>
                        : reached > i && tier < i + 1
                          ? <Badge variant="outline" className="text-xs">曾跌到</Badge>
                          : null}
                      {t.targets && (
                        <div className={`text-[10px] mt-1 ${issue ? 'text-red-500' : 'text-muted-foreground'}`}>
                          {issue ? `自訂比例沒有採用，先用自動算：${issue}。` : `自訂 合計 ${Object.values(m).reduce<number>((a, b) => a + (b ?? 0), 0).toFixed(1)}%`}
                          <button className="underline ml-1" onClick={() => { const { targets: _x, ...rest } = t; onChange({ ...L, tiers: L.tiers.map((x, j) => (j === i ? rest : x)) }) }}>改回自動</button>
                        </div>
                      )}
                    </td>
                    <td>
                      <Button variant="ghost" size="sm" disabled={L.tiers.length <= 1} onClick={() => removeTier(i)} title="刪除這一階">✕</Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div className="mt-2 flex items-center gap-3 flex-wrap">
            <Button variant="outline" size="sm" disabled={(L.tiers[L.tiers.length - 1]?.drawdown_pct ?? 0) >= 90} onClick={addTier}>＋ 新增一階</Button>
            <span className="text-xs text-muted-foreground">
              改「累計動用」，各桶比例會自動算（防禦桶縮小，省下的照其他桶原本比例分）；直接改各桶比例＝自訂，合計要 100。
            </span>
          </div>
        </div>

        <div className="rounded-md bg-muted/50 px-3 py-2 text-xs space-y-1">
          {tier === 0 ? (
            <p>現在是平時，防禦桶目標維持 {baseDef.toFixed(1)}%，照一般再平衡就好。</p>
          ) : (
            <p>
              現在用{tierName(tier)}：防禦桶目標比例 {baseDef.toFixed(1)}% → <b>{nowDef.toFixed(1)}%</b>。
              {L.enabled
                ? '已套用到再平衡與缺口分析，去看下面的建議買進就好。'
                : '還沒套用——勾選右上角的選項，再平衡與缺口分析才會用這組目標。'}
            </p>
          )}
          <div className="text-muted-foreground space-y-0.5">
            <p className="text-foreground font-medium">漲回來時會發生什麼、你要做什麼：</p>
            {L.round_peak && dd.ok && (
              <p>
                這一輪起跌時的高點約 <B>{fmtWan(L.round_peak.value_twd)}</B>（{L.round_peak.date} 固定，之後的買賣會自動加減），
                現在相對它 {(() => { const r = roundDrawdown(state, dd.value, dd.drawdown) * 100; return `${r >= 0 ? '+' : '−'}${Math.abs(r).toFixed(1)}%` })()}。
                退出線都是對這個高點算。
              </p>
            )}
            {L.tiers.map((t, i) => {
              const to = exitToOf(L, i + 1)
              const end = resolveExit(L, i + 1)
              return (
                <p key={i}>
                  ・在第 {i + 1} 階時，{exitPctOf(L, i + 1) < 0 ? `漲到比這輪起跌的高點還高 ${fmtPct(-exitPctOf(L, i + 1))}%` : `跌幅回到 ${fmtPct(exitPctOf(L, i + 1))}% 以內`} → 換成{tierName(end)}
                  （防禦桶目標 {(tierBucketTargets(state, end)[defId] ?? 0).toFixed(1)}%）
                  {end !== to && `。原本設定是先退到${tierName(to)}，但${tierName(to)}的退出線也已經到了，所以連續退到${tierName(end)}`}。
                </p>
              )
            })}
            <p>
              「換階」只改目標比例，不會動你的錢。換到防禦桶目標比較高的階之後，到「再平衡」看建議：
              它會列出該賣哪些持股、補多少進防禦桶，你覺得可以就自己去下單。
              選「手動」的時候不會自動換階。
            </p>
          </div>
        </div>

        {/* 進階設定 */}
        <div>
          <Button variant="ghost" size="sm" onClick={() => setOpen(o => !o)}>{open ? '收起進階設定' : '進階設定（高點怎麼算）'}</Button>
          {open && (
            <div className="mt-2 space-y-3 text-sm">
              <div className="flex items-center gap-2 text-xs">
                <span>從哪個高點回落算起</span>
                <select
                  className="h-7 rounded border bg-background px-2"
                  value={L.basis ?? 'stock'}
                  onChange={e => onChange({ ...L, basis: e.target.value as 'stock' | 'total', peak_override: undefined, round_tier: 0, round_peak: undefined })}
                >
                  <option value="stock">持股（不含防禦桶）</option>
                  <option value="total">可配置總資產（含防禦桶，扣緊急備用金）</option>
                </select>
              </div>
              <div className="flex items-center gap-2 text-xs flex-wrap">
                <span>表上「漲回到」沒另外設時，預設回到離高點</span>
                <Input key={`r${L.restore_pct}`} type="number" className="w-20 h-7" defaultValue={L.restore_pct}
                  onBlur={e => { const n = parseFloat(e.target.value); if (isFinite(n) && n >= 0 && n < 50) onChange({ ...L, restore_pct: n }) }} />
                <span>% 以內退回</span>
                <Button variant="outline" size="sm" onClick={() => onChange({ ...L, round_tier: 0, round_peak: undefined })}>重設（這次下跌重新算）</Button>
              </div>
              <div className="flex items-center gap-2 text-xs flex-wrap">
                <span>手動歷史高點（{L.basis === 'total' ? '總資產，扣掉緊急備用金' : '持股市值'}）</span>
                <Input type="number" className="w-24 h-7" placeholder="萬" value={peakStr} onChange={e => setPeakStr(e.target.value)} />
                <span>萬，日期</span>
                <Input type="date" className="w-36 h-7" max={localDateStr()} value={peakDate} onChange={e => setPeakDate(e.target.value)} />
                <Button variant="outline" size="sm" onClick={savePeak}>採用</Button>
                {L.peak_override && (
                  <Button variant="ghost" size="sm" onClick={() => setPeak(undefined)}>改回自動</Button>
                )}
              </div>
              {peakErr && <p className="text-xs text-red-500">{peakErr}</p>}
              <p className="text-xs text-muted-foreground">
                {L.basis === 'total'
                  ? '剛開始用的人請填一次：最高那時的總資產（股票、債券、現金都算，扣掉緊急備用金），日期填最高的那一天。'
                  : '剛開始用的人請填一次：把每一檔「現在的股數 × 最高那時的價格」加起來，日期填最高的那一天。'}
                高點預設從快照自動算（每週最後一天的持股市值，加上高點之後買賣持股的淨額）。快照不夠長，或你知道真正的高點，就手動輸入。
              </p>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
