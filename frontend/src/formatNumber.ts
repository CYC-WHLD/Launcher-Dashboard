const formatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, useGrouping: false })

export function formatNumber(value: number): string {
  return formatter.format(value)
}
