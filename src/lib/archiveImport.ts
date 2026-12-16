import JSZip from 'jszip'
import { Archive } from 'libarchive.js'

export type CollectedPdfFile = {
  file: File
  /** 来源相对路径（含子目录与压缩包内路径），用于界面清晰展示 */
  sourcePath: string
}

export type CollectPdfsResult = {
  pdfs: CollectedPdfFile[]
  archiveCount: number
  warnings: string[]
}

export type CollectPdfsProgress = {
  message: string
}

const MAX_ARCHIVE_DEPTH = 5

const ARCHIVE_EXTENSIONS = [
  '.tar.gz',
  '.tar.bz2',
  '.tar.xz',
  '.zip',
  '.7z',
  '.rar',
  '.tar',
  '.tgz',
  '.gz',
  '.bz2',
  '.xz'
]

let libarchiveInited = false

function ensureLibarchiveInit() {
  if (libarchiveInited) return
  Archive.init({
    workerUrl: '/libarchive/worker-bundle.js'
  })
  libarchiveInited = true
}

function isIgnoredEntryPath(p: string): boolean {
  const normalized = p.replace(/\\/g, '/')
  const segs = normalized.split('/').filter(Boolean)
  if (segs.length === 0) return true
  for (const seg of segs) {
    if (
      seg === '__MACOSX' ||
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

export function isPdfFilename(name: string, mimeType = ''): boolean {
  const lower = name.toLowerCase()
  return lower.endsWith('.pdf') || mimeType === 'application/pdf' || mimeType.includes('pdf')
}

export function isArchiveFilename(name: string): boolean {
  const lower = name.toLowerCase()
  return ARCHIVE_EXTENSIONS.some(ext => lower.endsWith(ext))
}

function getBaseFilename(pathLike: string): string {
  const clean = pathLike.replace(/\\/g, '/')
  const idx = clean.lastIndexOf('/')
  return idx >= 0 ? clean.slice(idx + 1) : clean
}

async function isValidPdfBlob(blob: Blob): Promise<boolean> {
  if (blob.size < 4) return false
  const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer())
  return head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46
}

function flattenExtractedObject(
  obj: Record<string, any>,
  prefix = '',
  out: Array<{ file: File; relPath: string }> = []
): Array<{ file: File; relPath: string }> {
  if (!obj || typeof obj !== 'object') return out
  for (const [key, val] of Object.entries(obj)) {
    const relPath = prefix ? `${prefix}/${key}` : key
    if (val instanceof File) {
      out.push({ file: val, relPath })
    } else if (val && typeof val === 'object') {
      flattenExtractedObject(val, relPath, out)
    }
  }
  return out
}

async function extractWithJsZip(file: File): Promise<Array<{ file: File; relPath: string }>> {
  const zip = await JSZip.loadAsync(file)
  const entries: Array<{ file: File; relPath: string }> = []

  const tasks = Object.values(zip.files)
  for (const entry of tasks) {
    if (entry.dir) continue
    const relPath = entry.name.replace(/\\/g, '/').replace(/^\/+/, '')
    if (isIgnoredEntryPath(relPath)) continue

    const baseName = getBaseFilename(relPath)
    if (!isPdfFilename(baseName) && !isArchiveFilename(baseName)) continue

    const bytes = await entry.async('uint8array')
    const copy = new Uint8Array(bytes.byteLength)
    copy.set(bytes)
    const mime = isPdfFilename(baseName) ? 'application/pdf' : 'application/octet-stream'
    entries.push({
      file: new File([copy.buffer], baseName, { type: mime }),
      relPath
    })
  }
  return entries
}

async function extractWithLibarchive(file: File): Promise<Array<{ file: File; relPath: string }>> {
  ensureLibarchiveInit()
  const archive = await Archive.open(file)
  try {
    const encrypted = await archive.hasEncryptedData().catch(() => false)
    if (encrypted) {
      throw new Error('压缩包已加密，无法自动解压')
    }
    const tree = await archive.extractFiles()
    const rawList = flattenExtractedObject(tree)
    const out: Array<{ file: File; relPath: string }> = []

    for (const item of rawList) {
      const relPath = item.relPath.replace(/\\/g, '/').replace(/^\/+/, '')
      if (isIgnoredEntryPath(relPath)) continue
      const baseName = getBaseFilename(relPath) || item.file.name
      if (!isPdfFilename(baseName) && !isArchiveFilename(baseName)) continue

      const mime = isPdfFilename(baseName) ? 'application/pdf' : item.file.type || 'application/octet-stream'
      const wrapped =
        item.file.type === mime && item.file.name === baseName
          ? item.file
          : new File([item.file], baseName, { type: mime, lastModified: item.file.lastModified })
      out.push({ file: wrapped, relPath })
    }
    return out
  } finally {
    await archive.close().catch(() => {})
  }
}

async function extractArchiveEntries(file: File): Promise<Array<{ file: File; relPath: string }>> {
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.zip')) {
    try {
      return await extractWithJsZip(file)
    } catch {
      // JSZip 不支持的 ZIP 压缩算法（如 LZMA / Deflate64）自动降级交给 libarchive.js WASM 处理
      return await extractWithLibarchive(file)
    }
  }
  return await extractWithLibarchive(file)
}

/**
 * 递归扫描选中的文件/文件夹列表：
 * - 直接收集所有子目录中的 PDF；
 * - 遇到 .zip / .7z / .rar / .tar / .gz 等压缩包自动解压并递归提取其中的 PDF。
 */
export async function collectPdfsRecursively(
  inputFiles: File[],
  onProgress?: (p: CollectPdfsProgress) => void
): Promise<CollectPdfsResult> {
  const pdfs: CollectedPdfFile[] = []
  const warnings: string[] = []
  let archiveCount = 0

  async function processFile(file: File, displayPath: string, depth: number) {
    if (isIgnoredEntryPath(displayPath)) return

    if (isPdfFilename(file.name, file.type)) {
      const valid = await isValidPdfBlob(file)
      if (!valid) {
        warnings.push(`跳过无效 PDF：${displayPath}`)
        return
      }
      const pdfFile =
        file.type === 'application/pdf'
          ? file
          : new File([file], file.name, { type: 'application/pdf', lastModified: file.lastModified })
      pdfs.push({ file: pdfFile, sourcePath: displayPath })
      return
    }

    if (isArchiveFilename(file.name)) {
      if (depth >= MAX_ARCHIVE_DEPTH) {
        warnings.push(`压缩包嵌套超过 ${MAX_ARCHIVE_DEPTH} 层，已跳过：${displayPath}`)
        return
      }
      archiveCount++
      onProgress?.({ message: `正在解压：${displayPath}` })
      try {
        const innerEntries = await extractArchiveEntries(file)
        for (const inner of innerEntries) {
          const nestedPath = `${displayPath} › ${inner.relPath}`
          await processFile(inner.file, nestedPath, depth + 1)
        }
      } catch (err: any) {
        const reason = err instanceof Error ? err.message : String(err)
        warnings.push(`解压失败（${displayPath}）：${reason}`)
      }
    }
  }

  onProgress?.({ message: `正在扫描 ${inputFiles.length} 个项目...` })

  // 按相对路径自然排序，确保导入顺序整洁
  const sortedInputs = [...inputFiles].sort((a, b) => {
    const pa = (a as any).webkitRelativePath || a.name
    const pb = (b as any).webkitRelativePath || b.name
    return pa.localeCompare(pb, 'zh-CN', { numeric: true, sensitivity: 'base' })
  })

  for (const f of sortedInputs) {
    const relPath = ((f as any).webkitRelativePath as string) || f.name
    await processFile(f, relPath, 0)
  }

  return { pdfs, archiveCount, warnings }
}
