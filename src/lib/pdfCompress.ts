import * as pdfjsLib from 'pdfjs-dist/build/pdf'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.js?url'
import { PDFDocument } from 'pdf-lib'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl

export type PdfCompressPreset = 'light' | 'balanced' | 'strong'

export type PdfCompressPresetConfig = {
  id: PdfCompressPreset
  label: string
  targetScale: number
  maxEdgePx: number
  jpegQuality: number
}

export const PDF_COMPRESS_PRESETS: Record<PdfCompressPreset, PdfCompressPresetConfig> = {
  light: {
    id: 'light',
    label: '高清轻压',
    targetScale: 1.8,
    maxEdgePx: 2000,
    jpegQuality: 0.82
  },
  balanced: {
    id: 'balanced',
    label: '标准均衡',
    targetScale: 1.45,
    maxEdgePx: 1600,
    jpegQuality: 0.7
  },
  strong: {
    id: 'strong',
    label: '强力压缩',
    targetScale: 1.15,
    maxEdgePx: 1280,
    jpegQuality: 0.52
  }
}

export type PdfCompressProgress = {
  currentPage: number
  totalPages: number
}

export type PdfCompressResult = {
  blob: Blob
  originalSize: number
  compressedSize: number
  savedBytes: number
  savedPercent: number
  pageCount: number
}

/**
 * 保持原目录路径不变，在原文件名（不含扩展名）后追加 " - compressed" 后缀
 * 示例：
 * - "z-rapport/z-rapport 2025-12.pdf" -> "z-rapport/z-rapport 2025-12 - compressed.pdf"
 * - "发票 06-30.pdf" -> "发票 06-30 - compressed.pdf"
 */
export function buildCompressedKey(originalKey: string): string {
  const slashIdx = originalKey.lastIndexOf('/')
  const dir = slashIdx >= 0 ? originalKey.slice(0, slashIdx + 1) : ''
  const filename = slashIdx >= 0 ? originalKey.slice(slashIdx + 1) : originalKey

  if (/\.pdf$/i.test(filename)) {
    const base = filename.slice(0, -4)
    return `${dir}${base} - compressed.pdf`
  }
  return `${dir}${filename} - compressed.pdf`
}

function canvasToJpegBytes(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      async blob => {
        if (!blob) {
          reject(new Error('页面图像编码失败'))
          return
        }
        try {
          const buf = await blob.arrayBuffer()
          resolve(new Uint8Array(buf))
        } catch (err) {
          reject(err)
        }
      },
      'image/jpeg',
      quality
    )
  })
}

export async function compressPdfBuffer(
  pdfBytes: ArrayBuffer,
  opts: {
    preset?: PdfCompressPreset
    onProgress?: (p: PdfCompressProgress) => void
  } = {}
): Promise<PdfCompressResult> {
  const presetKey = opts.preset ?? 'balanced'
  const cfg = PDF_COMPRESS_PRESETS[presetKey]
  const originalSize = pdfBytes.byteLength

  // 复制一份字节供 pdf.js 使用，避免 worker transfer 导致原 buffer detach
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(pdfBytes.slice(0)) })
  const srcDoc = await loadingTask.promise

  try {
    const totalPages = srcDoc.numPages
    const dstDoc = await PDFDocument.create()

    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      opts.onProgress?.({ currentPage: pageNum, totalPages })

      const page = await srcDoc.getPage(pageNum)
      const baseViewport = page.getViewport({ scale: 1 })
      const maxDim = Math.max(baseViewport.width, baseViewport.height)
      const cappedScale = maxDim > 0 ? Math.min(cfg.targetScale, cfg.maxEdgePx / maxDim) : cfg.targetScale
      const renderScale = Math.max(0.5, cappedScale)
      const renderViewport = page.getViewport({ scale: renderScale })

      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.floor(renderViewport.width))
      canvas.height = Math.max(1, Math.floor(renderViewport.height))

      const ctx = canvas.getContext('2d', { alpha: false })
      if (!ctx) throw new Error('无法创建 Canvas 上下文')

      // 填充纯白底色，避免透明背景 PDF 转 JPEG 出现黑底
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)

      await page.render({ canvasContext: ctx, viewport: renderViewport }).promise

      const jpgBytes = await canvasToJpegBytes(canvas, cfg.jpegQuality)

      // 立即释放画布内存，防止 iOS Safari 处理多页大 PDF 时内存峰值过高
      canvas.width = 0
      canvas.height = 0
      page.cleanup?.()

      const embedded = await dstDoc.embedJpg(jpgBytes)
      const outPage = dstDoc.addPage([baseViewport.width, baseViewport.height])
      outPage.drawImage(embedded, {
        x: 0,
        y: 0,
        width: baseViewport.width,
        height: baseViewport.height
      })
    }

    const outBytes = await dstDoc.save({ useObjectStreams: true })
    const blob = new Blob([outBytes], { type: 'application/pdf' })
    const compressedSize = blob.size
    const savedBytes = originalSize - compressedSize
    const savedPercent = originalSize > 0 ? (savedBytes / originalSize) * 100 : 0

    return {
      blob,
      originalSize,
      compressedSize,
      savedBytes,
      savedPercent,
      pageCount: totalPages
    }
  } finally {
    await srcDoc.destroy().catch(() => {})
  }
}
