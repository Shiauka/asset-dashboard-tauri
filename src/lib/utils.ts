import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** 顯示用比例：四捨五入到小數第 2 位，去掉多餘的 0（15.519999999999998 → 15.52，12 → 12）。 */
export function fmtPct(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100
}
