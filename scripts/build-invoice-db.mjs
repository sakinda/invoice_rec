#!/usr/bin/env node
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import XLSX from 'xlsx'

const ICLOUD_DIR =
  process.env.ICLOUD_INVOICE_DIR ||
  path.join(os.homedir(), 'Library', 'Mobile Documents', 'com~apple~CloudDocs', '发票')
const DB_FILENAME = 'invoice_db.json'
const DB_PATH = path.join(ICLOUD_DIR, DB_FILENAME)

const CATEGORIES = [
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
]

const DEFAULT_VENDOR_CATEGORY_MAP = {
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

const KEYWORD_RULES = [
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

function isIgnoredName(name) {
  return (
    name === '.DS_Store' ||
    name === 'Thumbs.db' ||
    name === '.Trash' ||
    name === DB_FILENAME ||
    name.startsWith('._') ||
    name.startsWith('~$') ||
    name.endsWith('.icloud') ||
    name.endsWith('.r2tmp')
  )
}

function normalizeCompanyKey(name) {
  return String(name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase()
}

function parseNumber(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null
  if (val === null || val === undefined) return null
  const s = String(val)
    .replace(/[€$£,\s]/g, '')
    .replace(/euros?/gi, '')
    .trim()
  if (!s) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

function extractArchiveMonthFromPath(relPath) {
  const m = relPath.match(/(20\d{2})[-/.年_](\d{1,2})/)
  if (m) {
    const mm = m[2].padStart(2, '0')
    if (Number(mm) >= 1 && Number(mm) <= 12) return `${m[1]}-${mm}`
  }
  const y = relPath.match(/\b(20\d{2})\b/)
  if (y) return `${y[1]}-01`
  return ''
}

function normalizeDate(raw) {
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

function classifyDocType(relPath, filename) {
  const lowerPath = relPath.toLowerCase()
  const lowerName = filename.toLowerCase()

  if (lowerPath.includes('z-rapport') || lowerName.includes('z-rapport')) {
    return 'z_rapport'
  }
  if (
    /\s*-\s*compressed\.pdf$/i.test(filename) ||
    /_compressed\.pdf$/i.test(filename) ||
    /_已压缩\.pdf$/i.test(filename)
  ) {
    return 'compressed_copy'
  }

  // 仅严格规范命名的发票纳入默认财务支出统计：
  // 1) 以 Facture(Richelieu) 等带括号前缀开头；或
  // 2) 以 Facture 开头且结尾明确带有币种后缀（EUROS/EUR/USD 等）。
  // 避免将供应商原始未命名文件（如 Facture 82C0442567.pdf、Facture RT1486...pdf）误判为已规范发票。
  const isBracketedFacture = /^facture\s*\([^)]+\)[\s_]+/i.test(filename)
  const isFactureWithCurrency =
    /^facture[\s_]+/i.test(filename) &&
    /[\s_]-?\d+(?:[.,]\d{1,2})?\s*(?:EUROS?|EUR|USD|CNY|GBP|CHF)\s*\.pdf$/i.test(filename)

  if (isBracketedFacture || isFactureWithCurrency) {
    if (/\bavoir\b|红字|退货冲销|退款单/i.test(filename)) {
      return 'avoir'
    }
    return 'invoice'
  }

  return 'unparsed'
}

/**
 * 解析规范命名 PDF 文件名：
 * 例 1: Facture(Richelieu) La Fourchett 2026-08-11 [fr-I-000724922] 订位 2026-07 672.01 EUROS.pdf
 * 例 2: Facture(Richelieu) ALORSFAN 2020-11 [00000144]  4968.81 EUROS .pdf
 * 例 3: Facture(Richelieu) TOTAL 2020-12 [] Carburant 加油 103.46 EUROS .pdf
 */
function parseStandardFilename(filename) {
  let body = filename.replace(/\.pdf$/i, '').trim()
  body = body.replace(/^facture(\s*\([^)]*\))?[\s_]+/i, '').trim()

  let amount = null
  let currency = 'EUR'
  // 规则 1：带明确币种后缀的金额（前面必须有空白或下划线分隔，防止从发票编号中截断数字）
  const amtWithCurMatch = body.match(
    /(?:^|[\s_])(-?\d+(?:[.,]\d{1,2})?)\s*(EUROS?|EUR|USD|CNY|GBP|CHF)\s*$/i
  )
  // 规则 2：无币种后缀时，仅匹配被空白/下划线分隔且带小数位的金额（如 _25.24 或 26.47），避免把整数编号当成金额
  const amtDecimalOnlyMatch = !amtWithCurMatch
    ? body.match(/(?:^|[\s_])(-?\d+[.,]\d{1,2})\s*$/)
    : null

  const amtMatch = amtWithCurMatch || amtDecimalOnlyMatch
  if (amtMatch && amtMatch.index !== undefined) {
    const numStr = amtMatch[1].replace(',', '.')
    const parsedAmt = Number(numStr)
    if (Number.isFinite(parsedAmt) && Math.abs(parsedAmt) <= 1000000) {
      amount = parsedAmt
      const cur = (amtMatch[2] || 'EUR').toUpperCase()
      currency = cur.startsWith('EUR') ? 'EUR' : cur
      body = body.slice(0, amtMatch.index).trim()
    }
  }

  let invoiceDate = ''
  let invoiceMonth = ''
  let company = ''
  let rest = ''

  const dateMatch = body.match(/\b(20\d{2}[-/.]\d{1,2}(?:[-/.]\d{1,2})?)\b/)
  const shortYearMatch = !dateMatch
    ? body.match(/(?:^|[\s_])(\d{2})[-/.](\d{1,2})[-/.](\d{1,2})(?=\s|_|$)/)
    : null

  if (dateMatch && dateMatch.index !== undefined) {
    const d = normalizeDate(dateMatch[1])
    invoiceDate = d.invoiceDate
    invoiceMonth = d.invoiceMonth
    company = body.slice(0, dateMatch.index).replace(/[_\s]+$/g, '').trim()
    rest = body.slice(dateMatch.index + dateMatch[0].length).trim()
  } else if (shortYearMatch && shortYearMatch.index !== undefined) {
    const yy = Number(shortYearMatch[1])
    const mm = Number(shortYearMatch[2])
    const dd = Number(shortYearMatch[3])
    if (yy >= 18 && yy <= 35 && mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      const yyyy = `20${shortYearMatch[1]}`
      const mmStr = String(mm).padStart(2, '0')
      const ddStr = String(dd).padStart(2, '0')
      invoiceDate = `${yyyy}-${mmStr}-${ddStr}`
      invoiceMonth = `${yyyy}-${mmStr}`
      company = body.slice(0, shortYearMatch.index).replace(/[_\s]+$/g, '').trim()
      rest = body.slice(shortYearMatch.index + shortYearMatch[0].length).trim()
    } else {
      rest = body
    }
  } else {
    rest = body
  }

  let invoiceNo = ''
  const bracketMatch = rest.match(/\[([^\]]*)\]/)
  if (bracketMatch && bracketMatch.index !== undefined) {
    invoiceNo = bracketMatch[1].trim()
    const before = rest.slice(0, bracketMatch.index).trim()
    const after = rest.slice(bracketMatch.index + bracketMatch[0].length).trim()
    if (!company && before) company = before
    rest = [company ? before : '', after].filter(Boolean).join(' ').trim()
  }

  const purposeShort = rest.replace(/^[_-\s]+|[_-\s]+$/g, '').trim()

  return {
    company,
    invoiceDate,
    invoiceMonth,
    invoiceNo,
    purposeShort,
    amount,
    currency
  }
}

function indexExcelFiles(xlsxPaths) {
  const byFilename = new Map()
  let parsedCount = 0

  for (const fullPath of xlsxPaths) {
    try {
      const stat = fs.statSync(fullPath)
      // 跳过 iCloud 仅云端占位文件，避免阻塞触发大量下载
      if (stat.size > 0 && stat.blocks === 0) continue

      const wb = XLSX.readFile(fullPath)
      const sheetName = wb.SheetNames[0]
      if (!sheetName) continue
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: '' })
      if (!Array.isArray(rows) || rows.length < 2) continue

      parsedCount++
      for (let i = 1; i < rows.length; i++) {
        const r = rows[i]
        if (!Array.isArray(r) || r.length < 5) continue
        // 标准 8/9 列格式：0分类, 1公司, 2日期, 3发票号&简称, 4总金额, 5货币, 6TVA, 7PDF文件名, 8完整用途
        const col8 = String(r[7] || '').trim()
        if (!col8 || !/\.pdf$/i.test(col8)) continue

        const key = col8.toLowerCase()
        const d = normalizeDate(r[2])
        const col4 = String(r[3] || '').trim()
        const [invNoPart, shortPart] = col4.includes('&')
          ? col4.split('&').map(s => s.trim())
          : ['', col4]

        const curRaw = String(r[5] || 'EUR').trim().toUpperCase()
        const entry = {
          company: String(r[1] || '').trim(),
          invoiceDate: d.invoiceDate,
          invoiceMonth: d.invoiceMonth,
          invoiceNo: invNoPart.replace(/^\[+|\]+$/g, '').trim(),
          purposeShort: shortPart || '',
          purposeFull: String(r[8] || '').trim(),
          amount: parseNumber(r[4]),
          tva: parseNumber(r[6]),
          currency: curRaw.startsWith('EUR') ? 'EUR' : (curRaw || 'EUR')
        }
        // 后出现或字段更全的覆盖
        if (!byFilename.has(key) || (entry.tva !== null && byFilename.get(key).tva === null)) {
          byFilename.set(key, entry)
        }
      }
    } catch {
      // 跳过非标准或损坏 Excel
    }
  }

  return { byFilename, parsedCount }
}

function autoCategorize(rec, vendorMap) {
  if (rec.docType !== 'invoice' && rec.docType !== 'avoir') {
    return { category: '待分类', categorySource: 'auto' }
  }

  if (rec.companyKey && vendorMap[rec.companyKey]) {
    return { category: vendorMap[rec.companyKey], categorySource: 'vendor_rule' }
  }

  const text = `${rec.company} ${rec.purposeShort} ${rec.purposeFull} ${rec.folder}`.trim()
  for (const rule of KEYWORD_RULES) {
    if (rule.regex.test(text)) {
      return { category: rule.category, categorySource: 'keyword' }
    }
  }

  return { category: '待分类', categorySource: 'auto' }
}

function makeRecordId(relPath) {
  return crypto.createHash('sha1').update(relPath).digest('hex').slice(0, 16)
}

function loadExistingDb() {
  try {
    if (!fs.existsSync(DB_PATH)) return null
    const raw = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'))
    if (raw && Array.isArray(raw.records)) return raw
  } catch {
    // ignore
  }
  return null
}

function main() {
  if (!fs.existsSync(ICLOUD_DIR)) {
    console.error(`错误: 未找到 iCloud 发票目录: ${ICLOUD_DIR}`)
    process.exit(1)
  }

  const existingDb = loadExistingDb()
  const existingByPath = new Map()
  if (existingDb) {
    for (const r of existingDb.records) {
      if (r && r.path) existingByPath.set(r.path, r)
    }
  }

  const vendorCategoryMap = {
    ...DEFAULT_VENDOR_CATEGORY_MAP,
    ...((existingDb && existingDb.vendorCategoryMap) || {})
  }
  const vendorAliasMap = {
    ...((existingDb && existingDb.vendorAliasMap) || {})
  }

  const pdfEntries = []
  const xlsxPaths = []

  function walk(dir, relPrefix) {
    const entries = fs.readdirSync(dir, { withFileTypes: true })
    for (const entry of entries) {
      if (isIgnoredName(entry.name)) continue
      const fullPath = path.join(dir, entry.name)
      const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        walk(fullPath, relPath)
      } else if (entry.isFile()) {
        const lower = entry.name.toLowerCase()
        if (lower.endsWith('.pdf')) {
          const stat = fs.statSync(fullPath)
          pdfEntries.push({
            relPath,
            filename: entry.name,
            folder: relPrefix || '',
            fileSize: stat.size,
            lastModified: stat.mtime.toISOString()
          })
        } else if (lower.endsWith('.xlsx')) {
          xlsxPaths.push(fullPath)
        }
      }
    }
  }

  walk(ICLOUD_DIR, '')
  const { byFilename: excelIndex, parsedCount: parsedExcelCount } = indexExcelFiles(xlsxPaths)

  const now = Date.now()
  const records = []
  const stats = {
    totalPdfs: pdfEntries.length,
    invoice: 0,
    avoir: 0,
    z_rapport: 0,
    compressed_copy: 0,
    unparsed: 0,
    excelEnriched: 0,
    categorized: 0
  }

  for (const item of pdfEntries) {
    const docType = classifyDocType(item.relPath, item.filename)
    stats[docType]++

    const archiveMonth = extractArchiveMonthFromPath(item.folder || item.relPath)
    const fromName =
      docType === 'invoice' || docType === 'avoir' ? parseStandardFilename(item.filename) : null
    const fromExcel = excelIndex.get(item.filename.toLowerCase()) || null
    if (fromExcel) stats.excelEnriched++

    const prev = existingByPath.get(item.relPath)
    const rawCompany =
      (fromExcel && fromExcel.company) ||
      (fromName && fromName.company) ||
      (prev && prev.company) ||
      ''
    const rawCompanyKey = normalizeCompanyKey(rawCompany)
    const aliasedCompany =
      rawCompanyKey && vendorAliasMap[rawCompanyKey] ? String(vendorAliasMap[rawCompanyKey]).trim() : rawCompany
    const company = aliasedCompany || rawCompany
    const companyKey = normalizeCompanyKey(company)
    const invoiceDate = (fromExcel && fromExcel.invoiceDate) || (fromName && fromName.invoiceDate) || ''
    const invoiceMonth =
      (fromExcel && fromExcel.invoiceMonth) || (fromName && fromName.invoiceMonth) || ''
    const invoiceNo = (fromExcel && fromExcel.invoiceNo) || (fromName && fromName.invoiceNo) || ''
    const purposeShort =
      (fromExcel && fromExcel.purposeShort) || (fromName && fromName.purposeShort) || ''
    const purposeFull = (fromExcel && fromExcel.purposeFull) || ''
    const currency = (fromExcel && fromExcel.currency) || (fromName && fromName.currency) || 'EUR'

    let amount =
      fromExcel && fromExcel.amount !== null
        ? fromExcel.amount
        : fromName && fromName.amount !== null
          ? fromName.amount
          : null
    let tva = fromExcel && fromExcel.tva !== null ? fromExcel.tva : null

    // Avoir 红字冲销单自动以负数存储抵扣
    if (docType === 'avoir') {
      if (amount !== null) amount = -Math.abs(amount)
      if (tva !== null) tva = -Math.abs(tva)
    }

    const draft = {
      id: (prev && prev.id) || makeRecordId(item.relPath),
      path: item.relPath,
      filename: item.filename,
      folder: item.folder,
      docType,
      company,
      companyKey,
      invoiceDate,
      invoiceMonth,
      archiveMonth,
      invoiceNo,
      purposeShort,
      purposeFull,
      amount,
      tva,
      currency,
      category: '待分类',
      categorySource: 'auto',
      note: (prev && prev.note) || '',
      fileSize: item.fileSize,
      lastModified: item.lastModified,
      dataSource: fromExcel ? (fromName ? 'excel+filename' : 'excel') : fromName ? 'filename' : 'file_only',
      updatedAt: now
    }

    if (prev && prev.categorySource === 'manual' && prev.category) {
      draft.category = prev.category
      draft.categorySource = 'manual'
    } else {
      const cat = autoCategorize(draft, vendorCategoryMap)
      draft.category = cat.category
      draft.categorySource = cat.categorySource
    }

    if ((docType === 'invoice' || docType === 'avoir') && draft.category !== '待分类') {
      stats.categorized++
    }

    records.push(draft)
  }

  records.sort((a, b) => {
    const da = a.invoiceDate || a.archiveMonth || ''
    const db = b.invoiceDate || b.archiveMonth || ''
    if (db !== da) return db.localeCompare(da)
    return a.path.localeCompare(b.path, 'zh-CN', { numeric: true })
  })

  const dbPayload = {
    version: 1,
    updatedAt: now,
    categories: CATEGORIES,
    vendorCategoryMap,
    vendorAliasMap,
    records
  }

  const tmpPath = `${DB_PATH}.r2tmp`
  fs.writeFileSync(tmpPath, JSON.stringify(dbPayload, null, 2), 'utf8')
  fs.renameSync(tmpPath, DB_PATH)

  const dbSizeKb = (fs.statSync(DB_PATH).size / 1024).toFixed(1)
  const billableTotal = stats.invoice + stats.avoir
  console.log(`✅ 已生成 ${DB_PATH} (${dbSizeKb} KB)`)
  console.log(
    `   扫描 PDF: ${stats.totalPdfs} | 规范发票(invoice): ${stats.invoice} | 冲销单(avoir): ${stats.avoir} | 日报(z_rapport): ${stats.z_rapport} | 压缩副本: ${stats.compressed_copy} | 未规范命名: ${stats.unparsed}`
  )
  console.log(
    `   本地 Excel 解析: ${parsedExcelCount}/${xlsxPaths.length} 份 (精确补全 ${stats.excelEnriched} 条记录) | 已自动归类: ${stats.categorized}/${billableTotal} 条`
  )
}

main()
