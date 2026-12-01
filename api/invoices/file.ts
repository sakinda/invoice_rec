import type { VercelRequest, VercelResponse } from '@vercel/node'
import { GetObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { getR2Client, guessContentType, isIgnoredObjectKey, verifyDashboardAuth } from '../_r2.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).json({ error: 'Method Not Allowed' })
  }

  const config = verifyDashboardAuth(req, res)
  if (!config) return

  const rawKey = req.query.key
  const key = (Array.isArray(rawKey) ? rawKey[0] : rawKey || '').trim()
  if (!key || isIgnoredObjectKey(key)) {
    return res.status(400).json({ error: '缺少有效的文件路径参数 key' })
  }

  const rawDownload = req.query.download
  const isDownload = (Array.isArray(rawDownload) ? rawDownload[0] : rawDownload) === '1'

  try {
    const client = getR2Client(config)
    const filename = key.split('/').filter(Boolean).pop() || 'invoice'
    const contentType = guessContentType(filename)
    const encodedName = encodeURIComponent(filename)
    const dispositionType = isDownload ? 'attachment' : 'inline'
    const contentDisposition = `${dispositionType}; filename*=UTF-8''${encodedName}`

    const expiresIn = 900 // 15 分钟有效
    const url = await getSignedUrl(
      client,
      new GetObjectCommand({
        Bucket: config.bucketName,
        Key: key,
        ResponseContentType: contentType,
        ResponseContentDisposition: contentDisposition
      }),
      { expiresIn }
    )

    res.setHeader('Cache-Control', 'no-store')
    return res.status(200).json({
      url,
      key,
      filename,
      contentType,
      expiresIn
    })
  } catch (err: any) {
    console.error('[R2 file presign error]', err)
    return res.status(500).json({
      error: `生成文件访问链接失败: ${err?.message || String(err)}`
    })
  }
}
