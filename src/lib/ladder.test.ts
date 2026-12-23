import { describe, it, expect } from 'vitest'
import { roundDrawdown, ladderOf, drawdownStatus, tierReached, effectiveTier, applyLadderTargets, DEFAULT_LADDER, ladderDefenseTarget, makeRoundPeak, localDateStr, makePeakOverride, withPeakSettings, customTargetsIssue, tierEditTargets, editTierTarget } from './ladder'
import { categorySummaries, getCategories } from './calc'
import type { AppState } from './types'

function mk(): AppState {
  return {
    exchange_rate: 30,
    holdings: [
      { symbol: 'A', name: 'A', currency: 'TWD', category: 'core', shares: 1, price: 800, target_pct: 80 },
      { symbol: 'S', name: 'S', currency: 'TWD', category: 'defensive', shares: 1, price: 100, target_pct: 10 },
    ],
    cash_accounts: [{ id: 'c', bank: 'cash', currency: 'TWD', amount: 100, type: 'bank', target_pct: 10 }],
    transactions: [],
    retirement: { target_amount_twd: 1, monthly_contribution_wan: 0, expected_annual_return: 0.05, birth_year: 1990, retirement_age: 60 },
    snapshots: [],
  } as unknown as AppState
}

describe('ladder', () => {
  it('目標比例：20% 跌 15%/25%/35% → 16/12/8', () => {
    expect(ladderDefenseTarget(20, DEFAULT_LADDER.tiers, 1)).toBeCloseTo(16)
    expect(ladderDefenseTarget(20, DEFAULT_LADDER.tiers, 2)).toBeCloseTo(12)
    expect(ladderDefenseTarget(20, DEFAULT_LADDER.tiers, 3)).toBeCloseTo(8)
    expect(ladderDefenseTarget(20, DEFAULT_LADDER.tiers, 9)).toBeCloseTo(8)
  })
  it('套用後防禦 16、持股 84，總和仍 100', () => {
    const s = applyLadderTargets(mk(), 1)
    const cats = categorySummaries(s)
    const def = cats.find(c => c.key === 'defensive')!
    const core = cats.find(c => c.key === 'core')!
    expect(def.target_pct).toBeCloseTo(16)
    expect(core.target_pct).toBeCloseTo(84)
  })
  it('跌幅階數', () => {
    expect(tierReached(-0.14, DEFAULT_LADDER.tiers)).toBe(0)
    expect(tierReached(-0.15, DEFAULT_LADDER.tiers)).toBe(1)
    expect(tierReached(-0.26, DEFAULT_LADDER.tiers)).toBe(2)
    expect(tierReached(-0.5, DEFAULT_LADDER.tiers)).toBe(3)
  })
  it('距高點：含淨投入調整，買股不會被當成漲幅', () => {
    const s = mk()
    // 週一～週五的快照：股票 1000 → 900，之後新投入 100（買 A），現值 900+100 → 對比高點 1000+100
    const snap = (date: string, a: number) => ({ date, total_twd: a + 200, holdings_twd: { A: a, S: 100, cash: 100 } })
    s.snapshots = [snap('2026-01-05', 1000), snap('2026-01-12', 1100), snap('2026-01-19', 990)] as never
    s.transactions = [{ id: '1', date: '2026-01-14', type: 'buy', symbol: 'A', currency: 'TWD', amount: 100 }] as never
    s.holdings[0].price = 990
    const dd = drawdownStatus(s, '2026-01-19')
    expect(dd.ok).toBe(true)
    // 高點 1100（1/12）之後又買進 100 → 調整後高點 1200；現值 990 → −17.5%
    expect(dd.drawdown).toBeCloseTo(-0.175, 3)
  })
  it('這一輪階數保留，回到 5% 內才還原', () => {
    const s = mk(); s.ladder = { ...DEFAULT_LADDER, round_tier: 2 }
    expect(effectiveTier(s, { ok: true, value: 1, high: 1, drawdown: -0.16, manual: false })).toBe(2)
    expect(effectiveTier(s, { ok: true, value: 1, high: 1, drawdown: -0.04, manual: false })).toBe(0)
  })
  it('漲回逐階退：每階各自的退出線', () => {
    const s = mk()
    s.ladder = { ...DEFAULT_LADDER, round_tier: 3, tiers: [
      { drawdown_pct: 15, used_pct: 20, exit_pct: 5 },
      { drawdown_pct: 25, used_pct: 40, exit_pct: 15 },
      { drawdown_pct: 35, used_pct: 60, exit_pct: 25 },
    ] }
    const at = (p: number) => effectiveTier(s, { ok: true, value: 1, high: 1, drawdown: -p / 100, manual: false })
    expect(at(30)).toBe(3)
    expect(at(24)).toBe(2) // 漲回 25% 以內，退到第 2 階
    expect(at(14)).toBe(1) // 漲回 15% 以內，退到第 1 階
    expect(at(4)).toBe(0)
  })
  it('漲回後換成指定的階（exit_to）', () => {
    const s = mk()
    s.ladder = { ...DEFAULT_LADDER, round_tier: 3, tiers: [
      { drawdown_pct: 15, used_pct: 20, exit_pct: 5 },
      { drawdown_pct: 25, used_pct: 40, exit_pct: 10, exit_to: 0 },
      { drawdown_pct: 35, used_pct: 60, exit_pct: 20, exit_to: 1 },
    ] }
    const at = (p: number) => effectiveTier(s, { ok: true, value: 1, high: 1, drawdown: -p / 100, manual: false })
    expect(at(19)).toBe(1)  // 第 3 階漲回 20% 內 → 第 1 階
    expect(at(9)).toBe(1)   // 第 1 階的退出線是 5%，9% 還沒到
    expect(at(4)).toBe(0)
  })
  it('預設退出線：比上一階進場線多漲回 5 個百分點', () => {
    const s = mk()
    s.ladder = { ...DEFAULT_LADDER, round_tier: 4, tiers: [
      { drawdown_pct: 15, used_pct: 20 }, { drawdown_pct: 25, used_pct: 40 },
      { drawdown_pct: 35, used_pct: 60 }, { drawdown_pct: 45, used_pct: 80 },
    ] }
    const at = (p: number) => effectiveTier(s, { ok: true, value: 1, high: 1, drawdown: -p / 100, manual: false })
    expect(at(40)).toBe(4)
    expect(at(30)).toBe(3)  // 第 4 階 → 漲回 30% 退到第 3 階
    expect(at(21)).toBe(3)
    expect(at(20)).toBe(2)
    expect(at(10)).toBe(1)
    expect(at(5)).toBe(0)
  })
  it('退出線可以是負的：高過這輪起跌高點 10% 才調回', () => {
    const s = mk()
    s.ladder = { ...DEFAULT_LADDER, round_tier: 1, round_peak: { value_twd: 1000, date: '2026-01-01' },
      tiers: [{ drawdown_pct: 15, used_pct: 20, exit_pct: -10 }] }
    const at = (value: number, rolling: number) => effectiveTier(s, { ok: true, value, high: 1, drawdown: rolling, manual: false })
    expect(at(1050, -0.02)).toBe(1) // 回到高點以上 5%，還沒到 +10%
    expect(at(1100, 0)).toBe(0)     // +10% → 調回平時
    expect(at(950, -0.05)).toBe(1)
  })
  it('起跌高點之後的買進會加進基準', () => {
    const s = mk()
    s.transactions = [{ id: 't', date: '2026-02-01', type: 'buy', symbol: 'A', amount: 100, currency: 'TWD' } as never]
    s.ladder = { ...DEFAULT_LADDER, round_peak: { value_twd: 1000, date: '2026-01-01' } }
    expect(roundDrawdown(s, 1100, 0, '2026-03-01')).toBeCloseTo(0, 5) // 基準變 1100
  })
  it('手動指定哪一階：不看跌幅，超過階數會夾住', () => {
    const s = mk()
    s.ladder = { ...DEFAULT_LADDER, manual_tier: 2 }
    expect(effectiveTier(s, { ok: true, value: 1, high: 1, drawdown: -0.01, manual: false })).toBe(2)
    expect(effectiveTier(s, { ok: false, value: 0, high: 0, drawdown: 0, manual: false })).toBe(2)
    s.ladder = { ...DEFAULT_LADDER, manual_tier: 9 }
    expect(effectiveTier(s, { ok: true, value: 1, high: 1, drawdown: 0, manual: false })).toBe(3)
    s.ladder = { ...DEFAULT_LADDER, manual_tier: 0 }
    expect(effectiveTier(s, { ok: true, value: 1, high: 1, drawdown: -0.4, manual: false })).toBe(0)
  })
  it('自訂檔位：各桶直接指定比例', () => {
    const st = mk()
    st.ladder = { ...DEFAULT_LADDER, tiers: [{ drawdown_pct: 15, used_pct: 0, targets: { core: 90, defensive: 10 } }] }
    const cats = categorySummaries(applyLadderTargets(st, 1))
    expect(cats.find(c => c.key === 'core')!.target_pct).toBeCloseTo(90)
    expect(cats.find(c => c.key === 'defensive')!.target_pct).toBeCloseTo(10)
  })
  it('總資產口徑：入金不算跌', () => {
    const s = mk(); s.ladder = { ...DEFAULT_LADDER, basis: 'total' }
    const snap = (date: string, t: number) => ({ date, total_twd: t })
    s.snapshots = [snap('2026-01-05', 1000), snap('2026-01-12', 1000)] as never
    s.transactions = [{ id: '1', date: '2026-01-14', type: 'cash_in', currency: 'TWD', amount: 100 }] as never
    // 現值 = 800+100+100 = 1000；高點 1000 + 入金 100 = 1100 → −9.09%
    const dd = drawdownStatus(s, '2026-01-19')
    expect(dd.drawdown).toBeCloseTo(-1 / 11, 3)
  })
  it('跌幅填反或成數亂填，防禦目標不會回升、不會變負', () => {
    const st = mk(); st.ladder = { ...DEFAULT_LADDER, tiers: [{ drawdown_pct: 30, used_pct: 40 }, { drawdown_pct: 10, used_pct: 150 }] }
    const t = ladderOf(st).tiers
    expect(t.map(x => x.drawdown_pct)).toEqual([10, 30])
    expect(t.map(x => x.used_pct)).toEqual([100, 100])
  })
  it('已關閉的現金帳戶不會被當成持股', () => {
    const s = mk()
    s.snapshots = [
      { date: '2026-01-05', total_twd: 0, holdings_twd: { A: 1000, oldbank: 5000 }, holdings_shares: { A: 1 } },
      { date: '2026-01-12', total_twd: 0, holdings_twd: { A: 800 }, holdings_shares: { A: 1 } },
    ] as never
    s.holdings[0].price = 800
    expect(drawdownStatus(s, '2026-01-12').drawdown).toBeCloseTo(-0.2, 3)
  })
  it('快照之後的買賣也會加進高點', () => {
    const s = mk()
    s.snapshots = [
      { date: '2026-01-05', total_twd: 0, holdings_twd: { A: 1000 }, holdings_shares: { A: 1 } },
      { date: '2026-01-12', total_twd: 0, holdings_twd: { A: 1000 }, holdings_shares: { A: 1 } },
    ] as never
    s.transactions = [{ id: '1', date: '2026-01-15', type: 'buy', symbol: 'A', currency: 'TWD', amount: 200 }] as never
    s.holdings[0].price = 1200 // 買了 200，現值 1200，沒有虧
    expect(drawdownStatus(s).drawdown).toBeCloseTo(0, 3)
  })
  it('高點只看最近 N 個月，六年前的高點不再壓著', () => {
    const s = mk()
    const snap = (date: string, a: number) => ({ date, total_twd: 0, holdings_twd: { A: a }, holdings_shares: { A: 1 } })
    s.snapshots = [snap('2020-01-06', 5000), snap('2026-01-05', 1000), snap('2026-06-01', 800)] as never
    s.holdings[0].price = 800
    s.ladder = { ...DEFAULT_LADDER, lookback_months: 12 }
    expect(drawdownStatus(s, '2026-06-01').drawdown).toBeCloseTo(-0.2, 3)
    s.ladder = { ...DEFAULT_LADDER, lookback_months: 0 }
    expect(drawdownStatus(s, '2026-06-01').drawdown).toBeCloseTo(-0.84, 3)
  })
})

describe('審查後修正', () => {
  const total = (st: AppState) => st.holdings.reduce((a, h) => a + h.target_pct, 0) + st.cash_accounts.reduce((a, c) => a + (c.target_pct ?? 0), 0)
  it('同一天買股：記下高點前後的買賣都只算一次', () => {
    const s = mk()
    s.transactions = [{ id: 'a', date: '2026-12-17', type: 'buy', symbol: 'A', amount: 100, currency: 'TWD' } as never]
    const rp = makeRoundPeak(s, 1100, '2026-12-17') // 1100 已含今天稍早買的 100
    s.ladder = { ...DEFAULT_LADDER, round_peak: rp }
    expect(roundDrawdown(s, 1100, 0, '2026-12-17')).toBeCloseTo(0, 5) // 基準仍是 1100
    s.transactions.push({ id: 'b', date: '2026-12-17', type: 'buy', symbol: 'A', amount: 300, currency: 'TWD' } as never)
    expect(roundDrawdown(s, 1400, 0, '2026-12-17')).toBeCloseTo(0, 5) // 稍後再買 300，基準 1400
  })
  it('本地日期格式', () => {
    expect(localDateStr(new Date(2026, 11, 3))).toBe('2026-12-03')
  })
  it('自訂目標缺桶或多桶 → 退回自動算法，合計不變', () => {
    const s = mk()
    const base = total(s)
    s.ladder = { ...DEFAULT_LADDER, tiers: [{ drawdown_pct: 15, used_pct: 20, targets: { core: 90, newcat: 10 } }] }
    expect(total(applyLadderTargets(s, 1))).toBeCloseTo(base, 1)
    s.ladder = { ...DEFAULT_LADDER, tiers: [{ drawdown_pct: 15, used_pct: 20, targets: { core: 100 } }] }
    expect(total(applyLadderTargets(s, 1))).toBeCloseTo(base, 1)
    s.ladder = { ...DEFAULT_LADDER, tiers: [{ drawdown_pct: 15, used_pct: 20, targets: { core: 84, defensive: 16 } }] }
    expect(total(applyLadderTargets(s, 1))).toBeCloseTo(base, 1)
  })
})

describe('v1.2.2：手動高點', () => {
  const today = '2026-12-29'
  const hold = (date: string, a: number) => ({ date, total_twd: 0, holdings_twd: { A: a }, holdings_shares: { A: 1 } })
  const at = (s: AppState, v: number, date: string) => {
    s.ladder = { ...ladderOf(s), peak_override: makePeakOverride(s, v, date) }
    return drawdownStatus(s, today)
  }
  it('剛裝好、還沒有任何紀錄：填真正的高點日就會採用', () => {
    const s = mk() // 現值 800
    expect(drawdownStatus(s, today).ok).toBe(false)
    const dd = at(s, 1000, '2026-10-06')
    expect(dd.manual).toBe(true)
    expect(dd.manual_ignored).toBeUndefined()
    expect(dd.drawdown).toBeCloseTo(-0.2, 5)
    expect(dd.high_date).toBe('2026-10-06')
  })
  it('用了一兩週、高點日早於第一筆紀錄：不再被忽略', () => {
    const s = mk(); s.snapshots = [hold('2026-12-15', 800), hold('2026-12-22', 800), hold(today, 800)] as never
    expect(drawdownStatus(s, today).drawdown).toBeCloseTo(0, 5)
    expect(at(s, 1000, '2026-10-06').drawdown).toBeCloseTo(-0.2, 5)
  })
  it('當天新增的持股不會被重複加進高點，填完之後才買的要加', () => {
    const s = mk(); s.snapshots = [hold(today, 800)] as never
    s.transactions = [{ id: 'n', date: today, type: 'new_position', symbol: 'A', shares: 1, price: 800, currency: 'TWD', amount: 0 }] as never
    expect(at(s, 1000, '2026-10-06').high).toBeCloseTo(1000, 5)
    s.transactions.push({ id: 'b', date: today, type: 'buy', symbol: 'A', amount: 200, currency: 'TWD' } as never)
    s.holdings[0].price = 1000
    expect(drawdownStatus(s, today).high).toBeCloseTo(1200, 5)
    s.transactions.push({ id: 'c', date: '2027-01-05', type: 'buy', symbol: 'A', amount: 100, currency: 'TWD' } as never)
    expect(drawdownStatus(s, '2027-01-05').high).toBeCloseTo(1300, 5)
  })
  it('補記安裝以前的舊交易，不影響高點', () => {
    const s = mk(); s.snapshots = [hold('2026-12-22', 800)] as never
    s.transactions = [{ id: 'o', date: '2026-11-01', type: 'buy', symbol: 'A', amount: 300, currency: 'TWD' }] as never
    expect(at(s, 1000, '2026-10-06').high).toBeCloseTo(1000, 5)
  })
  it('高點日前後差一天，結果要一樣（已登錄的買進不重複加）', () => {
    const s = mk(); s.snapshots = [hold('2026-09-01', 700), hold('2026-12-22', 800)] as never
    s.transactions = [{ id: 'o', date: '2026-11-01', type: 'buy', symbol: 'A', amount: 300, currency: 'TWD' }] as never
    for (const d of ['2026-08-31', '2026-09-01', '2026-10-06']) expect(at(s, 1000, d).high, d).toBeCloseTo(1000, 5)
  })
  it('填完才補記前幾天的買進、或把日期改早：都照樣加', () => {
    for (const d of [today, '2026-12-28', '2026-12-18', '2026-11-01', '2026-10-01']) {
      const s = mk(); s.snapshots = [hold('2026-12-15', 800), hold('2026-12-22', 800)] as never
      at(s, 1000, '2026-10-06')
      s.transactions = [{ id: 'l', date: d, type: 'buy', symbol: 'A', amount: 200, currency: 'TWD' }] as never
      s.holdings[0].price = 1000
      const dd = drawdownStatus(s, today)
      expect(dd.high, d).toBeCloseTo(1200, 5)
      expect(dd.drawdown, d).toBeCloseTo(-1 / 6, 5)
    }
  })
  it('高點日之後、填寫之前的快照更高：以快照為準', () => {
    const s = mk(); s.snapshots = [hold('2026-11-02', 1500), hold('2026-12-22', 800)] as never
    expect(at(s, 1000, '2026-10-06').high).toBeCloseTo(1500, 5)
  })
  it('改觀察區間再改回來：不會卡在最深階', () => {
    const s = mk(); s.snapshots = [hold('2026-12-15', 800), hold('2026-12-22', 800)] as never
    at(s, 1500, '2024-01-20')
    s.ladder = { ...withPeakSettings(s, { ...ladderOf(s), lookback_months: 0 }, today) }
    expect(effectiveTier(s, drawdownStatus(s, today))).toBe(3)
    s.ladder = { ...s.ladder, round_tier: 3, round_peak: { value_twd: 1500, date: '2026-12-28' } } // 畫面會自動記下
    s.ladder = withPeakSettings(s, { ...ladderOf(s), lookback_months: 12 }, today)
    expect(effectiveTier(s, drawdownStatus(s, today))).toBe(0)
  })
  it('重填同一個高點、或改區間但高點沒變：保留碰過的最深階', () => {
    const s = mk(); s.snapshots = [hold('2026-12-15', 800), hold('2026-12-22', 800)] as never
    at(s, 1000, '2026-10-06')
    s.ladder = { ...s.ladder!, round_tier: 2, round_peak: { value_twd: 1000, date: '2026-12-01' } }
    expect(withPeakSettings(s, { ...s.ladder, peak_override: makePeakOverride(s, 1000, '2026-10-06') }, today).round_tier).toBe(2)
    expect(withPeakSettings(s, { ...s.ladder, lookback_months: 6 }, today).round_tier).toBe(2)
    expect(withPeakSettings(s, { ...s.ladder, peak_override: makePeakOverride(s, 1300, '2026-10-06') }, today).round_tier).toBe(0)
  })
  it('超過觀察區間：不採用，而且說明原因；區間改長就採用', () => {
    const s = mk(); s.snapshots = [hold('2026-12-15', 800), hold('2026-12-22', 800)] as never
    const dd = at(s, 5000, '2020-01-20')
    expect(dd.manual).toBe(false)
    expect(dd.manual_ignored).toContain('超過最近 12 個月')
    s.ladder = { ...ladderOf(s), lookback_months: 0 }
    expect(drawdownStatus(s, today).drawdown).toBeCloseTo(-0.84, 5)
  })
  it('舊版存的高點：早於第一筆紀錄就請使用者重填，不自己猜', () => {
    const s = mk(); s.snapshots = [hold('2026-12-10', 400), hold('2026-12-22', 800)] as never
    s.transactions = [{ id: 'o', date: '2026-12-12', type: 'buy', symbol: 'A', amount: 400, currency: 'TWD' }] as never
    s.ladder = { ...DEFAULT_LADDER, peak_override: { value_twd: 1000, date: '2026-10-06' } }
    const dd = drawdownStatus(s, today)
    expect(dd.manual).toBe(false)
    expect(dd.drawdown).toBeCloseTo(0, 5)
    expect(dd.manual_ignored).toContain('重新填一次')
    expect(at(s, 1000, '2026-10-06').drawdown).toBeCloseTo(-0.2, 5)
  })
  it('舊版存的高點：落在第一週內、舊版沒採用的，也請使用者重填', () => {
    const s = mk(); s.snapshots = [hold('2026-12-14', 400), hold('2026-12-20', 800), hold('2026-12-23', 800)] as never
    s.transactions = [{ id: 'o', date: '2026-12-17', type: 'buy', symbol: 'A', amount: 400, currency: 'TWD' }] as never
    s.ladder = { ...DEFAULT_LADDER, peak_override: { value_twd: 1000, date: '2026-12-15' } }
    const dd = drawdownStatus(s, today)
    expect(dd.drawdown).toBeCloseTo(0, 5)
    expect(dd.manual_ignored).toContain('重新填一次')
  })
  it('使用前的美元買進：高點不會跟著每天匯率跑', () => {
    const s = mk(); s.exchange_rate = 32
    s.snapshots = [{ ...hold('2026-12-15', 800), exchange_rate: 32 }, { ...hold('2026-12-22', 800), exchange_rate: 32 }] as never
    s.transactions = [{ id: 'u', date: '2023-05-01', type: 'buy', symbol: 'A', amount: 20, currency: 'USD' }] as never
    at(s, 1000, '2026-10-06')
    for (const fx of [28, 30, 35]) { s.exchange_rate = fx; expect(drawdownStatus(s, today).high, String(fx)).toBeCloseTo(1000, 5) }
  })
  it('填完後從持倉表刪掉防禦標的：高點不跳動', () => {
    const s = mk(); s.snapshots = [hold('2026-12-15', 800), hold('2026-12-22', 800)] as never
    s.transactions = [{ id: 'd1', date: '2026-01-05', type: 'buy', symbol: 'S', amount: 500, currency: 'TWD' }, { id: 'd2', date: '2026-02-05', type: 'sell', symbol: 'S', amount: 700, currency: 'TWD' }] as never
    at(s, 1000, '2026-10-06')
    s.holdings = s.holdings.filter(h => h.symbol !== 'S')
    expect(drawdownStatus(s, today).high).toBeCloseTo(1000, 5)
  })
  it('舊版存的高點、區間選「不限」：升級後結果不變；改區間就清掉', () => {
    const s = mk(); s.snapshots = [hold('2026-12-15', 800), hold('2026-12-22', 800)] as never
    s.ladder = { ...DEFAULT_LADDER, lookback_months: 0, peak_override: { value_twd: 1000, date: '2026-10-06' } }
    expect(drawdownStatus(s, today).drawdown).toBeCloseTo(-0.2, 5)
    expect(withPeakSettings(s, { ...s.ladder, lookback_months: 12 }, today).peak_override).toBeUndefined()
    const n = { ...s.ladder, peak_override: makePeakOverride(s, 1000, '2026-10-06') }
    expect(withPeakSettings({ ...s, ladder: n }, { ...n, lookback_months: 12 }, today).peak_override).toBeDefined()
  })
  it('改回自動、或更正高點：重新判斷階數', () => {
    const s = mk(); s.snapshots = [hold('2026-12-15', 800), hold('2026-12-22', 800)] as never
    s.ladder = { ...DEFAULT_LADDER, round_tier: 3, round_peak: { value_twd: 1800, date: '2026-12-01' }, peak_override: { value_twd: 1800, date: '2026-10-06' } }
    expect(withPeakSettings(s, { ...s.ladder, peak_override: undefined }, today).round_tier).toBe(0)
  })
  it('舊版存的高點：在紀錄範圍內，升級後結果不變', () => {
    const s = mk(); s.snapshots = [hold('2026-09-01', 700), hold('2026-12-22', 800)] as never
    s.transactions = [{ id: 'o', date: '2026-11-01', type: 'buy', symbol: 'A', amount: 300, currency: 'TWD' }] as never
    s.ladder = { ...DEFAULT_LADDER, peak_override: { value_twd: 1000, date: '2026-10-06' } }
    expect(drawdownStatus(s, today).high).toBeCloseTo(1300, 5)
  })
})

describe('v1.2.2：自訂各桶比例', () => {
  const edit = (s: AppState, tier: number, cat: string, v: number) => {
    const targets = editTierTarget(s, tier, cat, v)!
    s.ladder = { ...ladderOf(s), tiers: ladderOf(s).tiers.map((t, i) => (i === tier - 1 ? { ...t, targets } : t)) }
  }
  const pct = (s: AppState, key: string) => categorySummaries(applyLadderTargets(s, 1)).find(c => c.key === key)!.target_pct
  it('一格一格改：第一格不會被蓋掉，湊滿 100 才採用', () => {
    const s = mk()
    edit(s, 1, 'core', 90)
    expect(tierEditTargets(s, 1)).toMatchObject({ core: 90, defensive: 16 })
    expect(customTargetsIssue(s, 1)).toContain('106.0%')
    expect(pct(s, 'core')).toBeCloseTo(84) // 還沒湊滿，先用自動
    edit(s, 1, 'defensive', 10)
    expect(customTargetsIssue(s, 1)).toBeNull()
    expect(pct(s, 'core')).toBeCloseTo(90)
    expect(pct(s, 'defensive')).toBeCloseTo(10)
  })
  it('沒有改值不會變成自訂', () => {
    expect(editTierTarget(mk(), 1, 'core', 84)).toBeNull()
  })
  it('自訂後新增桶子並放進標的：說明是哪一桶沒填，填了就恢復採用', () => {
    const s = mk()
    edit(s, 1, 'core', 90); edit(s, 1, 'defensive', 10)
    s.categories = [...getCategories(s), { id: 'x', name: '債券', color: '#000', target_pct: 0, order: 9 }]
    expect(customTargetsIssue(s, 1)).toBeNull() // 空桶不影響
    s.holdings = [{ ...s.holdings[0], target_pct: 60 }, { ...s.holdings[0], symbol: 'X', category: 'x', target_pct: 20 }, s.holdings[1]]
    expect(customTargetsIssue(s, 1)).toContain('債券')
    expect(tierEditTargets(s, 1).x).toBeUndefined()
    edit(s, 1, 'x', 20); edit(s, 1, 'core', 70)
    expect(customTargetsIssue(s, 1)).toBeNull()
    expect(pct(s, 'x')).toBeCloseTo(20)
    expect(pct(s, 'defensive')).toBeCloseTo(10)
  })
  it('平常目標合計不是 100：說清楚', () => {
    const s = mk(); s.holdings[0].target_pct = 75
    edit(s, 1, 'core', 90); edit(s, 1, 'defensive', 10)
    expect(customTargetsIssue(s, 1)).toContain('95.0%')
  })
  it('合計差一點點：說實際合計，不亂講原因', () => {
    const s = mk()
    edit(s, 1, 'core', 89.6); edit(s, 1, 'defensive', 10)
    expect(customTargetsIssue(s, 1)).toContain('99.6%')
    edit(s, 1, 'core', 89.8)
    expect(customTargetsIssue(s, 1)).toBeNull()
  })
  it('刪掉的桶不會留在合計裡', () => {
    const s = mk()
    s.ladder = { ...DEFAULT_LADDER, tiers: [{ drawdown_pct: 15, used_pct: 20, targets: { core: 90, defensive: 10, gone: 5 } }] }
    expect(customTargetsIssue(s, 1)).toBeNull()
    expect(pct(s, 'defensive')).toBeCloseTo(10)
  })
  it('2、5、8、12 桶都能自訂', () => {
    for (const n of [2, 5, 8, 12]) {
      const s = mk(); const k = n - 1
      s.categories = [...Array.from({ length: k }, (_, i) => ({ id: 'b' + i, name: '桶' + i, color: '#000', target_pct: 0, order: i })), { id: 'defensive', name: '防禦', color: '#000', target_pct: 20, order: k, is_cash: true }]
      s.holdings = [...Array.from({ length: k }, (_, i) => ({ ...s.holdings[0], symbol: 'S' + i, category: 'b' + i, target_pct: 80 / k })), s.holdings[1]]
      s.categories.forEach((c, i) => edit(s, 1, c.id, c.id === 'defensive' ? 12 : i === 0 ? 88 - (k - 1) * 3 : 3))
      expect(customTargetsIssue(s, 1), `${n} 桶`).toBeNull()
      expect(pct(s, 'defensive')).toBeCloseTo(12, 1)
    }
  })
})
