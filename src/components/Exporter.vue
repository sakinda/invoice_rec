<template>
  <el-card class="rf-card">
    <template #header>导出 ZIP + Excel / 保存至云端</template>

    <div class="flex flex-col gap-4">
      <div class="flex items-center justify-between gap-3 flex-wrap">
        <div class="flex items-center gap-2.5 flex-wrap">
          <el-button type="primary" :disabled="invoices.length === 0" @click="doExport">
            导出 zip
          </el-button>
          <el-button
            type="success"
            plain
            :disabled="validInvoices.length === 0"
            @click="openR2Dialog"
          >
            ☁️ 保存到 Cloudflare R2
          </el-button>
        </div>
        <div class="text-xs text-[color:var(--rf-text-muted)]">
          本地导出包含 report.xlsx + pdfs/；保存到 R2 后 Mac 后台会自动拉回本地 iCloud
        </div>
      </div>

      <el-table class="rf-table" :data="previewRows" size="small" border stripe style="width: 100%">
        <el-table-column prop="name" label="文件名预览" />
        <el-table-column prop="col8" label="Excel 第 8 列预览" />
      </el-table>
    </div>

    <!-- 保存到 Cloudflare R2 弹窗 -->
    <el-dialog
      v-model="r2DialogVisible"
      title="保存到 Cloudflare R2"
      width="min(620px, 94vw)"
      :close-on-click-modal="!uploading"
      :close-on-press-escape="!uploading"
    >
      <div class="flex flex-col gap-4">
        <!-- 若尚未输入过看板访问密码，或密码失效 -->
        <div
          v-if="needPassword"
          class="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex flex-col gap-2.5"
        >
          <div class="text-sm font-semibold text-amber-800">请输入发票看板访问密码</div>
          <div class="flex items-center gap-2">
            <el-input
              v-model="passwordInput"
              type="password"
              show-password
              placeholder="输入 Vercel DASHBOARD_PASSWORD"
              @keyup.enter="verifyAndLoadFolders"
            />
            <el-button type="primary" :loading="loadingFolders" @click="verifyAndLoadFolders">
              验证
            </el-button>
          </div>
          <div v-if="passwordError" class="text-xs text-red-600">{{ passwordError }}</div>
        </div>

        <!-- 目标目录选择 -->
        <div class="flex flex-col gap-1.5">
          <div class="flex items-center justify-between">
            <label class="text-sm font-semibold text-[color:var(--rf-text)]">
              目标目录（对应 iCloud 发票子文件夹）
            </label>
            <el-button
              v-if="!needPassword"
              size="small"
              text
              :loading="loadingFolders"
              @click="loadExistingFolders"
            >
              刷新目录列表
            </el-button>
          </div>
          <el-select
            v-model="targetFolder"
            filterable
            allow-create
            default-first-option
            clearable
            style="width: 100%"
            placeholder="选择已有目录，或直接输入新目录路径（如 发票 2026-12）"
            :disabled="uploading"
          >
            <el-option
              v-for="folder in folderOptions"
              :key="folder"
              :label="folder"
              :value="folder"
            />
          </el-select>
          <div class="text-xs text-[color:var(--rf-text-muted)]">
            支持多级路径（用 <code class="px-1 bg-slate-100 rounded">/</code> 分隔，如 <code class="px-1 bg-slate-100 rounded">发票 2026-12/拆分</code>），留空则保存到根目录。
          </div>
        </div>

        <!-- 上传内容勾选 -->
        <div class="flex flex-col gap-2.5 p-3.5 rounded-xl bg-[color:var(--rf-surface)] border border-[color:var(--rf-border)]">
          <el-checkbox v-model="includePdfs" :disabled="uploading">
            上传重命名后的 PDF 发票（共 {{ validInvoices.length }} 个）
          </el-checkbox>

          <div class="flex items-center gap-3 flex-wrap">
            <el-checkbox v-model="includeExcel" :disabled="uploading">
              同时上传汇总 Excel
            </el-checkbox>
            <el-input
              v-if="includeExcel"
              v-model="excelFilename"
              size="small"
              style="width: 240px"
              placeholder="例如 report_2026-12.xlsx"
              :disabled="uploading"
            />
          </div>
        </div>

        <!-- 待上传目标路径预览 -->
        <div class="flex flex-col gap-1.5">
          <div class="text-xs font-semibold text-[color:var(--rf-text-muted)]">
            将上传 {{ plannedUploads.length }} 个文件至 Cloudflare R2：
          </div>
          <div class="max-h-44 overflow-y-auto rounded-lg border border-[color:var(--rf-border)] bg-white p-2.5 flex flex-col gap-1">
            <div
              v-for="item in plannedUploads"
              :key="item.key"
              class="text-xs font-mono text-[color:var(--rf-text)] break-all py-0.5 border-b border-slate-100 last:border-b-0"
            >
              {{ item.key }}
            </div>
            <div v-if="plannedUploads.length === 0" class="text-xs text-[color:var(--rf-text-muted)] py-2 text-center">
              请至少勾选一项要上传的内容
            </div>
          </div>
        </div>

        <!-- 上传进度 -->
        <div v-if="uploading || uploadDoneMsg" class="flex flex-col gap-2">
          <el-progress
            v-if="uploading"
            :percentage="uploadPercent"
            :stroke-width="10"
          />
          <div v-if="uploading" class="text-xs text-[color:var(--rf-text-muted)]">
            正在直传 Cloudflare R2：已完成 {{ uploadedCount }} / {{ totalUploadCount }} 个文件...
          </div>
          <el-alert
            v-if="uploadDoneMsg"
            :title="uploadDoneMsg"
            type="success"
            show-icon
            :closable="false"
          />
        </div>

        <el-alert
          v-if="uploadError"
          :title="uploadError"
          type="error"
          show-icon
          :closable="false"
        />
      </div>

      <template #footer>
        <div class="flex items-center justify-end gap-2">
          <el-button :disabled="uploading" @click="r2DialogVisible = false">关闭</el-button>
          <el-button
            type="primary"
            :loading="uploading"
            :disabled="needPassword || plannedUploads.length === 0"
            @click="startUploadToR2"
          >
            {{ uploading ? `上传中 (${uploadedCount}/${totalUploadCount})` : `确认上传 (${plannedUploads.length} 个文件)` }}
          </el-button>
        </div>
      </template>
    </el-dialog>
  </el-card>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import type { SplitInvoice } from '../lib/types'
import { applyRenameTemplate, buildExcelBlob, buildExcelRows, exportZip } from '../lib/export'
import {
  clearDashboardPassword,
  getDashboardPassword,
  getRenameTemplate,
  setDashboardPassword
} from '../lib/storage'
import {
  DashboardApiError,
  extractFolderPaths,
  fetchInvoiceTree,
  requestUploadUrls,
  uploadBlobToR2
} from '../lib/dashboard'

const props = defineProps<{
  invoices: SplitInvoice[]
}>()

const validInvoices = computed(() =>
  props.invoices.filter((i: SplitInvoice) => i.extract && !i.error)
)

const previewRows = computed(() => {
  const tpl = getRenameTemplate()
  const rows = buildExcelRows(props.invoices, tpl)
  return props.invoices.map((inv: SplitInvoice, idx: number) => ({
    name: applyRenameTemplate(tpl, inv),
    col8: rows[idx]?.[7] ?? ''
  }))
})

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

async function doExport() {
  const tpl = getRenameTemplate()
  const ok = validInvoices.value
  if (ok.length === 0) {
    ElMessage.error('没有可导出的已抽取发票')
    return
  }
  const blob = await exportZip({ invoices: ok, renameTemplate: tpl })
  downloadBlob(blob, 'invoices_export.zip')
  ElMessage.success('已导出')
}

// --- 保存到 Cloudflare R2 相关状态 ---
const r2DialogVisible = ref(false)
const password = ref('')
const passwordInput = ref('')
const needPassword = ref(false)
const passwordError = ref('')

const existingFolders = ref<string[]>([])
const loadingFolders = ref(false)
const targetFolder = ref('')

const includePdfs = ref(true)
const includeExcel = ref(true)
const excelFilename = ref('report.xlsx')

const uploading = ref(false)
const uploadedCount = ref(0)
const totalUploadCount = ref(0)
const uploadError = ref('')
const uploadDoneMsg = ref('')

const uploadPercent = computed(() => {
  if (totalUploadCount.value <= 0) return 0
  return Math.min(100, Math.round((uploadedCount.value / totalUploadCount.value) * 100))
})

function suggestYearMonth(): string {
  const counts = new Map<string, number>()
  for (const inv of validInvoices.value) {
    const m = String(inv.extract?.date ?? '').match(/^(\d{4}-\d{2})/)
    if (m) {
      counts.set(m[1], (counts.get(m[1]) ?? 0) + 1)
    }
  }
  let best = ''
  let max = 0
  for (const [ym, c] of counts.entries()) {
    if (c > max) {
      best = ym
      max = c
    }
  }
  if (best) return best
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

const folderOptions = computed(() => {
  const suggested = `发票 ${suggestYearMonth()}`
  const set = new Set<string>([suggested, ...existingFolders.value])
  return Array.from(set).filter(Boolean)
})

function normalizeFolderPrefix(raw: string): string {
  return raw
    .replace(/\\/g, '/')
    .split('/')
    .map(s => s.trim())
    .filter(s => s && s !== '.' && s !== '..')
    .join('/')
}

type PlannedUploadItem = {
  key: string
  contentType: string
  getBlob: () => Blob
}

const plannedUploads = computed<PlannedUploadItem[]>(() => {
  const tpl = getRenameTemplate()
  const prefix = normalizeFolderPrefix(targetFolder.value)
  const items: PlannedUploadItem[] = []
  const usedNames = new Set<string>()

  const makeUniqueName = (rawName: string): string => {
    let candidate = rawName
    if (!usedNames.has(candidate)) {
      usedNames.add(candidate)
      return candidate
    }
    const dotIdx = rawName.lastIndexOf('.')
    const base = dotIdx > 0 ? rawName.slice(0, dotIdx) : rawName
    const ext = dotIdx > 0 ? rawName.slice(dotIdx) : ''
    let seq = 2
    while (usedNames.has(`${base}_${seq}${ext}`)) seq++
    candidate = `${base}_${seq}${ext}`
    usedNames.add(candidate)
    return candidate
  }

  if (includePdfs.value) {
    for (const inv of validInvoices.value) {
      const filename = makeUniqueName(applyRenameTemplate(tpl, inv))
      const key = prefix ? `${prefix}/${filename}` : filename
      items.push({
        key,
        contentType: 'application/pdf',
        getBlob: () => inv.pdfBlob
      })
    }
  }

  if (includeExcel.value && validInvoices.value.length > 0) {
    let xlsName = excelFilename.value.trim() || 'report.xlsx'
    if (!xlsName.toLowerCase().endsWith('.xlsx')) {
      xlsName += '.xlsx'
    }
    xlsName = xlsName.replace(/[\/\\:*?"<>|]+/g, '_')
    const uniqueXls = makeUniqueName(xlsName)
    const key = prefix ? `${prefix}/${uniqueXls}` : uniqueXls
    const snapInvoices = validInvoices.value
    items.push({
      key,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      getBlob: () => buildExcelBlob({ invoices: snapInvoices, renameTemplate: tpl })
    })
  }

  return items
})

async function openR2Dialog() {
  if (validInvoices.value.length === 0) {
    ElMessage.error('没有可保存的已抽取发票')
    return
  }

  uploadError.value = ''
  uploadDoneMsg.value = ''
  passwordError.value = ''

  const ym = suggestYearMonth()
  if (!targetFolder.value) {
    targetFolder.value = `发票 ${ym}`
  }
  excelFilename.value = `report_${ym}.xlsx`

  const savedPwd = getDashboardPassword()
  password.value = savedPwd
  passwordInput.value = savedPwd
  needPassword.value = !savedPwd
  r2DialogVisible.value = true

  if (savedPwd) {
    await loadExistingFolders()
  }
}

async function loadExistingFolders() {
  if (!password.value) {
    needPassword.value = true
    return
  }
  loadingFolders.value = true
  passwordError.value = ''
  try {
    const res = await fetchInvoiceTree(password.value)
    existingFolders.value = extractFolderPaths(res.tree)
    needPassword.value = false
  } catch (err: any) {
    if (err instanceof DashboardApiError && err.status === 401) {
      clearDashboardPassword()
      password.value = ''
      needPassword.value = true
      passwordError.value = '访问密码不正确，请重新输入'
    } else {
      passwordError.value = err?.message || '读取 R2 目录失败'
    }
  } finally {
    loadingFolders.value = false
  }
}

async function verifyAndLoadFolders() {
  const trimmed = passwordInput.value.trim()
  if (!trimmed) {
    passwordError.value = '请输入访问密码'
    return
  }
  password.value = trimmed
  setDashboardPassword(trimmed)
  await loadExistingFolders()
}

async function startUploadToR2() {
  const items = plannedUploads.value
  if (items.length === 0) return

  uploading.value = true
  uploadError.value = ''
  uploadDoneMsg.value = ''
  uploadedCount.value = 0
  totalUploadCount.value = items.length

  try {
    const presignedList = await requestUploadUrls(
      password.value,
      items.map(i => ({ key: i.key, contentType: i.contentType }))
    )

    const urlByKey = new Map(presignedList.map(p => [p.key, p]))
    const concurrency = 4
    let idx = 0

    async function worker() {
      while (idx < items.length) {
        const cur = items[idx++]
        const target = urlByKey.get(cur.key)
        if (!target) throw new Error(`未获取到上传链接: ${cur.key}`)
        await uploadBlobToR2(target.url, cur.getBlob(), target.contentType)
        uploadedCount.value++
      }
    }

    await Promise.all(
      Array.from({ length: Math.min(concurrency, items.length) }, () => worker())
    )

    uploadDoneMsg.value = `已成功保存 ${items.length} 个文件到 Cloudflare R2！Mac 后台将在 5 分钟内自动下载到本地 iCloud 文件夹。`
    ElMessage.success(`成功保存 ${items.length} 个文件到 Cloudflare R2`)
  } catch (err: any) {
    if (err instanceof DashboardApiError && err.status === 401) {
      clearDashboardPassword()
      password.value = ''
      needPassword.value = true
      passwordError.value = '访问密码已失效，请重新输入'
    } else {
      const msg = err?.message || String(err)
      uploadError.value =
        msg.includes('Failed to fetch') || msg.includes('Load failed')
          ? '直传 R2 失败，请确认 Cloudflare R2 存储桶的 CORS AllowedMethods 已包含 "PUT"。'
          : msg
    }
  } finally {
    uploading.value = false
  }
}
</script>
