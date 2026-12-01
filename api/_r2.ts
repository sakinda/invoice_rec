import crypto from 'node:crypto'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { S3Client } from '@aws-sdk/client-s3'

export type R2Config = {
  accountId: string
  accessKeyId: string
  secretAccessKey: string
  bucketName: string
  dashboardPassword: string
}

let cachedClient: S3Client | null = null
let cachedAccountId = ''

export function getR2Config(): { ok: true; config: R2Config } | { ok: false; missing: string[] } {
  const required = {
    R2_ACCOUNT_ID: process.env.R2_ACCOUNT_ID?.trim() || '',
    R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID?.trim() || '',
    R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY?.trim() || '',
    R2_BUCKET_NAME: process.env.R2_BUCKET_NAME?.trim() || '',
    DASHBOARD_PASSWORD: process.env.DASHBOARD_PASSWORD?.trim() || ''
  }

  const missing = Object.entries(required)
    .filter(([, v]) => !v)
    .map(([k]) => k)

  if (missing.length > 0) {
    return { ok: false, missing }
  }

  return {
    ok: true,
    config: {
      accountId: required.R2_ACCOUNT_ID,
      accessKeyId: required.R2_ACCESS_KEY_ID,
      secretAccessKey: required.R2_SECRET_ACCESS_KEY,
      bucketName: required.R2_BUCKET_NAME,
      dashboardPassword: required.DASHBOARD_PASSWORD
    }
  }
}

export function getR2Client(config: R2Config): S3Client {
  if (cachedClient && cachedAccountId === config.accountId) {
    return cachedClient
  }
  cachedClient = new S3Client({
    region: 'auto',
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey
    }
  })
  cachedAccountId = config.accountId
  return cachedClient
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

export function verifyDashboardAuth(req: VercelRequest, res: VercelResponse): R2Config | null {
  const cfgResult = getR2Config()
  if (!cfgResult.ok) {
    res.status(503).json({
      error: `服务端尚未完成 R2 环境变量配置，缺少: ${cfgResult.missing.join(', ')}`,
      code: 'R2_NOT_CONFIGURED'
    })
    return null
  }

  const rawHeader = req.headers['x-dashboard-password']
  const headerVal = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader || ''
  let provided = ''
  try {
    provided = decodeURIComponent(headerVal).trim()
  } catch {
    provided = headerVal.trim()
  }

  if (!provided || !safeEqual(provided, cfgResult.config.dashboardPassword)) {
    res.status(401).json({
      error: '访问密码错误或未授权',
      code: 'UNAUTHORIZED'
    })
    return null
  }

  return cfgResult.config
}

export function isIgnoredObjectKey(key: string): boolean {
  if (!key || key.endsWith('/')) return true
  const segments = key.split('/').filter(Boolean)
  if (segments.length === 0) return true

  for (const seg of segments) {
    if (
      seg === '.DS_Store' ||
      seg === 'Thumbs.db' ||
      seg === '.Trash' ||
      seg.startsWith('._') ||
      seg.endsWith('.icloud')
    ) {
      return true
    }
  }
  return false
}

export function guessContentType(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() || ''
  switch (ext) {
    case 'pdf':
      return 'application/pdf'
    case 'png':
      return 'image/png'
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'webp':
      return 'image/webp'
    case 'gif':
      return 'image/gif'
    case 'svg':
      return 'image/svg+xml'
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    case 'xls':
      return 'application/vnd.ms-excel'
    case 'csv':
      return 'text/csv; charset=utf-8'
    case 'txt':
      return 'text/plain; charset=utf-8'
    case 'json':
      return 'application/json; charset=utf-8'
    default:
      return 'application/octet-stream'
  }
}
