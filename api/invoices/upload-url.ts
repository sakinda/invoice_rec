import type { VercelRequest, VercelResponse } from '@vercel/node'
import { PutObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { getR2Client, guessContentType, isIgnoredObjectKey, verifyDashboardAuth } from '../_r2.js'

type UploadFileRequest = {
  key?: string
  contentType?: string
}

function sanitizeObjectKey(raw: string): string | null {
  const normalized = raw
    .replace(/\\/g, '/')
    .split('/')
    .map(seg => seg.trim())
    .filter(Boolean)

  if (normalized.length === 0) return null
  if (normalized.some(seg => seg === '.' || seg === '..')) return null

  const key = normalized.join('/')
  if (isIgnoredObjectKey(key)) return null
  return key
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ error: 'Method Not Allowed' })
  }

  const config = verifyDashboardAuth(req, res)
  if (!config) return

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
  const files: UploadFileRequest[] = Array.isArray(body.files)
    ? body.files
    : body.key
      ? [{ key: body.key, contentType: body.contentType }]
      : []

  if (files.length === 0) {
    return res.status(400).json({ error: '请提供待上传的文件列表 files' })
  }
  if (files.length > 200) {
    return res.status(400).json({ error: '单次最多同时申请 200 个文件的上传链接' })
  }

  try {
    const client = getR2Client(config)
    const expiresIn = 600 // 10 分钟有效
    const urls: Array<{ key: string; url: string; contentType: string }> = []

    for (const item of files) {
      const cleanKey = sanitizeObjectKey(String(item.key ?? ''))
      if (!cleanKey) {
        return res.status(400).json({ error: `无效的文件路径: ${String(item.key ?? '')}` })
      }
      const filename = cleanKey.split('/').pop() || 'file'
      const contentType = item.contentType?.trim() || guessContentType(filename)
      const url = await getSignedUrl(
        client,
        new PutObjectCommand({
          Bucket: config.bucketName,
          Key: cleanKey,
          ContentType: contentType
        }),
        { expiresIn }
      )
      urls.push({ key: cleanKey, url, contentType })
    }

    res.setHeader('Cache-Control', 'no-store')
    return res.status(200).json({ urls, expiresIn })
  } catch (err: any) {
    console.error('[R2 upload-url error]', err)
    return res.status(500).json({
      error: `签发上传链接失败: ${err?.message || String(err)}`
    })
  }
}
