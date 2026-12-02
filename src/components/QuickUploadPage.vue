<template>
  <div class="w-full min-h-[calc(100vh-210px)] flex flex-col items-center justify-center px-2">
    <!-- 未解锁：极简口令验证 -->
    <div v-if="!hasPassword" class="w-full max-w-sm">
      <el-card class="rf-card">
        <div class="flex flex-col gap-4 py-2">
          <div class="text-center">
            <div class="text-lg font-semibold text-[color:var(--rf-text)]">快速上传验证</div>
            <div class="text-xs text-[color:var(--rf-text-muted)] mt-1">
              请输入访问密码以启用发票上传
            </div>
          </div>
          <el-input
            v-model="passwordInput"
            type="password"
            show-password
            size="large"
            placeholder="请输入访问密码"
            @keyup.enter="savePassword"
          />
          <el-alert
            v-if="authError"
            :title="authError"
            type="error"
            show-icon
            :closable="false"
          />
          <el-button type="primary" size="large" class="w-full" @click="savePassword">
            进入上传
          </el-button>
        </div>
      </el-card>
    </div>

    <!-- 主界面：极简中心加号按钮 -->
    <div v-else class="w-full max-w-md flex flex-col items-center justify-center gap-6 py-6">
      <input
        ref="fileInputRef"
        type="file"
        multiple
        class="hidden"
        @change="onFilesPicked"
      />

      <!-- 屏幕中央大号 + 按钮 -->
      <button
        type="button"
        class="w-32 h-32 rounded-full bg-[color:var(--rf-accent)] text-white shadow-[0_12px_30px_rgba(59,130,246,0.35)] flex items-center justify-center transition-all duration-150 active:scale-95 hover:bg-blue-600 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-300 disabled:opacity-60 disabled:cursor-not-allowed"
        :disabled="uploading"
        aria-label="选择要上传的发票文件"
        @click="triggerFilePicker"
      >
        <div
          v-if="uploading"
          class="w-10 h-10 rounded-full border-[3.5px] border-white border-t-transparent animate-spin"
        />
        <svg
          v-else
          viewBox="0 0 24 24"
          class="w-14 h-14"
          fill="none"
          stroke="currentColor"
          stroke-width="2.4"
          stroke-linecap="round"
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>

      <!-- 简洁文字引导 -->
      <div class="text-center flex flex-col gap-1.5">
        <div class="text-lg font-semibold text-[color:var(--rf-text)]">
          {{ uploading ? `正在上传 (${doneCount}/${queue.length})` : '点击 + 选择文件上传' }}
        </div>
        <div class="text-xs text-[color:var(--rf-text-muted)]">
          支持 PDF、图片等任意发票文件，可一次多选
        </div>
      </div>

      <!-- 极简目标目录胶囊（默认：上传） -->
      <div class="flex flex-col items-center gap-2 w-full max-w-xs">
        <button
          v-if="!editingFolder"
          type="button"
          class="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[color:var(--rf-border)] text-xs text-[color:var(--rf-text-muted)] shadow-sm active:scale-95 transition-transform"
          :disabled="uploading"
          @click="editingFolder = true"
        >
          <span>📁 保存至：</span>
          <span class="font-semibold text-[color:var(--rf-text)]">{{ normalizedFolder || '根目录' }}</span>
          <span class="text-blue-600 ml-1">修改</span>
        </button>

        <div v-else class="flex items-center gap-1.5 w-full">
          <el-input
            v-model="targetFolder"
            size="small"
            clearable
            placeholder="默认：上传"
            @keyup.enter="confirmFolder"
          />
          <el-button type="primary" size="small" @click="confirmFolder">确定</el-button>
        </div>

        <button
          type="button"
          class="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium text-blue-600 hover:bg-blue-50 active:scale-95 transition-all"
          @click="openFolderViewer"
        >
          <span>📂 查看「{{ normalizedFolder || '上传' }}」文件夹</span>
        </button>
      </div>

      <!-- 上传进度条 -->
      <div v-if="uploading" class="w-full max-w-sm px-2">
        <el-progress :percentage="progressPercent" :stroke-width="8" />
      </div>

      <!-- 错误提示 -->
      <el-alert
        v-if="uploadError"
        :title="uploadError"
        type="error"
        show-icon
        :closable="false"
        class="w-full"
      />

      <!-- 极简上传结果列表 -->
      <div
        v-if="queue.length > 0"
        class="w-full bg-white border border-[color:var(--rf-border)] rounded-2xl p-3.5 shadow-[var(--rf-shadow-card)] flex flex-col gap-2"
      >
        <div class="flex items-center justify-between text-xs text-[color:var(--rf-text-muted)] pb-1 border-b border-slate-100">
          <span>
            本次共 {{ queue.length }} 个文件（成功 {{ successCount }} 个）
          </span>
          <button
            v-if="!uploading"
            type="button"
            class="text-blue-600 font-medium"
            @click="clearQueue"
          >
            清空记录
          </button>
        </div>

        <div class="max-h-52 overflow-y-auto flex flex-col gap-1.5">
          <div
            v-for="item in queue"
            :key="item.id"
            class="flex items-center justify-between gap-2 text-xs py-1"
          >
            <span class="flex-1 min-w-0 truncate text-[color:var(--rf-text)]" :title="item.name">
              {{ item.name }}
            </span>
            <span
              class="shrink-0 font-semibold px-2 py-0.5 rounded-full"
              :class="statusBadgeClass(item.status)"
            >
              {{ statusLabel(item.status) }}
            </span>
          </div>
        </div>
      </div>
    </div>

    <!-- 查看「上传」文件夹内容弹窗 -->
    <el-dialog
      v-model="viewerVisible"
      :title="`📂 ${normalizedFolder || '上传'} 文件夹`"
      width="min(720px, 95vw)"
      @closed="closePreview"
    >
      <div class="flex flex-col gap-3">
        <!-- 文件列表视图 -->
        <template v-if="!previewNode">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs text-[color:var(--rf-text-muted)]">
              共 {{ folderFiles.length }} 个文件（按最新上传优先）
            </span>
            <el-button size="small" :loading="loadingFolder" @click="loadFolderFiles">刷新</el-button>
          </div>

          <el-alert
            v-if="folderError"
            :title="folderError"
            type="error"
            show-icon
            :closable="false"
          />

          <div class="max-h-[55vh] overflow-y-auto border border-[color:var(--rf-border)] rounded-xl bg-white divide-y divide-slate-100">
            <div v-if="loadingFolder && folderFiles.length === 0" class="py-12 text-center text-sm text-[color:var(--rf-text-muted)]">
              正在加载「{{ normalizedFolder || '上传' }}」目录...
            </div>
            <div v-else-if="folderFiles.length === 0" class="py-12 px-4 text-center text-sm text-[color:var(--rf-text-muted)]">
              该文件夹中暂无文件
            </div>
            <button
              v-for="file in folderFiles"
              :key="file.path"
              type="button"
              class="w-full px-3.5 py-3 flex items-center gap-2.5 text-left hover:bg-[color:var(--rf-surface)] active:bg-slate-100 transition-colors"
              @click="openFilePreview(file)"
            >
              <span
                class="shrink-0 inline-flex items-center justify-center rounded px-1.5 py-0.5 text-[11px] font-bold uppercase"
                :class="fileBadgeClass(file.ext)"
              >
                {{ fileBadgeText(file.ext) }}
              </span>
              <div class="flex-1 min-w-0">
                <div class="text-sm font-medium text-[color:var(--rf-text)] break-words line-clamp-2">
                  {{ file.name }}
                </div>
                <div class="text-xs text-[color:var(--rf-text-muted)] mt-0.5 flex items-center gap-2 flex-wrap">
                  <span v-if="file.size">{{ formatFileSize(file.size) }}</span>
                  <span v-if="file.lastModified">{{ formatDateTime(file.lastModified) }}</span>
                </div>
              </div>
              <span class="shrink-0 text-xs text-blue-600 font-medium">查看 ›</span>
            </button>
          </div>
        </template>

        <!-- 单文件预览视图 -->
        <template v-else>
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <el-button size="small" @click="closePreview">← 返回列表</el-button>
            <div class="flex items-center gap-1.5">
              <el-button size="small" :disabled="!previewUrl" @click="openPreviewExternal">新窗口打开</el-button>
              <el-button type="primary" size="small" :loading="downloadingPreview" @click="downloadPreviewFile">
                下载
              </el-button>
            </div>
          </div>

          <div class="text-sm font-semibold text-[color:var(--rf-text)] break-words">
            {{ previewNode.name }}
          </div>

          <div class="h-[58vh] min-h-[340px] rounded-xl overflow-hidden border border-[color:var(--rf-border)] bg-slate-100 flex flex-col">
            <div v-if="loadingPreview" class="flex-1 flex items-center justify-center text-sm text-[color:var(--rf-text-muted)]">
              正在加载预览...
            </div>
            <div v-else-if="previewError" class="flex-1 flex flex-col items-center justify-center p-4 text-center gap-2">
              <div class="text-sm text-red-600">{{ previewError }}</div>
              <el-button size="small" type="primary" @click="openFilePreview(previewNode)">重试</el-button>
            </div>
            <template v-else-if="previewUrl">
              <PdfCanvasViewer
                v-if="getFileCategory(previewNode.ext) === 'pdf'"
                :url="previewUrl"
                @open-external="openPreviewExternal"
              />
              <div
                v-else-if="getFileCategory(previewNode.ext) === 'image'"
                class="flex-1 overflow-auto p-3 flex items-center justify-center"
              >
                <img :src="previewUrl" :alt="previewNode.name" class="max-w-full max-h-full object-contain rounded bg-white shadow" />
              </div>
              <div v-else class="flex-1 flex flex-col items-center justify-center p-6 text-center gap-3">
                <div class="text-sm text-[color:var(--rf-text-muted)]">该文件类型暂不支持在线预览</div>
                <el-button type="primary" :loading="downloadingPreview" @click="downloadPreviewFile">
                  下载该文件
                </el-button>
              </div>
            </template>
          </div>
        </template>
      </div>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import {
  clearDashboardPassword,
  getDashboardPassword,
  setDashboardPassword
} from '../lib/storage'
import {
  DashboardApiError,
  fetchInvoiceFileUrl,
  fetchInvoiceTree,
  formatDateTime,
  formatFileSize,
  getFileCategory,
  requestUploadUrls,
  uploadBlobToR2,
  type InvoiceTreeNode
} from '../lib/dashboard'
import PdfCanvasViewer from './PdfCanvasViewer.vue'

type QueueStatus = 'pending' | 'uploading' | 'done' | 'error'

type UploadQueueItem = {
  id: string
  file: File
  name: string
  key: string
  status: QueueStatus
  error?: string
}

const password = ref(getDashboardPassword())
const passwordInput = ref('')
const authError = ref('')
const hasPassword = computed(() => Boolean(password.value.trim()))

const targetFolder = ref('上传')
const editingFolder = ref(false)
const fileInputRef = ref<HTMLInputElement | null>(null)

const queue = ref<UploadQueueItem[]>([])
const uploading = ref(false)
const uploadError = ref('')

// 查看「上传」文件夹弹窗状态
const viewerVisible = ref(false)
const loadingFolder = ref(false)
const folderError = ref('')
const folderFiles = ref<InvoiceTreeNode[]>([])

const previewNode = ref<InvoiceTreeNode | null>(null)
const previewUrl = ref('')
const loadingPreview = ref(false)
const previewError = ref('')
const downloadingPreview = ref(false)

const normalizedFolder = computed(() =>
  targetFolder.value
    .replace(/\\/g, '/')
    .split('/')
    .map(s => s.trim())
    .filter(s => s && s !== '.' && s !== '..')
    .join('/')
)

const doneCount = computed(() =>
  queue.value.filter(i => i.status === 'done' || i.status === 'error').length
)
const successCount = computed(() => queue.value.filter(i => i.status === 'done').length)

const progressPercent = computed(() => {
  if (queue.value.length === 0) return 0
  return Math.min(100, Math.round((doneCount.value / queue.value.length) * 100))
})

function savePassword() {
  const trimmed = passwordInput.value.trim()
  if (!trimmed) {
    authError.value = '请输入访问密码'
    return
  }
  password.value = trimmed
  setDashboardPassword(trimmed)
  authError.value = ''
}

function confirmFolder() {
  if (!targetFolder.value.trim()) {
    targetFolder.value = '上传'
  }
  editingFolder.value = false
}

function triggerFilePicker() {
  if (uploading.value) return
  fileInputRef.value?.click()
}

function clearQueue() {
  queue.value = []
  uploadError.value = ''
}

function sanitizeFilename(name: string): string {
  return name.replace(/[\/\\:*?"<>|]+/g, '_').trim() || `invoice_${Date.now()}`
}

function statusLabel(s: QueueStatus): string {
  if (s === 'done') return '✓ 已上传'
  if (s === 'uploading') return '上传中'
  if (s === 'error') return '✕ 失败'
  return '等待中'
}

function statusBadgeClass(s: QueueStatus): string {
  if (s === 'done') return 'bg-emerald-50 text-emerald-700'
  if (s === 'uploading') return 'bg-blue-50 text-blue-700'
  if (s === 'error') return 'bg-red-50 text-red-600'
  return 'bg-slate-100 text-slate-600'
}

async function onFilesPicked(ev: Event) {
  const input = ev.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  if (files.length === 0) return

  const folder = normalizedFolder.value || '上传'
  const usedNames = new Set<string>()
  const items: UploadQueueItem[] = files.map((file, idx) => {
    let cleanName = sanitizeFilename(file.name)
    if (usedNames.has(cleanName)) {
      const dot = cleanName.lastIndexOf('.')
      const base = dot > 0 ? cleanName.slice(0, dot) : cleanName
      const ext = dot > 0 ? cleanName.slice(dot) : ''
      let n = 2
      while (usedNames.has(`${base}_${n}${ext}`)) n++
      cleanName = `${base}_${n}${ext}`
    }
    usedNames.add(cleanName)
    return {
      id: `${Date.now()}-${idx}-${cleanName}`,
      file,
      name: cleanName,
      key: `${folder}/${cleanName}`,
      status: 'pending'
    }
  })

  queue.value = items
  uploading.value = true
  uploadError.value = ''

  try {
    const presignedList = await requestUploadUrls(
      password.value,
      items.map(i => ({ key: i.key, contentType: i.file.type || undefined }))
    )
    const urlMap = new Map(presignedList.map(p => [p.key, p]))

    const concurrency = 4
    let cursor = 0

    async function worker() {
      while (cursor < items.length) {
        const cur = items[cursor++]
        const target = urlMap.get(cur.key)
        if (!target) {
          cur.status = 'error'
          cur.error = '缺少上传链接'
          continue
        }
        cur.status = 'uploading'
        try {
          await uploadBlobToR2(target.url, cur.file, target.contentType)
          cur.status = 'done'
        } catch (err: any) {
          cur.status = 'error'
          cur.error = err?.message || '上传失败'
        }
      }
    }

    await Promise.all(
      Array.from({ length: Math.min(concurrency, items.length) }, () => worker())
    )

    const okCount = items.filter(i => i.status === 'done').length
    const failCount = items.length - okCount
    if (failCount === 0) {
      ElMessage.success(`已成功上传 ${okCount} 个文件至「${folder}」`)
    } else {
      uploadError.value = `上传完成：成功 ${okCount} 个，失败 ${failCount} 个`
    }
  } catch (err: any) {
    if (err instanceof DashboardApiError && err.status === 401) {
      clearDashboardPassword()
      password.value = ''
      passwordInput.value = ''
      authError.value = '访问密码不正确，请重新输入'
      queue.value = []
    } else {
      uploadError.value = err?.message || '上传失败，请稍后重试'
    }
  } finally {
    uploading.value = false
  }
}

function collectFilesUnderFolder(nodes: InvoiceTreeNode[], folderPath: string): InvoiceTreeNode[] {
  const out: InvoiceTreeNode[] = []
  const prefix = folderPath ? `${folderPath}/` : ''
  function walk(list: InvoiceTreeNode[]) {
    for (const n of list) {
      if (n.type === 'file') {
        if (!prefix || n.path.startsWith(prefix)) {
          out.push(n)
        }
      } else if (n.children) {
        walk(n.children)
      }
    }
  }
  walk(nodes)
  // 按最后修改/上传时间倒序（最新在前）
  out.sort((a, b) => {
    const ta = a.lastModified ? new Date(a.lastModified).getTime() : 0
    const tb = b.lastModified ? new Date(b.lastModified).getTime() : 0
    if (tb !== ta) return tb - ta
    return a.name.localeCompare(b.name, 'zh-CN', { numeric: true })
  })
  return out
}

function fileBadgeText(ext?: string): string {
  const c = getFileCategory(ext)
  if (c === 'pdf') return 'PDF'
  if (c === 'image') return 'IMG'
  if (c === 'excel') return 'XLS'
  return (ext || 'FILE').slice(0, 4)
}

function fileBadgeClass(ext?: string): string {
  const c = getFileCategory(ext)
  if (c === 'pdf') return 'bg-red-100 text-red-700'
  if (c === 'image') return 'bg-sky-100 text-sky-700'
  if (c === 'excel') return 'bg-emerald-100 text-emerald-700'
  return 'bg-slate-200 text-slate-700'
}

async function loadFolderFiles() {
  loadingFolder.value = true
  folderError.value = ''
  try {
    const res = await fetchInvoiceTree(password.value)
    const folder = normalizedFolder.value || '上传'
    folderFiles.value = collectFilesUnderFolder(res.tree, folder)
  } catch (err: any) {
    if (err instanceof DashboardApiError && err.status === 401) {
      clearDashboardPassword()
      password.value = ''
      viewerVisible.value = false
      authError.value = '访问密码已失效，请重新输入'
    } else {
      folderError.value = err?.message || '读取文件夹内容失败'
    }
  } finally {
    loadingFolder.value = false
  }
}

async function openFolderViewer() {
  previewNode.value = null
  previewUrl.value = ''
  previewError.value = ''
  viewerVisible.value = true
  await loadFolderFiles()
}

async function openFilePreview(file: InvoiceTreeNode) {
  previewNode.value = file
  previewUrl.value = ''
  previewError.value = ''
  loadingPreview.value = true
  try {
    const res = await fetchInvoiceFileUrl(password.value, file.path, false)
    if (previewNode.value?.path === file.path) {
      previewUrl.value = res.url
    }
  } catch (err: any) {
    previewError.value = err?.message || '获取预览链接失败'
  } finally {
    if (previewNode.value?.path === file.path) {
      loadingPreview.value = false
    }
  }
}

function closePreview() {
  previewNode.value = null
  previewUrl.value = ''
  previewError.value = ''
}

function openPreviewExternal() {
  if (!previewUrl.value) return
  window.open(previewUrl.value, '_blank', 'noopener,noreferrer')
}

async function downloadPreviewFile() {
  if (!previewNode.value) return
  downloadingPreview.value = true
  try {
    const res = await fetchInvoiceFileUrl(password.value, previewNode.value.path, true)
    const a = document.createElement('a')
    a.href = res.url
    a.download = res.filename
    a.rel = 'noopener noreferrer'
    document.body.appendChild(a)
    a.click()
    a.remove()
  } catch (err: any) {
    ElMessage.error(err?.message || '下载失败')
  } finally {
    downloadingPreview.value = false
  }
}
</script>
