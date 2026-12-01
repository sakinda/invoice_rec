#!/usr/bin/env node
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  DeleteObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client
} from '@aws-sdk/client-s3'

const CONFIG_PATH =
  process.env.R2_CONFIG_PATH || path.join(os.homedir(), '.config', 'invoice-rec', 'r2.json')
const ICLOUD_DIR =
  process.env.ICLOUD_INVOICE_DIR ||
  path.join(os.homedir(), 'Library', 'Mobile Documents', 'com~apple~CloudDocs', '发票')
const CONCURRENCY = Math.max(1, Number(process.env.SYNC_CONCURRENCY || 4))
const LOCK_FILE = '/tmp/invoice-rec-r2-sync.lock'

function acquireLock() {
  if (fs.existsSync(LOCK_FILE)) {
    try {
      const existingPid = Number(fs.readFileSync(LOCK_FILE, 'utf8').trim())
      if (existingPid && existingPid !== process.pid) {
        process.kill(existingPid, 0)
        return false // 另一个同步进程仍在运行
      }
    } catch {
      // 旧进程已退出，允许覆盖陈旧锁文件
    }
  }
  fs.writeFileSync(LOCK_FILE, String(process.pid), 'utf8')
  const cleanup = () => {
    try {
      if (fs.existsSync(LOCK_FILE) && Number(fs.readFileSync(LOCK_FILE, 'utf8').trim()) === process.pid) {
        fs.unlinkSync(LOCK_FILE)
      }
    } catch {
      // ignore
    }
  }
  process.on('exit', cleanup)
  process.on('SIGINT', () => {
    cleanup()
    process.exit(130)
  })
  process.on('SIGTERM', () => {
    cleanup()
    process.exit(143)
  })
  return true
}

function log(msg) {
  const now = new Date()
  const pad = n => String(n).padStart(2, '0')
  const ts = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
  console.log(`[${ts}] ${msg}`)
}

function isIgnoredName(name) {
  return (
    name === '.DS_Store' ||
    name === 'Thumbs.db' ||
    name === '.Trash' ||
    name.startsWith('._') ||
    name.endsWith('.icloud')
  )
}

function guessContentType(filename) {
  const ext = path.extname(filename).slice(1).toLowerCase()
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
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    case 'xls':
      return 'application/vnd.ms-excel'
    case 'csv':
      return 'text/csv; charset=utf-8'
    default:
      return 'application/octet-stream'
  }
}

function walkLocalFiles(rootDir) {
  const result = new Map()
  function walk(dir, relPrefix) {
    const entries = fs.readdirSync(dir, { withFileTypes: true })
    for (const entry of entries) {
      if (isIgnoredName(entry.name)) continue
      const fullPath = path.join(dir, entry.name)
      const relKey = relPrefix ? `${relPrefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        walk(fullPath, relKey)
      } else if (entry.isFile()) {
        const stat = fs.statSync(fullPath)
        result.set(relKey, { fullPath, size: stat.size })
      }
    }
  }
  walk(rootDir, '')
  return result
}

function md5FileSafe(filePath) {
  try {
    const hash = crypto.createHash('md5')
    hash.update(fs.readFileSync(filePath))
    return hash.digest('hex')
  } catch {
    return null
  }
}

async function listAllRemoteObjects(client, bucket) {
  const remote = new Map()
  let token = undefined
  do {
    const resp = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        ContinuationToken: token,
        MaxKeys: 1000
      })
    )
    for (const obj of resp.Contents || []) {
      if (!obj.Key) continue
      const etag = (obj.ETag || '').replace(/^"|"$/g, '')
      remote.set(obj.Key, { size: obj.Size || 0, etag })
    }
    token = resp.IsTruncated ? resp.NextContinuationToken : undefined
  } while (token)
  return remote
}

async function runPool(items, concurrency, fn) {
  let idx = 0
  async function worker() {
    while (idx < items.length) {
      const i = idx++
      await fn(items[i])
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker())
  await Promise.all(workers)
}

async function main() {
  if (!acquireLock()) {
    log('跳过: 上一轮同步任务仍在运行中，本次定时触发自动让路')
    return
  }

  if (!fs.existsSync(CONFIG_PATH)) {
    throw new Error(`未找到 R2 本地配置文件: ${CONFIG_PATH}`)
  }

  const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'))
  const { endpoint, accessKeyId, secretAccessKey, bucketName } = cfg
  if (!endpoint || !accessKeyId || !secretAccessKey || !bucketName) {
    throw new Error(`R2 配置文件缺少必要字段: ${CONFIG_PATH}`)
  }

  if (!fs.existsSync(ICLOUD_DIR)) {
    log(`跳过: iCloud 发票目录不存在或尚未挂载: ${ICLOUD_DIR}`)
    return
  }

  const localFiles = walkLocalFiles(ICLOUD_DIR)
  if (localFiles.size === 0) {
    log('跳过: iCloud 发票目录当前为空，为防止误删已中止同步')
    return
  }

  const client = new S3Client({
    region: 'auto',
    endpoint,
    credentials: { accessKeyId, secretAccessKey }
  })

  log(`开始扫描同步: 本地 ${localFiles.size} 个文件 -> R2 bucket [${bucketName}]`)
  const remoteFiles = await listAllRemoteObjects(client, bucketName)

  const toUpload = []
  let skipped = 0

  for (const [key, info] of localFiles.entries()) {
    const rem = remoteFiles.get(key)
    if (rem && rem.size === info.size) {
      // 若大小一致且单段 ETag 匹配 MD5，则跳过上传（iCloud 云端占位文件读取失败时按大小一致跳过）
      if (rem.etag && !rem.etag.includes('-')) {
        const localMd5 = md5FileSafe(info.fullPath)
        if (!localMd5 || localMd5 === rem.etag) {
          skipped++
          continue
        }
      } else {
        skipped++
        continue
      }
    }
    toUpload.push({ key, ...info })
  }

  const toDelete = []
  for (const key of remoteFiles.keys()) {
    if (!localFiles.has(key)) {
      toDelete.push(key)
    }
  }

  let uploaded = 0
  let failed = 0

  if (toUpload.length > 0) {
    log(`准备上传 ${toUpload.length} 个新增/更新文件（跳过 ${skipped} 个未变更文件）...`)
    await runPool(toUpload, CONCURRENCY, async item => {
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const body = await fs.promises.readFile(item.fullPath)
          await client.send(
            new PutObjectCommand({
              Bucket: bucketName,
              Key: item.key,
              Body: body,
              ContentType: guessContentType(item.key)
            })
          )
          uploaded++
          if (uploaded % 20 === 0 || uploaded === toUpload.length) {
            log(`上传进度: ${uploaded}/${toUpload.length} (跳过/失败 ${failed})`)
          }
          return
        } catch (err) {
          if (attempt === 1) {
            await new Promise(r => setTimeout(r, 1500))
            continue
          }
          failed++
          log(`⚠️ 单文件暂时跳过（将在下一轮自动重试）: ${item.key} -> ${err?.message || String(err)}`)
        }
      }
    })
  } else {
    log(`所有 ${skipped} 个文件均为最新，无需上传`)
  }

  let deleted = 0
  if (toDelete.length > 0 && failed === 0) {
    log(`清理云端已移除的旧文件: ${toDelete.length} 个...`)
    await runPool(toDelete, CONCURRENCY, async key => {
      await client.send(
        new DeleteObjectCommand({
          Bucket: bucketName,
          Key: key
        })
      )
      deleted++
    })
  }

  log(`✅ 本轮同步结束！成功上传 ${uploaded} 个，删除 ${deleted} 个，未变更 ${skipped} 个，暂跳过 ${failed} 个。`)
}

main().catch(err => {
  log(`❌ 同步失败: ${err?.message || String(err)}`)
  process.exit(1)
})
