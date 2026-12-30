/** Half-rates for CGST+SGST (and matching IGST totals). */
const GST_HALF_RATES = [0, 0.05, 0.125, 0.5, 0.75, 1.5, 2.5, 3, 3.75, 6, 9, 14, 20]

const formatGstHalf = (n) => {
  const num = Number(n) || 0
  if (num === 0) return '0'
  if (Number.isInteger(num)) return String(num)
  return num.toFixed(3)
}

const formatGstTotal = (n) => {
  const num = Number(n) || 0
  if (num === 0) return '0'
  if (Number.isInteger(num)) return String(num)
  return num.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
}

export const CGST_SGST_RATE_OPTIONS = GST_HALF_RATES.map((half) => {
  const total = half * 2
  return {
    value: String(half),
    label: `${formatGstHalf(half)} + ${formatGstHalf(half)} (${formatGstTotal(total)}%)`,
    half,
    total,
  }
})

export const IGST_RATE_OPTIONS = GST_HALF_RATES.map((half) => {
  const total = half * 2
  return {
    value: String(total),
    label: Number.isInteger(total) || total === 0 ? `${formatGstTotal(total)}%` : `${Number(total).toFixed(3)}%`,
    total,
  }
})
