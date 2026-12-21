import {
  DashboardApiError,
  fetchInvoiceFileUrl,
  requestUploadUrls,
  uploadBlobToR2
} from './dashboard'
import type { SplitInvoice } from './types'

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
  /** 供应商别名映射：normalizedAliasKey -> 标准显示名称（持久化沉淀） */
  vendorAliasMap?: Record<string, string>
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

const DEFAULT_VENDOR_CATEGORY_MAP: Record<string, string> = {
  'EUROPE CHINA': '食品食材',
  'XIONG HAI': '食品食材',
  'TANG FRERES': '食品食材',
  'PARIS STORE': '食品食材',
  'LA FOURCHETTE': '平台与营销',
  'LA FOURCHETT': '平台与营销',
  THEFORK: '平台与营销',
  UBEREATS: '平台与营销',
  'UBER EATS': '平台与营销',
  DELIVEROO: '平台与营销',
  META: '平台与营销',
  EDF: '固定开支',
  'EDF ENTREPRISES': '固定开支',
  ENGIE: '固定开支',
  ORANGE: '固定开支',
  SFR: '固定开支',
  FREE: '固定开支',
  BOUYGUES: '固定开支',
  URSSAF: '税务/社保',
  'LA POSTE': '专业服务',
  TOTAL: '杂货耗材'
}

const KEYWORD_RULES: Array<{ category: string; regex: RegExp }> = [
  { category: '税务/社保', regex: /(urssaf|impot|impôt|cfe|taxe|税务|社保|个税|企业税|缴税)/i },
  { category: '员工工资/福利', regex: /(salaire|paie|mutuelle|工资|薪酬|社保福利|员工|制服|培训)/i },
  { category: '平台与营销', regex: /(ubereats|uber\s*eats|deliveroo|justeat|hungry\s*panda|fantuan|thefork|fourchett|meta\s|facebook|instagram|google\s*ads|订位|佣金|抽佣|广告|推广|营销)/i },
  { category: '酒类采购', regex: /(啤酒|红酒|白酒|黄酒|清酒|烈酒|香槟|酒订货|bi[èe]re|vin\b|alcool|whisky|sak[ée]|tsingtao|青岛)/i },
  { category: '饮料采购', regex: /(饮料|饮品|可乐|雪碧|汽水|矿泉水|苏打水|茶饮|果汁|咖啡|王老吉|boisson|coca|perrier|evian|caf[ée]|th[ée])/i },
  { category: '食品食材', regex: /(食品|食材|生鲜|肉类|海鲜|蔬菜|水果|米面|食用油|调料|调味|干货|豆腐|面条|餐饮原料|aliment|viande|l[ée]gume|poisson|riz|nouille)/i },
  { category: '设备与装修', regex: /(设备|装修|电器|微波炉|冰箱|冷柜|灶具|油烟机|空调|显示器|打印机|电脑|收银机|维修|保养|厨具|boulanger|darty|leroy\s*merlin|castorama|ikea|travaux|r[ée]paration|mat[ée]riel)/i },
  { category: '固定开支', regex: /(房租|租金|物业|水费|电费|燃气|煤气|网费|网络|通讯|话费|保险|loyer|edf|engie|eau\b|gaz\b|assurance|t[ée]l[ée]com|internet|fibre)/i },
  { category: '专业服务', regex: /(会计|审计|律师|法务|公证|咨询|软件|订阅|年检|消杀|灭虫|邮寄|快递|comptable|avocat|abonnement|logiciel|poste|d[ée]ratisation|hygi[èe]ne)/i },
  { category: '杂货耗材', regex: /(杂货|耗材|打包盒|餐盒|纸巾|清洁|洗洁精|垃圾袋|一次性|餐具|办公用品|加油|carburant|emballage|nettoyage|hygiene|fourniture|essuie)/i }
]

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

export function normalizeCompanyKey(name: string): string {
  return String(name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase()
}

export function resolveVendorAlias(
  company: string,
  aliasMap?: Record<string, string>
): { company: string; companyKey: string } {
  const trimmed = String(company || '').trim()
  const key = normalizeCompanyKey(trimmed)
  if (!key || !aliasMap) return { company: trimmed, companyKey: key }
  const mapped = aliasMap[key]
  if (mapped && mapped.trim()) {
    const canonical = mapped.trim()
    return { company: canonical, companyKey: normalizeCompanyKey(canonical) }
  }
  return { company: trimmed, companyKey: key }
}

/**
 * 将多个别名供应商合并为一个标准供应商名称，写入 vendorAliasMap 并同步刷新全库历史记录。
 */
export function applyVendorMergeInDb(
  db: InvoiceDbFile,
  canonicalName: string,
  aliasKeys: string[]
): { updatedRecords: number; addedRules: number } {
  const canonical = canonicalName.trim()
  const canonicalKey = normalizeCompanyKey(canonical)
  if (!canonical || !canonicalKey) return { updatedRecords: 0, addedRules: 0 }

  if (!db.vendorAliasMap || typeof db.vendorAliasMap !== 'object') {
    db.vendorAliasMap = {}
  }

  const normalizedAliases = new Set<string>()
  for (const raw of aliasKeys) {
    const k = normalizeCompanyKey(raw)
    if (k && k !== canonicalKey) {
      normalizedAliases.add(k)
    }
  }

  // 把原先指向这些别名的旧规则也链式改指向新的标准名，避免多跳映射
  for (const [k, target] of Object.entries(db.vendorAliasMap)) {
    const targetKey = normalizeCompanyKey(target)
    if (normalizedAliases.has(targetKey) || targetKey === canonicalKey) {
      db.vendorAliasMap[k] = canonical
    }
  }

  let addedRules = 0
  for (const aliasKey of normalizedAliases) {
    if (db.vendorAliasMap[aliasKey] !== canonical) {
      db.vendorAliasMap[aliasKey] = canonical
      addedRules++
    }
  }

  // 若标准名本身已绑定分类规则，顺带为合并后仍为待分类的记录自动套用
  const canonicalCat = db.vendorCategoryMap?.[canonicalKey]
  const now = Date.now()
  let updatedRecords = 0

  for (const r of db.records) {
    const rKey = normalizeCompanyKey(r.companyKey || r.company)
    if (normalizedAliases.has(rKey) || (rKey === canonicalKey && r.company !== canonical)) {
      r.company = canonical
      r.companyKey = canonicalKey
      if (canonicalCat && r.category === '待分类') {
        r.category = canonicalCat
        r.categorySource = 'vendor_map'
      }
      r.updatedAt = now
      updatedRecords++
    }
  }

  return { updatedRecords, addedRules }
}

function parseAmountNumber(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null
  if (raw == null) return null
  const s = String(raw)
    .replace(/[€$£\s]/g, '')
    .replace(/euros?/gi, '')
    .replace(/,(\d{2})$/, '.$1')
    .replace(/,/g, '')
    .trim()
  if (!s) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

function extractArchiveMonthFromPath(relPath: string): string {
  const m = relPath.match(/(20\d{2})[-/.年_](\d{1,2})/)
  if (m) {
    const mm = m[2].padStart(2, '0')
    if (Number(mm) >= 1 && Number(mm) <= 12) return `${m[1]}-${mm}`
  }
  const y = relPath.match(/\b(20\d{2})\b/)
  if (y) return `${y[1]}-01`
  return ''
}

function normalizeDateStr(raw: string): { invoiceDate: string; invoiceMonth: string } {
  const s = String(raw || '').trim()
  if (!s) return { invoiceDate: '', invoiceMonth: '' }
  const full = s.match(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (full) {
    const mm = full[2].padStart(2, '0')
    const dd = full[3].padStart(2, '0')
    return { invoiceDate: `${full[1]}-${mm}-${dd}`, invoiceMonth: `${full[1]}-${mm}` }
  }
  const ym = s.match(/(20\d{2})[-/.](\d{1,2})/)
  if (ym) {
    const mm = ym[2].padStart(2, '0')
    return { invoiceDate: `${ym[1]}-${mm}`, invoiceMonth: `${ym[1]}-${mm}` }
  }
  return { invoiceDate: '', invoiceMonth: '' }
}

/** 浏览器端轻量确定性 ID（与路径一一对应） */
function hashPathId(path: string): string {
  let h1 = 0xdeadbeef ^ path.length
  let h2 = 0x41c6ce57 ^ path.length
  for (let i = 0; i < path.length; i++) {
    const ch = path.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')
}

function inferCategory(
  companyKey: string,
  textForMatch: string,
  vendorCategoryMap: Record<string, string>
): { category: string; categorySource: InvoiceDbRecord['categorySource'] } {
  if (companyKey) {
    if (vendorCategoryMap[companyKey]) {
      return { category: vendorCategoryMap[companyKey], categorySource: 'vendor_map' }
    }
    for (const [k, cat] of Object.entries(vendorCategoryMap)) {
      if (k.length >= 3 && companyKey.includes(k)) {
        return { category: cat, categorySource: 'vendor_map' }
      }
    }
    if (DEFAULT_VENDOR_CATEGORY_MAP[companyKey]) {
      return { category: DEFAULT_VENDOR_CATEGORY_MAP[companyKey], categorySource: 'vendor_map' }
    }
    for (const [k, cat] of Object.entries(DEFAULT_VENDOR_CATEGORY_MAP)) {
      if (k.length >= 3 && companyKey.includes(k)) {
        return { category: cat, categorySource: 'vendor_map' }
      }
    }
  }

  for (const rule of KEYWORD_RULES) {
    if (rule.regex.test(textForMatch)) {
      return { category: rule.category, categorySource: 'keyword' }
    }
  }

  return { category: '待分类', categorySource: 'default' }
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
  if (!data.vendorAliasMap || typeof data.vendorAliasMap !== 'object') {
    data.vendorAliasMap = {}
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

export type UpsertInvoiceEntry = {
  key: string
  invoice: SplitInvoice
}

/**
 * 在 AI 识别并保存 PDF 至 R2 后，实时将新识别的发票记录增量合并写入 invoice_db.json。
 * - 若同一路径已存在且此前由人工改过分类，保留人工分类与备注；
 * - 若为新发票，自动按 vendorCategoryMap 与关键词规则预归类。
 */
export async function upsertInvoicesToDb(
  password: string,
  entries: UpsertInvoiceEntry[]
): Promise<{ inserted: number; updated: number }> {
  if (entries.length === 0) return { inserted: 0, updated: 0 }

  let db = await fetchInvoiceDb(password)
  if (!db) {
    db = {
      version: 1,
      updatedAt: new Date().toISOString(),
      categories: [...INVOICE_CATEGORIES],
      vendorCategoryMap: { ...DEFAULT_VENDOR_CATEGORY_MAP },
      vendorAliasMap: {},
      records: []
    }
  }

  const indexByPath = new Map<string, number>()
  db.records.forEach((r, i) => indexByPath.set(r.path, i))

  let inserted = 0
  let updated = 0
  const now = Date.now()
  const nowIso = new Date(now).toISOString()

  for (const { key, invoice } of entries) {
    const ext = invoice.extract
    if (!ext) continue

    const parts = key.split('/').filter(Boolean)
    const filename = parts[parts.length - 1] || key
    const folder = parts.length > 1 ? parts.slice(0, -1).join('/') : ''
    const { invoiceDate, invoiceMonth } = normalizeDateStr(ext.date)
    const archiveMonth = extractArchiveMonthFromPath(key) || invoiceMonth

    const rawCompany = String(ext.company_name || '').trim()
    const { company, companyKey } = resolveVendorAlias(rawCompany, db.vendorAliasMap)
    const purposeShort = String(ext.purpose_short || '').trim()
    const purposeFull = String(ext.purpose || '').trim()

    let amount = parseAmountNumber(ext.total_amount)
    const tva = parseAmountNumber(ext.tva)

    const isAvoir =
      /\bavoir\b|红字|退货冲销|退款单/i.test(`${filename} ${purposeShort} ${purposeFull}`) ||
      (amount != null && amount < 0)
    const docType: InvoiceDocType = isAvoir ? 'avoir' : 'invoice'
    if (isAvoir && amount != null && amount > 0) {
      amount = -amount
    }

    const existingIdx = indexByPath.get(key)
    const existing = existingIdx !== undefined ? db.records[existingIdx] : undefined

    let category: string
    let categorySource: InvoiceDbRecord['categorySource']
    let note = ''

    if (existing && existing.categorySource === 'manual') {
      category = existing.category
      categorySource = 'manual'
      note = existing.note || ''
    } else {
      const inferred = inferCategory(
        companyKey,
        `${company} ${purposeShort} ${purposeFull} ${filename}`,
        db.vendorCategoryMap
      )
      category = inferred.category
      categorySource = inferred.categorySource
      note = existing?.note || ''
    }

    const record: InvoiceDbRecord = {
      id: existing?.id || hashPathId(key),
      path: key,
      filename,
      folder,
      docType,
      company,
      companyKey,
      invoiceDate,
      invoiceMonth,
      archiveMonth,
      invoiceNo: String(ext.invoice_no || '').trim(),
      purposeShort,
      purposeFull,
      amount,
      tva,
      currency: String(ext.currency || 'EUR').trim().toUpperCase() || 'EUR',
      category,
      categorySource,
      note,
      fileSize: invoice.pdfBlob?.size ?? existing?.fileSize ?? 0,
      lastModified: nowIso,
      dataSource: 'gemini',
      updatedAt: now
    }

    if (existingIdx !== undefined) {
      db.records[existingIdx] = record
      updated++
    } else {
      db.records.push(record)
      indexByPath.set(key, db.records.length - 1)
      inserted++
    }
  }

  await saveInvoiceDb(password, db)
  return { inserted, updated }
}
