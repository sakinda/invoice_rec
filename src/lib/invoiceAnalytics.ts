import * as XLSX from 'xlsx'
import {
  formatEur,
  getRecordMonth,
  isSpendDocType,
  type DateBasis,
  type InvoiceDbRecord
} from './invoiceDb'

export type AnomalyItem = {
  id: string
  kind: 'duplicate' | 'spike'
  title: string
  detail: string
  record: InvoiceDbRecord
}

export type MissingRecurringBill = {
  companyKey: string
  company: string
  category: string
  expectedAvg: number
  lastSeenMonth: string
  activeMonthsInWindow: number
  targetMonth: string
}

export type AuditSummary = {
  targetMonth: string
  anomalies: AnomalyItem[]
  missingRecurring: MissingRecurringBill[]
}

function getPreviousMonths(ym: string, count: number): string[] {
  const m = ym.match(/^(\d{4})-(\d{2})$/)
  if (!m) return []
  let year = Number(m[1])
  let month = Number(m[2])
  const out: string[] = []
  for (let i = 0; i < count; i++) {
    month -= 1
    if (month <= 0) {
      month = 12
      year -= 1
    }
    out.push(`${year}-${String(month).padStart(2, '0')}`)
  }
  return out
}

/**
 * 运行异常检测（重复发票 + 金额飙升）与周期性账单缺失追踪。
 */
export function runInvoiceAudit(
  allRecords: InvoiceDbRecord[],
  filteredRecords: InvoiceDbRecord[],
  dateBasis: DateBasis,
  selectedYear: string,
  selectedMonth: string
): AuditSummary {
  const spendAll = allRecords.filter(r => isSpendDocType(r.docType))
  const anomalies: AnomalyItem[] = []
  const seenAnomalyKeys = new Set<string>()

  // 1. 重复发票检测（在当前筛选集合内检查）
  const byInvoiceNo = new Map<string, InvoiceDbRecord[]>()
  const bySignature = new Map<string, InvoiceDbRecord[]>()

  for (const r of filteredRecords) {
    if (r.companyKey && r.invoiceNo) {
      const k = `${r.companyKey}::${r.invoiceNo.trim().toUpperCase()}`
      const arr = byInvoiceNo.get(k) || []
      arr.push(r)
      byInvoiceNo.set(k, arr)
    }
    if (r.companyKey && r.invoiceDate && r.amount != null && r.amount > 0) {
      const k = `${r.companyKey}::${r.invoiceDate}::${r.amount.toFixed(2)}`
      const arr = bySignature.get(k) || []
      arr.push(r)
      bySignature.set(k, arr)
    }
  }

  for (const [, group] of byInvoiceNo.entries()) {
    if (group.length > 1) {
      for (const r of group.slice(1)) {
        const uniq = `dup:${r.id}`
        if (!seenAnomalyKeys.has(uniq)) {
          seenAnomalyKeys.add(uniq)
          anomalies.push({
            id: uniq,
            kind: 'duplicate',
            title: `疑似重复发票号 [${r.invoiceNo}]`,
            detail: `${r.company} · 同发票号出现 ${group.length} 次（${formatEur(r.amount)}）`,
            record: r
          })
        }
      }
    }
  }

  for (const [, group] of bySignature.entries()) {
    if (group.length > 1) {
      for (const r of group.slice(1)) {
        const uniq = `dup:${r.id}`
        if (!seenAnomalyKeys.has(uniq)) {
          seenAnomalyKeys.add(uniq)
          anomalies.push({
            id: uniq,
            kind: 'duplicate',
            title: '疑似同日同额重复',
            detail: `${r.company} · ${r.invoiceDate} 出现 ${group.length} 张 ${formatEur(r.amount)}`,
            record: r
          })
        }
      }
    }
  }

  // 2. 金额异常飙升检测（对照该供应商全部历史均价：历史 >= 3 张，且当前 > 均价 * 2.0 且差额 >= €100）
  const vendorAmounts = new Map<string, number[]>()
  for (const r of spendAll) {
    if (!r.companyKey || r.amount == null || r.amount <= 0) continue
    const arr = vendorAmounts.get(r.companyKey) || []
    arr.push(r.amount)
    vendorAmounts.set(r.companyKey, arr)
  }

  for (const r of filteredRecords) {
    if (!r.companyKey || r.amount == null || r.amount <= 0) continue
    const hist = vendorAmounts.get(r.companyKey)
    if (!hist || hist.length < 3) continue
    const avg = hist.reduce((a, b) => a + b, 0) / hist.length
    if (avg > 0 && r.amount >= avg * 2.0 && r.amount - avg >= 100) {
      const ratio = (r.amount / avg).toFixed(1)
      const uniq = `spike:${r.id}`
      if (!seenAnomalyKeys.has(uniq)) {
        seenAnomalyKeys.add(uniq)
        anomalies.push({
          id: uniq,
          kind: 'spike',
          title: `金额偏高 (${ratio}x 均价)`,
          detail: `${r.company} · 本张 ${formatEur(r.amount)}，历史均价 ${formatEur(avg)}`,
          record: r
        })
      }
    }
  }

  // 3. 周期性月度账单缺失追踪
  let targetMonth = ''
  if (selectedYear !== 'all' && selectedMonth !== 'all') {
    targetMonth = `${selectedYear}-${selectedMonth}`
  } else {
    // 取全部单据中最新的有效月份（或当前筛选年份中的最新月份）
    let latest = ''
    for (const r of spendAll) {
      const ym = getRecordMonth(r, dateBasis)
      if (!/^\d{4}-\d{2}$/.test(ym)) continue
      if (selectedYear !== 'all' && !ym.startsWith(selectedYear)) continue
      if (ym > latest) latest = ym
    }
    targetMonth = latest
  }

  const missingRecurring: MissingRecurringBill[] = []
  if (targetMonth) {
    const windowMonths = new Set(getPreviousMonths(targetMonth, 6))
    const vendorStats = new Map<
      string,
      {
        company: string
        category: string
        monthsInWindow: Set<string>
        seenInTarget: boolean
        amountsInWindow: number[]
        lastSeenMonth: string
      }
    >()

    for (const r of spendAll) {
      if (!r.companyKey) continue
      const ym = getRecordMonth(r, dateBasis)
      if (!/^\d{4}-\d{2}$/.test(ym)) continue

      let st = vendorStats.get(r.companyKey)
      if (!st) {
        st = {
          company: r.company,
          category: r.category || '待分类',
          monthsInWindow: new Set(),
          seenInTarget: false,
          amountsInWindow: [],
          lastSeenMonth: ''
        }
        vendorStats.set(r.companyKey, st)
      }

      if (ym === targetMonth) {
        st.seenInTarget = true
      } else if (windowMonths.has(ym)) {
        st.monthsInWindow.add(ym)
        if (r.amount != null && r.amount > 0) {
          st.amountsInWindow.push(r.amount)
        }
        if (ym > st.lastSeenMonth) {
          st.lastSeenMonth = ym
        }
      }
    }

    for (const [companyKey, st] of vendorStats.entries()) {
      // 前 6 个月中至少有 3 个不同月份都有账单，但目标月份尚未出现
      if (!st.seenInTarget && st.monthsInWindow.size >= 3) {
        const expectedAvg =
          st.amountsInWindow.length > 0
            ? st.amountsInWindow.reduce((a, b) => a + b, 0) / st.amountsInWindow.length
            : 0
        missingRecurring.push({
          companyKey,
          company: st.company,
          category: st.category,
          expectedAvg,
          lastSeenMonth: st.lastSeenMonth,
          activeMonthsInWindow: st.monthsInWindow.size,
          targetMonth
        })
      }
    }

    missingRecurring.sort(
      (a, b) =>
        b.activeMonthsInWindow - a.activeMonthsInWindow ||
        b.expectedAvg - a.expectedAvg
    )
  }

  return {
    targetMonth,
    anomalies: anomalies.slice(0, 50),
    missingRecurring: missingRecurring.slice(0, 20)
  }
}

/**
 * 将当前筛选后的发票汇总与明细导出为双工作表 Excel (.xlsx)。
 */
export function exportAnalyticsExcel(
  records: InvoiceDbRecord[],
  meta: {
    year: string
    month: string
    category: string
    dateBasis: DateBasis
  }
): string {
  const wb = XLSX.utils.book_new()

  // Sheet 1: 分类汇总
  const catMap = new Map<string, { count: number; ttc: number; tva: number }>()
  let grandTtc = 0
  let grandTva = 0

  for (const r of records) {
    const cat = r.category || '待分类'
    const cur = catMap.get(cat) || { count: 0, ttc: 0, tva: 0 }
    const ttc = r.amount ?? 0
    const tva = r.tva ?? 0
    cur.count += 1
    cur.ttc += ttc
    cur.tva += tva
    catMap.set(cat, cur)
    grandTtc += ttc
    grandTva += tva
  }

  const summaryRows: Array<Array<string | number>> = [
    ['所属大类', '单据张数', '含税总额 (TTC)', '税额 (TVA)', '不含税额 (HT)', '支出占比 (%)']
  ]
  const sortedCats = Array.from(catMap.entries()).sort((a, b) => b[1].ttc - a[1].ttc)
  for (const [cat, v] of sortedCats) {
    const pct = grandTtc > 0 ? Number(((v.ttc / grandTtc) * 100).toFixed(2)) : 0
    summaryRows.push([
      cat,
      v.count,
      Number(v.ttc.toFixed(2)),
      Number(v.tva.toFixed(2)),
      Number((v.ttc - v.tva).toFixed(2)),
      pct
    ])
  }
  summaryRows.push([
    '总计',
    records.length,
    Number(grandTtc.toFixed(2)),
    Number(grandTva.toFixed(2)),
    Number((grandTtc - grandTva).toFixed(2)),
    records.length > 0 ? 100 : 0
  ])

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows)
  wsSummary['!cols'] = [
    { wch: 16 },
    { wch: 10 },
    { wch: 16 },
    { wch: 14 },
    { wch: 16 },
    { wch: 14 }
  ]
  XLSX.utils.book_append_sheet(wb, wsSummary, '分类汇总')

  // Sheet 2: 发票明细
  const detailRows: Array<Array<string | number>> = [
    [
      '开票日期',
      '归档月份',
      '供应商',
      '所属大类',
      '发票号',
      '精简用途',
      '含税金额 (TTC)',
      'TVA',
      '不含税 (HT)',
      '币种',
      '备注',
      '文件路径'
    ]
  ]
  for (const r of records) {
    const ttc = r.amount ?? 0
    const tva = r.tva != null ? r.tva : ''
    const ht = r.tva != null ? Number((ttc - r.tva).toFixed(2)) : ''
    detailRows.push([
      r.invoiceDate || '',
      r.archiveMonth || '',
      r.company || '',
      r.category || '待分类',
      r.invoiceNo || '',
      r.purposeShort || '',
      r.amount != null ? Number(r.amount.toFixed(2)) : '',
      tva,
      ht,
      r.currency || 'EUR',
      r.note || '',
      r.path || ''
    ])
  }

  const wsDetail = XLSX.utils.aoa_to_sheet(detailRows)
  wsDetail['!cols'] = [
    { wch: 12 },
    { wch: 10 },
    { wch: 24 },
    { wch: 14 },
    { wch: 20 },
    { wch: 30 },
    { wch: 14 },
    { wch: 11 },
    { wch: 14 },
    { wch: 8 },
    { wch: 20 },
    { wch: 48 }
  ]
  XLSX.utils.book_append_sheet(wb, wsDetail, '发票明细')

  const labelParts = [
    '发票统计',
    meta.year === 'all' ? '全部年份' : `${meta.year}年`,
    meta.month === 'all' ? '' : `${meta.month}月`,
    meta.category === 'all' ? '' : meta.category.replace(/[\/\\:*?"<>|]/g, '_')
  ].filter(Boolean)
  const filename = `${labelParts.join('_')}.xlsx`

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' })
  const blob = new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)

  return filename
}
