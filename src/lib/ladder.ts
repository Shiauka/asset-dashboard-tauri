// 防禦桶階梯（EP74）
//
// 白話：股票從高點跌多少，就把「防禦桶的目標比例」往下調多少，空出來的比例平均給其他桶。
// 目標比例調好之後，原本的再平衡、缺口分析、新資金助手都不用改，照新的目標算就會叫你買股票。
//
// 例：防禦桶原本 20%。
//   持股從高點跌 15% → 用掉 2 成 → 防禦目標 20% × (1 − 0.2) = 16%
//   跌 25% → 用掉 4 成 → 12%；跌 35% → 用掉 6 成 → 8%；再往下跌就停在 8%，只用新資金。
//
// 「持股」＝所有不是防禦桶的持倉。比例的分母沿用既有口徑：總資產 − 緊急備用金。

import type { AppState, DailySnapshot, LadderSettings, LadderTier } from './types'
import { getCategories, holdingValueTwd, investableTotalTwd, emergencyFundTwd } from './calc'

export const DEFAULT_LADDER: LadderSettings = {
  enabled: false,
  tiers: [
    { drawdown_pct: 15, used_pct: 20 },
    { drawdown_pct: 25, used_pct: 40 },
    { drawdown_pct: 35, used_pct: 60 },
  ],
  restore_pct: 5,
  lookback_months: 12,
  round_tier: 0,
}

const r2 = (n: number) => Math.round(n * 100) / 100

export function ladderOf(state: AppState): LadderSettings {
  const l = state.ladder
  const src = l?.tiers?.length ? l.tiers : DEFAULT_LADDER.tiers
  // 依跌幅排序；動用成數限制在 0–100，而且越深的階不能比淺的階少（填反也不會讓目標回升）
  let prev = 0
  const tiers = src
    .map(t => ({ ...t }))
    .sort((a, b) => a.drawdown_pct - b.drawdown_pct)
    .map(t => {
      const used = Math.min(100, Math.max(prev, Math.max(0, t.used_pct)))
      prev = used
      return { ...t, used_pct: used }
    })
  return { ...DEFAULT_LADDER, ...(l ?? {}), tiers }
}

/** 漲回來退出線到了，這一階換成哪一階（0＝平時）。沒填＝上一階；一定比自己小，避免原地打轉。 */
export function exitToOf(L: LadderSettings, tierNo: number): number {
  const to = L.tiers[tierNo - 1]?.exit_to
  return Math.max(0, Math.min(tierNo - 1, to === undefined ? tierNo - 1 : Math.round(to)))
}

/** 在第 tierNo 階，跌幅回到它的退出線時，實際會落在哪一階（會連續退：下一階的線也到了就繼續退）。 */
export function resolveExit(L: LadderSettings, tierNo: number): number {
  let t = tierNo
  const dd = exitPctOf(L, tierNo)
  while (t > 0 && dd <= exitPctOf(L, t)) t = exitToOf(L, t)
  return t
}

/**
 * 漲回來時，這一階在跌幅回到幾 % 以內退回上一階（必須比進場線小）。
 * 沒自己設的預設：比「上一階的進場線」再多漲回 restore_pct（預設 5）個百分點才退。
 * 例：進場線 15/25/35/45 → 退出線 5/10/20/30。第 1 階前面是平時，直接用 restore_pct。
 */
export function exitPctOf(L: LadderSettings, tierNo: number): number {
  const t = L.tiers[tierNo - 1]
  if (!t) return L.restore_pct
  const prev = L.tiers[tierNo - 2]
  const e = t.exit_pct ?? (prev ? prev.drawdown_pct - L.restore_pct : L.restore_pct)
  return Math.max(-100, Math.min(e, t.drawdown_pct - 1)) // 負數＝漲到高過這輪起跌的高點多少 %
}

// ── 哪些算「防禦」、哪些算「持股」 ────────────────────────────────────────────

function defensiveCategoryIds(state: AppState): Set<string> {
  const ids = new Set<string>(['defensive'])
  for (const c of getCategories(state)) if (c.is_cash) ids.add(c.id)
  return ids
}

/** 目前持股（非防禦桶的持倉）市值，TWD。現金帳戶一律算防禦，不算持股。 */
export function stockValueTwd(state: AppState): number {
  if (ladderOf(state).basis === 'total') return investableTotalTwd(state)
  const def = defensiveCategoryIds(state)
  return state.holdings
    .filter(h => !def.has(h.category))
    .reduce((s, h) => s + holdingValueTwd(h.shares, h.price, h.currency, state.exchange_rate), 0)
}

/** 某一天的快照裡，持股市值是多少（現金帳戶與防禦持倉排除）。沒有明細回 null。 */
function snapshotStockValue(state: AppState, snap: DailySnapshot): number | null {
  if (ladderOf(state).basis === 'total') return Math.max(0, snap.total_twd - emergencyFundTwd(state))
  if (!snap.holdings_twd) return null
  const def = defensiveCategoryIds(state)
  const cat = new Map(state.holdings.map(h => [h.symbol, h.category]))
  // 只認「是持倉」的鍵：快照有 holdings_shares 就以它為準（已賣光的標的也在裡面），
  // 否則只認目前持倉表。其餘（現金帳戶，包含已關閉或改名的）一律不算持股。
  const symbols = snap.holdings_shares ? new Set(Object.keys(snap.holdings_shares)) : new Set(cat.keys())
  let sum = 0
  for (const [key, v] of Object.entries(snap.holdings_twd)) {
    if (!symbols.has(key)) continue
    const c = cat.get(key)
    if (c !== undefined && def.has(c)) continue
    sum += v // 已賣光、不在持倉表的標的，當成持股
  }
  return sum
}

/**
 * 「進出持股整體的錢」：買持股＝＋、賣持股＝－（持股各桶之間互換，買賣相抵＝0）。
 * 外部新資金買股、從防禦桶轉去買股，都是＋；賣股補回防禦桶是－。
 */
/** 交易當天用的匯率：取當天（或之前最近一張）快照的匯率，沒有就用現在的。 */
function fxOn(state: AppState, date: string): number {
  let fx = state.exchange_rate
  let best = ''
  for (const s of state.snapshots ?? []) {
    if (s.exchange_rate && s.date <= date && s.date >= best) { best = s.date; fx = s.exchange_rate }
  }
  return fx
}

function stockFlowTwd(state: AppState, tx: AppState['transactions'][number]): number {
  if (ladderOf(state).basis === 'total') {
    // 總資產口徑：只有外部進出的錢算淨投入（入金＋、出金－）
    if (tx.type !== 'cash_in' && tx.type !== 'cash_out') return 0
    const t = tx.currency === 'USD' ? tx.amount * fxOn(state, tx.date) : tx.amount
    return tx.type === 'cash_out' ? -t : t
  }
  const def = defensiveCategoryIds(state)
  if (tx.type !== 'buy' && tx.type !== 'sell' && tx.type !== 'new_position') return 0
  const c = state.holdings.find(h => h.symbol === tx.symbol)?.category
  if (c !== undefined && def.has(c)) return 0
  const fx = fxOn(state, tx.date)
  const raw = tx.type === 'new_position' ? (tx.shares ?? 0) * (tx.price ?? 0) : tx.amount
  const twd = tx.currency === 'USD' ? raw * fx : raw
  return tx.type === 'sell' ? -twd : twd
}

/** from（不含）到 to（含）之間，進出持股的淨額。 */
export function stockFlowsBetween(state: AppState, from: string, to: string): number {
  return state.transactions
    .filter(t => t.date > from && t.date <= to)
    .reduce((sum, t) => sum + stockFlowTwd(state, t), 0)
}

// ── 距高點跌多少 ─────────────────────────────────────────────────────────────

export interface DrawdownStatus {
  ok: boolean
  reason?: string
  /** 目前持股市值 */
  value: number
  /** 調整後高點（歷史高點 ＋ 高點後累計淨投入） */
  high: number
  /** 距高點的跌幅，0 或負數，例如 −0.123 */
  drawdown: number
  high_date?: string
  /** 用了手動高點 */
  manual: boolean
}

/** 每週最後一張快照（週一為一週的開頭），再加上今天這個即時值。 */
function weeklyPoints(state: AppState): { date: string; value: number }[] {
  const byWeek = new Map<string, { date: string; value: number }>()
  const snaps = [...(state.snapshots ?? [])].sort((a, b) => a.date.localeCompare(b.date))
  for (const s of snaps) {
    const v = snapshotStockValue(state, s)
    if (v === null) continue
    const d = new Date(s.date + 'T00:00:00Z')
    const monday = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86400000)
    byWeek.set(monday.toISOString().slice(0, 10), { date: s.date, value: v })
  }
  return [...byWeek.values()]
}

export function drawdownStatus(state: AppState, today?: string): DrawdownStatus {
  const L = ladderOf(state)
  const value = stockValueTwd(state)
  const none = (reason: string): DrawdownStatus => ({ ok: false, reason, value, high: 0, drawdown: 0, manual: false })
  if (value <= 0) return none(ladderOf(state).basis === 'total' ? '目前沒有資產' : '目前沒有持股')

  const flowsAfter = (from: string, to: string) => stockFlowsBetween(state, from, to)

  let pts = weeklyPoints(state)
  // 高點只看最近 N 個月：太久以前的高點不算（0＝不限）。以最新一張快照的日期往前推。
  const months = L.lookback_months ?? 12
  if (months > 0 && pts.length) {
    const lastDate = new Date(pts[pts.length - 1].date + 'T00:00:00Z')
    lastDate.setUTCMonth(lastDate.getUTCMonth() - months)
    const startDate = lastDate.toISOString().slice(0, 10)
    pts = pts.filter(p => p.date >= startDate)
  }
  let high: number
  let highDate: string
  let cursor: string
  // 手動高點如果比觀察區間還舊，就不採用（否則等於又回到「六年前的高點」）
  const manual = !!L.peak_override && L.peak_override.value_twd > 0 &&
    (months <= 0 || !pts.length || L.peak_override.date >= pts[0].date)

  if (manual) {
    const p = L.peak_override!
    high = p.value_twd
    highDate = p.date
    cursor = p.date
    pts = pts.filter(x => x.date > p.date)
  } else {
    if (pts.length < 2) return none('快照不到兩週，算不出高點。可以在下方手動輸入歷史高點。')
    high = pts[0].value
    highDate = pts[0].date
    cursor = pts[0].date
    pts = pts.slice(1)
  }

  for (const p of pts) {
    high += flowsAfter(cursor, p.date)
    cursor = p.date
    if (p.value >= high) { high = p.value; highDate = p.date }
  }
  // 最後一張週快照之後的買賣也要加進高點（現值已經反映它們）
  high += flowsAfter(cursor, today ?? '9999-12-31')
  if (high <= 0) return none('高點算出來不合理，請手動輸入歷史高點。')

  return { ok: true, value, high, drawdown: Math.min(0, value / high - 1), high_date: highDate, manual }
}

// ── 階數與目標比例 ───────────────────────────────────────────────────────────

/** 依目前跌幅，碰到第幾階（0＝還沒碰到第一階）。 */
export function tierReached(drawdown: number, tiers: LadderTier[]): number {
  const dd = -drawdown * 100
  let n = 0
  for (const t of tiers) if (dd >= t.drawdown_pct) n++
  return n
}

/**
 * 實際採用第幾階。
 * 手動模式：使用者選哪階就是哪階。
 * 自動模式：這一輪碰過的最深階數會保留；漲回來時，跌幅回到某一階的退出線以內就退一階
 * （每階可以各自設退出線，沒設就用 restore_pct，預設 5% 會一次退回平時）。
 */
/** 相對「這一輪起跌時的高點」的漲跌（可以是正的）。沒有記下起跌高點就回傳目前的跌幅。 */
export function roundDrawdown(state: AppState, value: number, fallback: number, today?: string): number {
  const rp = ladderOf(state).round_peak
  if (!rp || rp.value_twd <= 0) return fallback
  const ref = rp.value_twd + stockFlowsBetween(state, rp.date, today ?? '9999-12-31')
  return ref > 0 ? value / ref - 1 : fallback
}

/** 本地時間的日期（YYYY-MM-DD），不要用 UTC（台灣凌晨會差一天）。 */
export function localDateStr(d = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

/**
 * 記下「這一輪起跌的高點」。日期記成今天的前一天、金額扣掉今天（含）以後的買賣，
 * 這樣今天稍後才做的買賣、以及今天已經做過的買賣，之後都只會被算一次。
 */
export function makeRoundPeak(state: AppState, high: number, today: string = localDateStr()): { value_twd: number; date: string } {
  const d = new Date(today + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() - 1)
  const prev = d.toISOString().slice(0, 10)
  return { value_twd: high - stockFlowsBetween(state, prev, '9999-12-31'), date: prev }
}

export function effectiveTier(state: AppState, dd: DrawdownStatus): number {
  const L = ladderOf(state)
  // 手動指定：照使用者選的，不看跌幅
  if (L.manual_tier !== undefined && L.manual_tier !== null) {
    return Math.min(Math.max(0, Math.round(L.manual_tier)), L.tiers.length)
  }
  const kept = Math.min(L.round_tier, L.tiers.length)
  if (!dd.ok) return kept
  let t = Math.max(kept, tierReached(dd.drawdown, L.tiers))
  // 漲回來：跌幅回到這一階的退出線以內，就換階（可以連退好幾階）。
  // 有記下這一輪起跌的高點，就拿它當基準（可以算到「高過高點多少」）；沒有就用目前的高點。
  const refPct = -roundDrawdown(state, dd.value, dd.drawdown) * 100
  while (t > 0 && refPct <= exitPctOf(L, t)) t = exitToOf(L, t)
  return t
}

/** 防禦桶目前的目標比例加總（防禦持倉＋現金帳戶），單位 %。 */
export function defensiveTargetPct(state: AppState): number {
  const def = defensiveCategoryIds(state)
  return (
    state.holdings.filter(h => def.has(h.category)).reduce((s, h) => s + h.target_pct, 0) +
    state.cash_accounts.reduce((s, c) => s + (c.target_pct ?? 0), 0)
  )
}

/** 第 tier 階時，防禦桶目標比例應該是多少（tier=0 就是原本的）。 */
export function ladderDefenseTarget(baseDefPct: number, tiers: LadderTier[], tier: number): number {
  if (tier <= 0) return baseDefPct
  const used = tiers[Math.min(tier, tiers.length) - 1]?.used_pct ?? 0
  return baseDefPct * (1 - used / 100)
}

/**
 * 回傳一份「目標比例已依階數調整」的 state，只拿來算畫面，不存檔。
 * 防禦桶的各項目標等比縮小，省下來的比例，照其他桶原本的目標比例分給它們。
 */
export function applyLadderTargets(state: AppState, tier: number): AppState {
  if (tier <= 0) return state
  const L = ladderOf(state)
  const custom = L.tiers[Math.min(tier, L.tiers.length) - 1]?.targets
  // 自訂比例合計不是 100 就不採用，退回自動算法，免得給出錯的買賣建議
  if (custom && Math.abs(Object.values(custom).reduce((a, b) => a + b, 0) - 100) < 0.5) {
    // 套用後各項目標合計必須跟原本一樣；缺桶、多桶（桶沒有持倉）都會對不上，這時退回自動算法
    const applied = applyBucketTargets(state, custom)
    const total = (st: AppState) =>
      st.holdings.reduce((a, h) => a + h.target_pct, 0) + st.cash_accounts.reduce((a, c) => a + (c.target_pct ?? 0), 0)
    if (Math.abs(total(applied) - total(state)) < 0.3) return applied
  }
  const def = defensiveCategoryIds(state)
  const baseDef = defensiveTargetPct(state)
  const newDef = ladderDefenseTarget(baseDef, L.tiers, tier)
  const others = state.holdings.filter(h => !def.has(h.category)).reduce((s, h) => s + h.target_pct, 0)
  if (baseDef <= 0 || others <= 0) return state
  const defScale = newDef / baseDef
  const othersScale = 1 + (baseDef - newDef) / others
  return {
    ...state,
    holdings: state.holdings.map(h => ({
      ...h,
      target_pct: r2(def.has(h.category) ? h.target_pct * defScale : h.target_pct * othersScale),
    })),
    cash_accounts: state.cash_accounts.map(c => ({ ...c, target_pct: r2((c.target_pct ?? 0) * defScale) })),
  }
}

/** 自訂檔位：每個桶直接指定目標比例，桶內各項目照原本的相對比例縮放。 */
export function applyBucketTargets(state: AppState, targets: Record<string, number>): AppState {
  const cats = getCategories(state)
  const cashId = (cats.find(c => c.is_cash)?.id ?? 'defensive') as string
  const sum: Record<string, number> = {}
  for (const h of state.holdings) sum[h.category] = (sum[h.category] ?? 0) + h.target_pct
  for (const c of state.cash_accounts) sum[cashId] = (sum[cashId] ?? 0) + (c.target_pct ?? 0)
  const scale = (cat: string) => (targets[cat] !== undefined && (sum[cat] ?? 0) > 0 ? targets[cat] / sum[cat] : 1)
  return {
    ...state,
    holdings: state.holdings.map(h => ({ ...h, target_pct: r2(h.target_pct * scale(h.category)) })),
    cash_accounts: state.cash_accounts.map(c => ({ ...c, target_pct: r2((c.target_pct ?? 0) * scale(cashId)) })),
  }
}

/** 第 tier 階各桶的目標比例（給畫面顯示）。 */
export function tierBucketTargets(state: AppState, tier: number): Record<string, number> {
  const s = applyLadderTargets(state, tier)
  const cats = getCategories(state)
  const cashId = (cats.find(c => c.is_cash)?.id ?? 'defensive') as string
  const out: Record<string, number> = {}
  for (const h of s.holdings) out[h.category] = (out[h.category] ?? 0) + h.target_pct
  for (const c of s.cash_accounts) out[cashId] = (out[cashId] ?? 0) + (c.target_pct ?? 0)
  return out
}
