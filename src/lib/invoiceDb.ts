import {
  DashboardApiError,
  fetchInvoiceFileUrl,
  requestUploadUrls,
  uploadBlobToR2
} from './dashboard'

export const INVOICE_DB_KEY = 'invoice_db.json'

export const INVOICE_CATEGORIES = [
  '食品食材',
  '酒类采购',
  '饮料采购',
  '杂货耗材',
  '固定开支',
  '设备与装修',
  '平台与营销',
  '专业服务',
  '员工工资/福利',
  '税务/社保',
  '待分类'
] as const

export type InvoiceCategory = (typeof INVOICE_CATEGORIES)[number] | string

export type InvoiceDocType =
  | 'invoice'
  | 'avoir'
  | 'z_rapport'
  | 'compressed_copy'
  | 'unparsed'

export type InvoiceDbRecord = {
  id: string
  path: string
  filename: string
  folder: string
  docType: InvoiceDocType

  company: string
  companyKey: string
  invoiceDate: string
  invoiceMonth: string
  archiveMonth: string
  invoiceNo: string
  purposeShort: string
  purposeFull: string

  amount: number | null
  tva: number | null
  currency: string

  category: InvoiceCategory
  categorySource: 'manual' | 'vendor_map' | 'keyword' | 'ai' | 'default'
  note: string

  fileSize: number
  lastModified: string
  dataSource: 'gemini' | 'excel+filename' | 'filename'
  updatedAt: number
}

export type InvoiceDbFile = {
  version: number
  updatedAt: string
  categories: string[]
  vendorCategoryMap: Record<string, string>
  stats?: {
    totalFiles: number
    invoiceCount: number
    avoirCount: number
    zRapportCount: number
    compressedCount: number
    unparsedCount: number
    excelEnrichedCount?: number
    categorizedCount?: number
  }
  records: InvoiceDbRecord[]
}

export type DateBasis = 'invoice' | 'archive'

export function isSpendDocType(docType: InvoiceDocType): boolean {
  return docType === 'invoice' || docType === 'avoir'
}

export function getRecordMonth(record: InvoiceDbRecord, basis: DateBasis): string {
  if (basis === 'archive') {
    return record.archiveMonth || record.invoiceMonth || ''
  }
  return record.invoiceMonth || record.archiveMonth || ''
}

export function getRecordYear(record: InvoiceDbRecord, basis: DateBasis): string {
  const ym = getRecordMonth(record, basis)
  return ym.length >= 4 ? ym.slice(0, 4) : ''
}

export function formatEur(amount: number | null | undefined, showZero = true): string {
  if (amount == null || Number.isNaN(amount)) return showZero ? '€0.00' : '—'
  const sign = amount < 0 ? '-' : ''
  const abs = Math.abs(amount)
  return `${sign}€${abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`
}

/**
 * 从 Cloudflare R2 读取 invoice_db.json。
 * 若 R2 尚未同步该文件（返回 404），则返回 null 供界面显示引导提示。
 */
export async function fetchInvoiceDb(password: string): Promise<InvoiceDbFile | null> {
  const { url } = await fetchInvoiceFileUrl(password, INVOICE_DB_KEY, false)
  const resp = await fetch(url, {
    method: 'GET',
    cache: 'no-store'
  })

  if (resp.status === 404) {
    return null
  }
  if (!resp.ok) {
    throw new DashboardApiError(
      `读取发票数据库失败 (${resp.status})`,
      resp.status
    )
  }

  const data = (await resp.json()) as InvoiceDbFile
  if (!data || !Array.isArray(data.records)) {
    throw new Error('invoice_db.json 格式无效')
  }

  if (!data.vendorCategoryMap || typeof data.vendorCategoryMap !== 'object') {
    data.vendorCategoryMap = {}
  }

  return data
}

/**
 * 将更新后的 invoice_db.json 直接写回 Cloudflare R2（Mac 双向同步脚本会自动回写至 iCloud）。
 */
export async function saveInvoiceDb(password: string, db: InvoiceDbFile): Promise<void> {
  const payload: InvoiceDbFile = {
    ...db,
    updatedAt: new Date().toISOString()
  }

  const contentType = 'application/json; charset=utf-8'
  const urls = await requestUploadUrls(password, [
    { key: INVOICE_DB_KEY, contentType }
  ])
  const presigned = urls[0]
  if (!presigned?.url) {
    throw new Error('未能获取数据库上传链接')
  }

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: contentType })
  await uploadBlobToR2(presigned.url, blob, presigned.contentType || contentType)
}
