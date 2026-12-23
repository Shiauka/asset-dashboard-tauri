export type Currency = 'USD' | 'TWD'
// 分類 id。為了支援使用者自訂新增/刪除分類，型別放寬為 string。
// 預設五桶仍用 'core' | 'aggressive' | 'global' | 'alternative' | 'defensive'，
// 舊資料的 holding.category 直接相容；現金桶 id 恆為 'defensive'（改名只動顯示名、刪除被擋）。
export type Category = string
export type TxType = 'buy' | 'sell' | 'cash_in' | 'cash_out' | 'new_position' | 'new_cash_account' | 'transfer' | 'dividend'

// 分類（桶）定義。Step 1 起把五桶從寫死的型別抽成可儲存的資料；
// 之後（step 2）才開放使用者新增／刪除／改名。id 目前仍用既有的五個 union 值，
// 確保舊資料的 holding.category 直接對得上。
export interface CategoryDef {
  id: Category
  name: string
  color: string
  target_pct: number    // 該桶的預設目標 %（供新增持倉預填／日後用）
  is_cash?: boolean      // 此桶收納現金帳戶（預設為 defensive）
  palette?: string[]     // drill-down 子項配色
  order: number          // 顯示順序
}

export interface Holding {
  symbol: string
  name: string
  currency: Currency
  category: Category
  shares: number
  price: number
  target_pct: number  // % of total portfolio (0-100)
}

export interface CashAccount {
  id: string
  bank: string
  currency: Currency
  amount: number
  type: 'bank' | 'savings_insurance'
  target_pct: number
}

export interface Transaction {
  id: string
  date: string
  type: TxType
  symbol?: string
  bank?: string
  shares?: number
  price?: number
  currency: Currency
  amount: number
  commission?: number
  note?: string
  bank_to?: string
  amount_to?: number
  currency_to?: Currency
  // 最後一次在看板記錄／修改的那天（YYYY-MM-DD）。看板存檔當下就把交易套到現況（未來日期也是），
  // 所以「實際進到看板」的日期是交易日與這天較早的那個。沒有這欄時用 id（建立當下的毫秒時間戳）推算
  recorded_at?: string
  // 對帳警告的「以帳務管家為準校正」記下的現金入／出：看板照常套用，跟帳務管家對帳時不計入
  reconcile?: boolean
}

export interface RetirementSettings {
  target_amount_twd: number
  monthly_contribution_wan: number
  expected_annual_return: number   // 0–1 decimal, e.g. 0.07 for 7%
  birth_year: number
  retirement_age: number
  // Derived: target_year = birth_year + retirement_age
  rebalance_threshold_pct?: number   // 再平衡偏離警示門檻 %，未設定預設 5
}

export interface DailySnapshot {
  date: string        // YYYY-MM-DD
  total_twd: number
  bucket_pct?: Partial<Record<Category, number>>  // % of total per bucket
  holdings_twd?: Record<string, number>           // symbol/bank → TWD value
  holdings_shares?: Record<string, number>        // symbol → share count
  exchange_rate?: number                          // USD/TWD rate recorded at snapshot time (Feature 7)
  // 跟前一張快照相比，找不到對應交易的變動（後端績效自我檢查算的）。報酬率把它當成資金進出排除
  unexplained?: UnexplainedChange[]
}

export interface UnexplainedChange {
  kind: 'cash' | 'holding'
  name: string        // 帳戶名稱或標的代號
  delta: number       // 原幣金額（現金）或股數（持倉）
  currency: string
  twd: number         // 換算台幣
  from?: string       // 跟哪一天的快照比（中間沒開 App 的日子，變動發生在 from 之後到這張之間）
}

// 緊急備用金：一筆「釘住的絕對金額」，完全不參與配置比例計算。
// 這筆錢實際躺在 account_ids 指定的現金帳戶裡，所以計算時要同時
// 從「可配置總額」與「現金桶現值」扣掉——只縮分母不扣桶，現金桶會虛胖，
// 再平衡反而會叫你賣掉防禦資產。總資產（totalAssetsTwd）維持完整金額不受影響。
export interface EmergencyFund {
  target_twd: number      // 想備的金額，例如 1000000
  account_ids: string[]   // 認列帳戶（CashAccount.id）；空陣列＝尚未指定，視為 0
}

// 防禦桶階梯（EP74）。持股從高點跌到某條線，防禦桶目標比例就依「用掉幾成」往下調。
export interface LadderTier {
  drawdown_pct: number   // 持股距高點跌幾 %（正數，例如 15）
  used_pct: number       // 到這一階，防禦桶累計用掉幾 %（例如 20）。沒有自訂 targets 時用這個自動算
  // 自訂這一檔的各桶目標比例（桶 id → %，加總 100）。有填就以它為準，不看 used_pct
  targets?: Record<string, number>
  // 漲回來時：持股回到離高點幾 % 以內，這一階退回上一階。沒填就用 restore_pct
  exit_pct?: number
  // 漲回到 exit_pct 以內時換成哪一階（0＝平時）。沒填＝退回上一階
  exit_to?: number
}
export interface LadderSettings {
  basis?: 'stock' | 'total'        // 從哪個高點回落算起：持股（預設）或可配置總資產
  enabled: boolean                 // 開了才把調整後的目標比例用在再平衡與缺口分析
  tiers: LadderTier[]
  lookback_months?: number         // 高點只看最近幾個月（預設 12）；0＝不限
  restore_pct: number              // 持股回到離高點幾 % 以內，這一輪結束、目標比例還原
  manual_tier?: number | null      // 手動指定第幾階（0＝平時）；沒有／null＝依跌幅自動判斷
  round_peak?: { value_twd: number; date: string } // 這一輪起跌時固定住的高點（自動記；漲回退出線用它算，可以是「高過高點多少」）
  round_tier: number               // 這一輪已碰到的最深階數（自動記，也可手動改）
  // 手動輸入的歷史高點（持股市值）＝「填寫當下的持股」乘上最高那時的價格。
  // recorded_flow：填寫當下已登錄買賣的淨額（已含在 value_twd 裡）。之後新登錄的才加進高點，不看交易日期，補記也算得對。
  // def_symbols：填寫當下算防禦的標的，之後從持倉表刪掉也不會被當成持股。
  // v1.2.1 以前存的沒有這兩個欄位
  peak_override?: { value_twd: number; date: string; recorded_flow?: number; def_symbols?: string[] }
}

export interface AppState {
  exchange_rate: number
  holdings: Holding[]
  cash_accounts: CashAccount[]
  transactions: Transaction[]
  retirement: RetirementSettings
  snapshots: DailySnapshot[]
  // 分類定義。可選：舊存檔／demo／測試未帶此欄時，一律 fallback 到 DEFAULT_CATEGORIES。
  categories?: CategoryDef[]
  // 緊急備用金。可選：未設定 = 不啟用，所有計算與加入此功能前完全相同。
  emergency_fund?: EmergencyFund
  // 防禦桶階梯。可選：沒設定＝停用，所有計算與加入此功能前完全相同。
  ladder?: LadderSettings
  // 示範資料（全新使用者看到的範例）。為 true 時不會自動寫入資料夾。
  is_sample?: boolean
}

export interface CategorySummary {
  name: string
  key: Category
  value_twd: number
  target_pct: number
  actual_pct: number
  color: string
}

export interface RebalanceRow {
  symbol: string
  name: string
  currency: Currency
  current_value_twd: number
  target_pct: number
  target_value_twd: number
  delta_twd: number
  delta_usd?: number
  delta_shares?: number
  price?: number
}

export interface DrillItem {
  id: string      // unique key
  symbol: string  // 主顯示名（短）
  name: string    // 說明文字（小字）
  value_twd: number
  color: string
}
