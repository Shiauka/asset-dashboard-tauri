'use client'

import { useState, useMemo, useEffect } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { fmtPct } from '@/lib/utils'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { AppState } from '@/lib/types'
import { computeNewMoneyAllocation, totalAssetsTwd, defensiveBucketValueTwd, investableTotalTwd, emergencyFundTwd } from '@/lib/calc'

const fmt = (n: number, d = 0) =>
  new Intl.NumberFormat('zh-TW', { minimumFractionDigits: d, maximumFractionDigits: d }).format(n)

export default function RebalanceAssistant({ state, blurred, onThresholdChange }: {
  state: AppState
  blurred: boolean
  onThresholdChange: (pct: number) => void
}) {
  const [amount, setAmount]     = useState('')
  const [currency, setCurrency] = useState<'TWD' | 'USD'>('TWD')
  const [drawStr, setDrawStr]   = useState('')
  const [submitted, setSubmitted] = useState(false)

  // 偏離警示門檻：本地字串狀態讓輸入流暢，輸入合法時才寫回 state。
  const committedThreshold = state.retirement.rebalance_threshold_pct ?? 5
  const [thresholdStr, setThresholdStr] = useState(String(committedThreshold))
  useEffect(() => { setThresholdStr(String(committedThreshold)) }, [committedThreshold])
  const handleThreshold = (v: string) => {
    setThresholdStr(v)
    const n = parseFloat(v)
    if (isFinite(n) && n > 0 && n <= 50) onThresholdChange(n)
  }

  const B = ({ children }: { children: React.ReactNode }) =>
    blurred ? <span className="blur-sm select-none">{children}</span> : <>{children}</>

  const newMoneyTwd = useMemo(() => {
    const n = parseFloat(amount)
    if (!isFinite(n) || n <= 0) return 0
    return currency === 'USD' ? n * state.exchange_rate : n
  }, [amount, currency, state.exchange_rate])

  // 防禦桶（現金/SGOV）目前合計——本身就是流動資產，超出目標甚至目標內的一筆錢，
  // 使用者可能想主動提領出來當新資金分配，不必真的賣出任何東西。
  const defensiveAvailableTwd = useMemo(() => defensiveBucketValueTwd(state), [state])
  const drawTwdRaw = useMemo(() => {
    const n = parseFloat(drawStr)
    return isFinite(n) && n > 0 ? n : 0
  }, [drawStr])
  const drawTwd = Math.min(drawTwdRaw, defensiveAvailableTwd)
  const drawCapped = drawTwdRaw > defensiveAvailableTwd

  const poolTwd = newMoneyTwd + drawTwd

  const result = useMemo(() => {
    if (!submitted || poolTwd <= 0) return null
    return computeNewMoneyAllocation(state, newMoneyTwd, drawTwd)
  }, [submitted, newMoneyTwd, drawTwd, poolTwd, state])

  const handleCalculate = () => {
    if (poolTwd > 0) setSubmitted(true)
  }

  const handleReset = () => {
    setSubmitted(false)
    setAmount('')
    setDrawStr('')
  }

  // 這個助手的所有數字（new_total_twd、投入後比例）都以「可配置資產」為基準，
  // 提示行也要用同一把尺，不然使用者會拿它去對不上下面的表。
  const total = totalAssetsTwd(state)
  const investable = investableTotalTwd(state)
  const reserve = emergencyFundTwd(state)

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">新資金分配助手</CardTitle>
        <p className="text-xs text-muted-foreground">
          輸入本次要投入的金額，自動計算補足各桶缺口的最佳分配——只買不賣，以大桶偏離為優先：整體桶位已達標則跳過桶內個股，優先補足偏離最大的欠配桶。
        </p>
        <div className="flex items-center gap-2 mt-3">
          <span className="text-xs text-muted-foreground whitespace-nowrap">偏離警示門檻</span>
          <Input
            type="number"
            min={0.5}
            max={50}
            step={0.5}
            value={thresholdStr}
            onChange={e => handleThreshold(e.target.value)}
            className="w-20 h-7"
          />
          <span className="text-xs text-muted-foreground">% — 任一桶偏離目標超過此幅度，首頁就跳再平衡提醒</span>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">

        {/* ── Input row ── */}
        <div className="flex items-center gap-2 flex-wrap">
          <Select value={currency} onValueChange={v => { setCurrency(v as 'TWD' | 'USD'); setSubmitted(false) }}>
            <SelectTrigger className="w-24">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="TWD">TWD</SelectItem>
              <SelectItem value="USD">USD</SelectItem>
            </SelectContent>
          </Select>

          <Input
            type="number"
            min={0}
            placeholder={currency === 'TWD' ? '例：500000' : '例：10000'}
            value={amount}
            onChange={e => { setAmount(e.target.value); setSubmitted(false) }}
            onKeyDown={e => e.key === 'Enter' && handleCalculate()}
            className="w-48"
          />

          {currency === 'USD' && amount && parseFloat(amount) > 0 && (
            <span className="text-xs text-muted-foreground">
              ≈ {fmt(parseFloat(amount) * state.exchange_rate)} TWD
            </span>
          )}

          <Button onClick={handleCalculate} disabled={poolTwd <= 0}>計算分配</Button>
          {submitted && <Button variant="ghost" size="sm" onClick={handleReset}>重設</Button>}
        </div>

        {/* ── 從防禦桶提領（現金/SGOV 本身是流動資產，不算賣出）── */}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-muted-foreground whitespace-nowrap">另外從防禦桶提領</span>
          <Input
            type="number"
            min={0}
            placeholder="0"
            value={drawStr}
            onChange={e => { setDrawStr(e.target.value); setSubmitted(false) }}
            onKeyDown={e => e.key === 'Enter' && handleCalculate()}
            className="w-36"
          />
          <span className="text-xs text-muted-foreground">TWD 一起分配</span>
          <span className="text-xs text-muted-foreground">
            （防禦桶目前合計 <B>{fmt(defensiveAvailableTwd / 10000, 1)} 萬</B>
            {drawCapped && <span className="text-amber-600">，已超過上限，自動取上限值</span>}）
          </span>
        </div>

        {/* ── Result ── */}
        {result && (
          <div className="space-y-3">
            {/* Summary */}
            <div className="flex items-center gap-3 flex-wrap text-sm">
              <span className="text-muted-foreground">投入</span>
              <span className="font-semibold text-emerald-600">
                <B>
                  {currency === 'USD' && newMoneyTwd > 0
                    ? `$${fmt(parseFloat(amount), 0)} USD`
                    : `${fmt(newMoneyTwd)} TWD`}
                </B>
              </span>
              {drawTwd > 0 && (
                <>
                  <span className="text-muted-foreground">+ 防禦桶提領</span>
                  <span className="font-semibold text-sky-600"><B>{fmt(drawTwd)} TWD</B></span>
                  <span className="text-muted-foreground">= 資金池</span>
                  <span className="font-semibold"><B>{fmt(poolTwd)} TWD</B></span>
                </>
              )}
              <span className="text-muted-foreground">→ 投入後總資產</span>
              <span className="font-semibold"><B>{fmt(result.new_total_twd / 10000, 1)} 萬 TWD</B></span>
              {result.unallocated_twd > 0 && (
                <Badge variant="outline" className="text-amber-600 border-amber-400">
                  餘 {fmt(result.unallocated_twd / 10000, 1)} 萬 → 建議放防禦桶
                </Badge>
              )}
            </div>
            {drawTwd > 0 && (
              <p className="text-xs text-muted-foreground">
                提醒：防禦桶提領是帳戶內部重新分配，不是真的匯入新錢——實際執行時記得把這筆現金從防禦桶（銀行活存/SGOV）轉出去買下面列出的標的。
              </p>
            )}

            {/* Allocation table */}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-muted-foreground text-xs">
                    <th className="text-left py-2 pr-4">標的</th>
                    <th className="text-right pr-4">目前持倉</th>
                    <th className="text-right pr-4">目標%</th>
                    <th className="text-right pr-4">建議投入 (TWD)</th>
                    <th className="text-right pr-4">建議股數</th>
                    <th className="text-right pr-4">投入後比例</th>
                    <th className="text-center pl-2">狀態</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map(r => {
                    const newValue    = r.current_value_twd + r.buy_amount_twd
                    const newPct      = result.new_total_twd > 0 ? (newValue / result.new_total_twd) * 100 : 0
                    const pctDelta    = newPct - r.target_pct
                    const pctColor    = Math.abs(pctDelta) < 0.5
                      ? 'text-emerald-600'
                      : Math.abs(pctDelta) < 2 ? 'text-amber-500' : 'text-red-500'

                    return (
                      <tr key={r.symbol} className={`border-b hover:bg-muted/30 ${r.is_overweight ? 'opacity-40' : ''}`}>
                        <td className="py-2 pr-4 font-medium">
                          {r.symbol}
                          <span className="text-xs text-muted-foreground ml-1">{r.name}</span>
                        </td>
                        <td className="text-right pr-4 text-muted-foreground text-xs">
                          <B>{fmt(r.current_value_twd / 10000, 1)} 萬</B>
                        </td>
                        <td className="text-right pr-4 text-muted-foreground">
                          {r.target_pct > 0 ? `${fmtPct(r.target_pct)}%` : '—'}
                        </td>
                        <td className="text-right pr-4 font-semibold text-emerald-600">
                          {r.buy_amount_twd > 0
                            ? <B>+{fmt(r.buy_amount_twd / 10000, 2)} 萬</B>
                            : <span className="text-muted-foreground font-normal">—</span>}
                        </td>
                        <td className="text-right pr-4 font-mono text-sm">
                          {r.buy_shares != null && r.buy_amount_twd > 0 ? (
                            <B>
                              {r.currency === 'TWD'
                                ? `${fmt(r.buy_shares)} 股`
                                : `${r.buy_shares >= 1
                                    ? fmt(r.buy_shares)
                                    : r.buy_shares.toFixed(4)} 股`}
                            </B>
                          ) : r.is_defensive && r.buy_amount_twd > 0 ? (
                            <span className="text-xs text-muted-foreground">存入現金/SGOV</span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className={`text-right pr-4 text-xs font-medium ${pctColor}`}>
                          {newPct.toFixed(1)}%
                          <span className="text-muted-foreground font-normal ml-1">
                            ({pctDelta >= 0 ? '+' : ''}{pctDelta.toFixed(1)}%)
                          </span>
                        </td>
                        <td className="text-center pl-2">
                          {r.is_overweight ? (
                            <Badge variant="secondary" className="text-xs">超配跳過</Badge>
                          ) : r.buy_amount_twd > 0 ? (
                            <Badge className="text-xs bg-emerald-600">買入</Badge>
                          ) : (
                            <Badge variant="outline" className="text-xs">平衡</Badge>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>

                {/* Total row */}
                <tfoot>
                  <tr className="border-t-2 font-semibold text-sm">
                    <td className="py-2 pr-4" colSpan={3}>合計投入</td>
                    <td className="text-right pr-4 text-emerald-600">
                      <B>+{fmt((poolTwd - result.unallocated_twd) / 10000, 2)} 萬</B>
                    </td>
                    <td colSpan={3} />
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Note */}
            <div className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground space-y-1">
              <p>· 台股與美股皆以整股為單位計算。</p>
              <p>· 防禦桶建議：優先補 SGOV（USD），再補台幣活存。</p>
              <p>· 目前持倉比例以即時報價計算，每日開盤後略有變動。</p>
              {result.unallocated_twd > 0 && (
                <p className="text-amber-600">
                  · 各桶已接近平衡，餘 <B>{fmt(result.unallocated_twd / 10000, 1)} 萬</B> 建議放入防禦桶（SGOV 或台幣現金）。
                </p>
              )}
            </div>
          </div>
        )}

        {/* Empty state hint */}
        {!submitted && (
          <p className="text-xs text-muted-foreground pt-1">
            {reserve > 0
              ? <>目前可配置資產 <B>{fmt(investable / 10000, 1)} 萬 TWD</B>（總資產 <B>{fmt(total / 10000, 1)} 萬</B> 已扣除緊急備用金 <B>{fmt(reserve / 10000, 1)} 萬</B>）</>
              : <>目前總資產 <B>{fmt(total / 10000, 1)} 萬 TWD</B></>}｜輸入金額後按「計算分配」
          </p>
        )}
      </CardContent>
    </Card>
  )
}
