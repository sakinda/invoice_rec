export type InvoiceTreeNode = {
  name: string
  path: string
  type: 'folder' | 'file'
  ext?: string
  size?: number
  lastModified?: string
  fileCount?: number
  children?: InvoiceTreeNode[]
}

export type InvoiceTreeResponse = {
  tree: InvoiceTreeNode[]
  totalFiles: number
  bucket: string
  updatedAt: number
}

export type InvoiceFileUrlResponse = {
  url: string
  key: string
  filename: string
  contentType: string
  expiresIn: number
}

export class DashboardApiError extends Error {
  status: number
  code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'DashboardApiError'
    this.status = status
    this.code = code
  }
}

function buildAuthHeaders(password: string): Record<string, string> {
  return {
    'x-dashboard-password': encodeURIComponent(password.trim())
  }
}

export async function fetchInvoiceTree(password: string): Promise<InvoiceTreeResponse> {
  const resp = await fetch('/api/invoices/tree', {
    method: 'GET',
    headers: buildAuthHeaders(password)
  })

  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) {
    throw new DashboardApiError(
      data?.error || `请求目录失败 (${resp.status})`,
      resp.status,
      data?.code
    )
  }

  return data as InvoiceTreeResponse
}

export async function fetchInvoiceFileUrl(
  password: string,
  key: string,
  download = false
): Promise<InvoiceFileUrlResponse> {
  const params = new URLSearchParams({ key })
  if (download) params.set('download', '1')

  const resp = await fetch(`/api/invoices/file?${params.toString()}`, {
    method: 'GET',
    headers: buildAuthHeaders(password)
  })

  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) {
    throw new DashboardApiError(
      data?.error || `获取文件链接失败 (${resp.status})`,
      resp.status,
      data?.code
    )
  }

  return data as InvoiceFileUrlResponse
}

export type FileCategory = 'pdf' | 'image' | 'excel' | 'other'

export function getFileCategory(ext?: string): FileCategory {
  const e = (ext ?? '').toLowerCase()
  if (e === 'pdf') return 'pdf'
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'].includes(e)) return 'image'
  if (['xlsx', 'xls', 'csv'].includes(e)) return 'excel'
  return 'other'
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function formatDateTime(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export type PresignedUploadItem = {
  key: string
  url: string
  contentType: string
}

export async function requestUploadUrls(
  password: string,
  files: Array<{ key: string; contentType?: string }>
): Promise<PresignedUploadItem[]> {
  const resp = await fetch('/api/invoices/upload-url', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildAuthHeaders(password)
    },
    body: JSON.stringify({ files })
  })

  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) {
    throw new DashboardApiError(
      data?.error || `获取上传链接失败 (${resp.status})`,
      resp.status,
      data?.code
    )
  }

  return (data?.urls ?? []) as PresignedUploadItem[]
}

export async function uploadBlobToR2(
  presignedUrl: string,
  blob: Blob,
  contentType: string
): Promise<void> {
  const resp = await fetch(presignedUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': contentType
    },
    body: blob
  })

  if (!resp.ok) {
    const text = await resp.text().catch(() => '')
    throw new Error(`直传 Cloudflare R2 失败 (${resp.status}): ${text || resp.statusText}`)
  }
}

export function extractFolderPaths(nodes: InvoiceTreeNode[], out: string[] = []): string[] {
  for (const n of nodes) {
    if (n.type === 'folder') {
      out.push(n.path)
      if (n.children) extractFolderPaths(n.children, out)
    }
  }
  return out
}

export function extractExcelFiles(nodes: InvoiceTreeNode[], out: InvoiceTreeNode[] = []): InvoiceTreeNode[] {
  for (const n of nodes) {
    if (n.type === 'file' && getFileCategory(n.ext) === 'excel') {
      out.push(n)
    } else if (n.type === 'folder' && n.children) {
      extractExcelFiles(n.children, out)
    }
  }
  return out
}
