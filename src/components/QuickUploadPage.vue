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
  requestUploadUrls,
  uploadBlobToR2
} from '../lib/dashboard'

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
</script>
