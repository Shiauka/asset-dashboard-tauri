import { describe, it, expect } from 'vitest'
import { roundDrawdown, ladderOf, drawdownStatus, tierReached, effectiveTier, applyLadderTargets, DEFAULT_LADDER, ladderDefenseTarget, makeRoundPeak, localDateStr } from './ladder'
import { categorySummaries } from './calc'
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
