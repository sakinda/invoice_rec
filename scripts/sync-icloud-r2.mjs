#!/usr/bin/env node
import { execFile } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client
} from '@aws-sdk/client-s3'

const execFileAsync = promisify(execFile)
const BRCTL_BIN = '/usr/bin/brctl'

const CFG_DIR = path.join(os.homedir(), '.config', 'invoice-rec')
const CONFIG_PATH = process.env.R2_CONFIG_PATH || path.join(CFG_DIR, 'r2.json')
const PAUSE_FILE = path.join(CFG_DIR, 'sync.paused')
const STATE_FILE = path.join(CFG_DIR, 'sync-state.json')
const ICLOUD_DIR =
  process.env.ICLOUD_INVOICE_DIR ||
  path.join(os.homedir(), 'Library', 'Mobile Documents', 'com~apple~CloudDocs', '发票')
const CONCURRENCY = Math.max(1, Number(process.env.SYNC_CONCURRENCY || 4))
const LOCK_FILE = '/tmp/invoice-rec-r2-sync.lock'

function isSyncPaused() {
  return fs.existsSync(PAUSE_FILE)
}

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
      if (
        fs.existsSync(LOCK_FILE) &&
        Number(fs.readFileSync(LOCK_FILE, 'utf8').trim()) === process.pid
      ) {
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
    name.endsWith('.icloud') ||
    name.endsWith('.r2tmp')
  )
}

function isSafeRelativeKey(key) {
  if (!key || key.startsWith('/') || key.endsWith('/')) return false
  const segs = key.split('/')
  return segs.every(s => s && s !== '.' && s !== '..' && !isIgnoredName(s))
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
        const isDataless = stat.size > 0 && stat.blocks === 0
        result.set(relKey, {
          fullPath,
          size: stat.size,
          mtimeMs: stat.mtimeMs,
          isDataless
        })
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

function loadSyncState() {
  try {
    if (!fs.existsSync(STATE_FILE)) return { version: 1, files: {} }
    const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
    if (parsed && typeof parsed.files === 'object') {
      return { version: 1, files: parsed.files }
    }
  } catch {
    // ignore corrupt state
  }
  return { version: 1, files: {} }
}

function saveSyncState(state) {
  fs.mkdirSync(CFG_DIR, { recursive: true })
  const tmpPath = `${STATE_FILE}.tmp`
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8')
  fs.renameSync(tmpPath, STATE_FILE)
}

async function downloadFromICloud(filePath, timeoutMs = 45000) {
  await execFileAsync(BRCTL_BIN, ['download', filePath])
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const st = await fs.promises.stat(filePath)
      if (st.size === 0 || st.blocks > 0) {
        return true
      }
    } catch {
      // ignore transient stat error
    }
    await new Promise(r => setTimeout(r, 400))
  }
  throw new Error(`等待 iCloud 下载超时 (${Math.round(timeoutMs / 1000)}s)`)
}

async function evictToICloud(filePath) {
  try {
    await execFileAsync(BRCTL_BIN, ['evict', filePath])
  } catch (err) {
    log(
      `⚠️ 回收云端占位状态失败（不影响已上传数据）: ${path.basename(filePath)} -> ${err?.message || String(err)}`
    )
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
      if (!obj.Key || !isSafeRelativeKey(obj.Key)) continue
      const etag = (obj.ETag || '').replace(/^"|"$/g, '')
      remote.set(obj.Key, {
        size: obj.Size || 0,
        etag,
        lastModifiedMs: obj.LastModified ? obj.LastModified.getTime() : 0
      })
    }
    token = resp.IsTruncated ? resp.NextContinuationToken : undefined
  } while (token)
  return remote
}

async function streamToBuffer(body) {
  if (!body) return Buffer.alloc(0)
  if (typeof body.transformToByteArray === 'function') {
    const arr = await body.transformToByteArray()
    return Buffer.from(arr)
  }
  const chunks = []
  for await (const chunk of body) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }
  return Buffer.concat(chunks)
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
  if (isSyncPaused()) {
    log('⏸️ 同步已手动暂停（检测到 sync.paused），跳过本次执行以节省流量')
    return
  }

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

  const state = loadSyncState()
  const knownFiles = state.files

  log(`开始双向同步扫描: 本地 ${localFiles.size} 个文件 <-> R2 bucket [${bucketName}]`)
  const remoteFiles = await listAllRemoteObjects(client, bucketName)

  const toUpload = []
  const toDownload = []
  const toDeleteRemote = []
  let skipped = 0

  // 1. 遍历本地文件：判断跳过、上传还是拉取云端更新版
  for (const [key, info] of localFiles.entries()) {
    const rem = remoteFiles.get(key)
    if (!rem) {
      // 本地新增文件 -> 上传到 R2
      toUpload.push({ key, ...info })
      continue
    }

    if (rem.size === info.size) {
      if (info.isDataless) {
        knownFiles[key] = { size: rem.size, etag: rem.etag, updatedAt: Date.now() }
        skipped++
        continue
      }
      if (rem.etag && !rem.etag.includes('-')) {
        const localMd5 = md5FileSafe(info.fullPath)
        if (!localMd5 || localMd5 === rem.etag) {
          knownFiles[key] = { size: rem.size, etag: rem.etag, updatedAt: Date.now() }
          skipped++
          continue
        }
      } else {
        knownFiles[key] = { size: rem.size, etag: rem.etag, updatedAt: Date.now() }
        skipped++
        continue
      }
    }

    // 两端内容存在差异：若云端明确更新于上次快照且时间戳晚于本地，则下载覆盖；否则以本地为准上传
    const prev = knownFiles[key]
    const remoteChangedSinceSync = !prev || (rem.etag && prev.etag !== rem.etag)
    if (remoteChangedSinceSync && rem.lastModifiedMs > info.mtimeMs + 2000) {
      toDownload.push({ key, ...rem })
    } else {
      toUpload.push({ key, ...info })
    }
  }

  // 2. 遍历仅存在于 R2 的文件：网页端新上传 -> 下载到本地 iCloud；若此前同步过且本地被删 -> 清理 R2 旧副本
  for (const [key, rem] of remoteFiles.entries()) {
    if (localFiles.has(key)) continue
    if (knownFiles[key]) {
      toDeleteRemote.push(key)
    } else {
      toDownload.push({ key, ...rem })
    }
  }

  let downloaded = 0
  let downloadFailed = 0
  if (toDownload.length > 0 && !isSyncPaused()) {
    log(`⬇️ 发现 ${toDownload.length} 个云端新文件（来自网页保存或其它端），开始下载到本地 iCloud...`)
    await runPool(toDownload, CONCURRENCY, async item => {
      if (isSyncPaused()) return
      try {
        const resp = await client.send(
          new GetObjectCommand({
            Bucket: bucketName,
            Key: item.key
          })
        )
        const buf = await streamToBuffer(resp.Body)
        const targetPath = path.join(ICLOUD_DIR, item.key)
        fs.mkdirSync(path.dirname(targetPath), { recursive: true })
        const tmpPath = `${targetPath}.r2tmp`
        await fs.promises.writeFile(tmpPath, buf)
        await fs.promises.rename(tmpPath, targetPath)
        if (item.lastModifiedMs > 0) {
          const dt = new Date(item.lastModifiedMs)
          await fs.promises.utimes(targetPath, dt, dt).catch(() => {})
        }
        knownFiles[item.key] = {
          size: buf.length,
          etag: item.etag || crypto.createHash('md5').update(buf).digest('hex'),
          updatedAt: Date.now()
        }
        downloaded++
        log(`⬇️ 已下载到本地 iCloud: ${item.key}`)
      } catch (err) {
        downloadFailed++
        log(`⚠️ 下载失败（下一轮自动重试）: ${item.key} -> ${err?.message || String(err)}`)
      }
    })
  }

  let uploaded = 0
  let evictedCount = 0
  let uploadFailed = 0
  if (toUpload.length > 0 && !isSyncPaused()) {
    const datalessCount = toUpload.filter(i => i.isDataless).length
    log(
      `⬆️ 准备上传 ${toUpload.length} 个新增/更新文件（其中 ${datalessCount} 个将临时从 iCloud 下载并在上传后释放回云端；跳过 ${skipped} 个未变更文件）...`
    )
    await runPool(toUpload, CONCURRENCY, async item => {
      if (isSyncPaused()) return
      let downloadedTemporarily = false
      try {
        for (let attempt = 1; attempt <= 2; attempt++) {
          try {
            if (item.isDataless && !downloadedTemporarily) {
              await downloadFromICloud(item.fullPath)
              downloadedTemporarily = true
            }
            const body = await fs.promises.readFile(item.fullPath)
            const putResp = await client.send(
              new PutObjectCommand({
                Bucket: bucketName,
                Key: item.key,
                Body: body,
                ContentType: guessContentType(item.key)
              })
            )
            const etag =
              (putResp.ETag || '').replace(/^"|"$/g, '') ||
              crypto.createHash('md5').update(body).digest('hex')
            knownFiles[item.key] = {
              size: body.length,
              etag,
              updatedAt: Date.now()
            }
            uploaded++
            if (uploaded % 20 === 0 || uploaded === toUpload.length) {
              log(
                `上传进度: ${uploaded}/${toUpload.length} (已释放回云端 ${evictedCount}，跳过/失败 ${uploadFailed})`
              )
            }
            return
          } catch (err) {
            if (!downloadedTemporarily && String(err?.message || '').includes('-11')) {
              try {
                await downloadFromICloud(item.fullPath)
                downloadedTemporarily = true
                continue
              } catch {
                // fall through
              }
            }
            if (attempt === 1) {
              await new Promise(r => setTimeout(r, 1500))
              continue
            }
            uploadFailed++
            log(
              `⚠️ 单文件暂时跳过（将在下一轮自动重试）: ${item.key} -> ${err?.message || String(err)}`
            )
          }
        }
      } finally {
        if (downloadedTemporarily) {
          await evictToICloud(item.fullPath)
          evictedCount++
        }
      }
    })
  } else if (toUpload.length === 0 && toDownload.length === 0) {
    log(`双向检查完成：所有 ${skipped} 个文件均已一致，无需传输`)
  }

  let deleted = 0
  if (toDeleteRemote.length > 0 && !isSyncPaused() && uploadFailed === 0 && downloadFailed === 0) {
    log(`🗑️ 清理云端已被本地删除的旧文件: ${toDeleteRemote.length} 个...`)
    await runPool(toDeleteRemote, CONCURRENCY, async key => {
      if (isSyncPaused()) return
      try {
        await client.send(
          new DeleteObjectCommand({
            Bucket: bucketName,
            Key: key
          })
        )
        delete knownFiles[key]
        deleted++
      } catch (err) {
        log(`⚠️ 清理云端旧文件失败: ${key} -> ${err?.message || String(err)}`)
      }
    })
  }

  // 保存最新同步状态快照
  saveSyncState(state)

  if (isSyncPaused()) {
    log(
      `⏸️ 已响应手动暂停指令，安全中止剩余同步（本轮下载 ${downloaded} 个，上传 ${uploaded} 个，已释放回云端 ${evictedCount} 个）。`
    )
    return
  }

  log(
    `✅ 双向同步完成！下载 ${downloaded} 个，上传 ${uploaded} 个（已释放回云端 ${evictedCount} 个），清理 ${deleted} 个，未变更 ${skipped} 个，失败 ${uploadFailed + downloadFailed} 个。`
  )
}

main().catch(err => {
  log(`❌ 同步失败: ${err?.message || String(err)}`)
  process.exit(1)
})
