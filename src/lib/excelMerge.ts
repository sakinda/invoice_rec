import * as XLSX from 'xlsx'

export type ExcelCellValue = string | number | boolean | null | undefined
export type ExcelRow = ExcelCellValue[]

export type MergeExcelOptions = {
  deduplicate?: boolean
  sortByDateAsc?: boolean
}

export type MergeExcelResult = {
  header: ExcelRow
  rows: ExcelRow[]
  totalInputRows: number
  duplicateSkipped: number
  blob: Blob
}

export const DEFAULT_INVOICE_EXCEL_HEADER: string[] = [
  '项目分类',
  '公司名称',
  '发票日期',
  '发票号&用途(精简)',
  '总金额',
  '货币单位',
  'TVA 金额',
  'PDF文件名',
  '用途(完整版)'
]

function normalizeCell(v: ExcelCellValue): string {
  if (v === null || v === undefined) return ''
  return String(v).trim()
}

function isEmptyRow(row: ExcelRow): boolean {
  return !row || row.every(cell => normalizeCell(cell) === '')
}

function isSameRow(a: ExcelRow, b: ExcelRow): boolean {
  const len = Math.max(a.length, b.length)
  for (let i = 0; i < len; i++) {
    if (normalizeCell(a[i]) !== normalizeCell(b[i])) return false
  }
  return true
}

function makeDedupeKey(row: ExcelRow): string {
  // 优先使用第 8 列（索引 7：PDF文件名）作为唯一发票标识；若为空则退回整行内容比对
  const col8 = normalizeCell(row[7])
  if (col8) {
    return `col8:${col8.toLowerCase()}`
  }
  return `row:${row.map(normalizeCell).join('\u0001').toLowerCase()}`
}

function extractDateSortKey(row: ExcelRow): string {
  // 第 3 列（索引 2）为发票日期 YYYY-MM-DD
  const raw = normalizeCell(row[2])
  const m = raw.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (m) {
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  }
  return raw || '9999-99-99'
}

/**
 * 解析单个 .xlsx/.xls 二进制内容，返回 { header, dataRows }
 */
export function parseExcelBuffer(buffer: ArrayBuffer): { header: ExcelRow; dataRows: ExcelRow[] } {
  const wb = XLSX.read(buffer, { type: 'array' })
  const firstSheetName = wb.SheetNames[0]
  if (!firstSheetName) {
    return { header: [...DEFAULT_INVOICE_EXCEL_HEADER], dataRows: [] }
  }
  const sheet = wb.Sheets[firstSheetName]
  const rawRows = XLSX.utils.sheet_to_json<ExcelRow>(sheet, {
    header: 1,
    defval: ''
  })

  const nonEmpty = rawRows.filter(r => !isEmptyRow(r))
  if (nonEmpty.length === 0) {
    return { header: [...DEFAULT_INVOICE_EXCEL_HEADER], dataRows: [] }
  }

  const header = nonEmpty[0]
  const dataRows = nonEmpty.slice(1)
  return { header, dataRows }
}

/**
 * 将一组表数据（每项含 header 与 dataRows）合并成单个 Excel Blob
 */
export function mergeExcelTables(
  tables: Array<{ header?: ExcelRow; dataRows: ExcelRow[] }>,
  options: MergeExcelOptions = {}
): MergeExcelResult {
  const { deduplicate = true, sortByDateAsc = false } = options

  let finalHeader: ExcelRow = [...DEFAULT_INVOICE_EXCEL_HEADER]
  for (const t of tables) {
    if (t.header && !isEmptyRow(t.header)) {
      finalHeader = t.header
      break
    }
  }

  const mergedRows: ExcelRow[] = []
  const seenKeys = new Set<string>()
  let totalInputRows = 0
  let duplicateSkipped = 0

  for (const t of tables) {
    for (const row of t.dataRows) {
      if (isEmptyRow(row)) continue
      // 自动跳过混入数据区的重复标题行
      if (isSameRow(row, finalHeader)) continue

      totalInputRows++
      if (deduplicate) {
        const key = makeDedupeKey(row)
        if (seenKeys.has(key)) {
          duplicateSkipped++
          continue
        }
        seenKeys.add(key)
      }
      mergedRows.push(row)
    }
  }

  if (sortByDateAsc) {
    mergedRows.sort((a, b) => extractDateSortKey(a).localeCompare(extractDateSortKey(b)))
  }

  const ws = XLSX.utils.aoa_to_sheet([finalHeader, ...mergedRows])
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Invoices')
  const bytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array' })
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  })

  return {
    header: finalHeader,
    rows: mergedRows,
    totalInputRows,
    duplicateSkipped,
    blob
  }
}

/**
 * 合并多个 .xlsx 二进制文件（来自本地 File 或 R2 下载的 ArrayBuffer）
 */
export function mergeExcelBuffers(
  buffers: ArrayBuffer[],
  options: MergeExcelOptions = {}
): MergeExcelResult {
  const tables = buffers.map(buf => parseExcelBuffer(buf))
  return mergeExcelTables(tables, options)
}

/**
 * 将新一批数据行追加到已有的 Excel 二进制内容中
 */
export function appendRowsToExcelBuffer(
  existingBuffer: ArrayBuffer,
  newRows: ExcelRow[],
  options: MergeExcelOptions = {}
): MergeExcelResult {
  const existing = parseExcelBuffer(existingBuffer)
  return mergeExcelTables(
    [
      { header: existing.header, dataRows: existing.dataRows },
      { header: DEFAULT_INVOICE_EXCEL_HEADER, dataRows: newRows }
    ],
    options
  )
}
