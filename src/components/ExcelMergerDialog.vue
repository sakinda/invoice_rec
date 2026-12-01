<template>
  <el-dialog
    :model-value="modelValue"
    title="合并多个 Excel 报表"
    width="min(720px, 95vw)"
    :close-on-click-modal="!busy"
    :close-on-press-escape="!busy"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div class="flex flex-col gap-4">
      <div class="text-xs text-[color:var(--rf-text-muted)] leading-relaxed">
        保留首份表格的标题行，将所有选中 Excel 的数据行累加合并成一份新报表（支持混合合并「本地文件」与「Cloudflare R2 云端文件」，原有分散文件均保持不动）。
      </div>

      <!-- 来源切换：R2 云端 / 本地文件 -->
      <el-tabs v-model="sourceTab" type="border-card">
        <el-tab-pane label="☁️ 从 Cloudflare R2 选择" name="r2">
          <div class="flex flex-col gap-3">
            <div
              v-if="needPassword"
              class="p-3 rounded-lg bg-amber-50 border border-amber-200 flex flex-col gap-2"
            >
              <div class="text-xs font-semibold text-amber-800">输入看板访问密码以列出 R2 中的 Excel</div>
              <div class="flex items-center gap-2">
                <el-input
                  v-model="passwordInput"
                  type="password"
                  show-password
                  size="small"
                  placeholder="输入 Vercel DASHBOARD_PASSWORD"
                  @keyup.enter="verifyAndLoadR2"
                />
                <el-button type="primary" size="small" :loading="loadingR2" @click="verifyAndLoadR2">
                  验证并加载
                </el-button>
              </div>
              <div v-if="r2Error" class="text-xs text-red-600">{{ r2Error }}</div>
            </div>

            <template v-else>
              <div class="flex items-center gap-2">
                <el-input
                  v-model="r2Search"
                  clearable
                  size="small"
                  placeholder="搜索云端 .xlsx 路径或文件名（如 2026-12）..."
                  class="flex-1"
                />
                <el-button size="small" :loading="loadingR2" @click="loadR2Excels">刷新</el-button>
              </div>

              <div v-if="r2Error" class="text-xs text-red-600">{{ r2Error }}</div>

              <div class="max-h-52 overflow-y-auto border border-[color:var(--rf-border)] rounded-lg p-2 bg-white">
                <div v-if="loadingR2 && r2ExcelFiles.length === 0" class="py-8 text-center text-xs text-[color:var(--rf-text-muted)]">
                  正在加载 Cloudflare R2 中的 Excel 列表...
                </div>
                <div v-else-if="filteredR2Excels.length === 0" class="py-8 text-center text-xs text-[color:var(--rf-text-muted)]">
                  {{ r2Search ? '未找到匹配的 Excel 文件' : 'R2 中暂无 .xlsx 文件' }}
                </div>
                <el-checkbox-group v-else v-model="selectedR2Keys" class="flex flex-col gap-1.5">
                  <el-checkbox
                    v-for="item in filteredR2Excels"
                    :key="item.path"
                    :label="item.path"
                    class="!mr-0 !h-auto py-1"
                  >
                    <span class="text-xs font-mono break-all text-[color:var(--rf-text)]">
                      {{ item.path }}
                    </span>
                  </el-checkbox>
                </el-checkbox-group>
              </div>
            </template>
          </div>
        </el-tab-pane>

        <el-tab-pane label="💻 从本地选择多个 .xlsx" name="local">
          <div class="flex flex-col gap-3">
            <div class="flex items-center gap-3 flex-wrap">
              <input
                ref="fileInputRef"
                type="file"
                accept=".xlsx,.xls"
                multiple
                class="hidden"
                @change="onLocalFilesSelected"
              />
              <el-button type="primary" plain size="small" :disabled="busy" @click="fileInputRef?.click()">
                + 选择本地 Excel 文件（可多选）
              </el-button>
              <el-button
                v-if="localFiles.length > 0"
                size="small"
                :disabled="busy"
                @click="localFiles = []"
              >
                清空本地列表
              </el-button>
            </div>

            <div class="max-h-48 overflow-y-auto border border-[color:var(--rf-border)] rounded-lg p-2 bg-white">
              <div v-if="localFiles.length === 0" class="py-8 text-center text-xs text-[color:var(--rf-text-muted)]">
                尚未添加本地 Excel 文件
              </div>
              <div v-else class="flex flex-col gap-1.5">
                <div
                  v-for="(f, idx) in localFiles"
                  :key="`${f.name}-${f.size}-${idx}`"
                  class="flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-[color:var(--rf-surface)] text-xs"
                >
                  <span class="truncate font-mono">{{ f.name }}</span>
                  <button
                    type="button"
                    class="text-red-500 hover:text-red-700 shrink-0 px-1"
                    :disabled="busy"
                    @click="localFiles.splice(idx, 1)"
                  >
                    移除
                  </button>
                </div>
              </div>
            </div>
          </div>
        </el-tab-pane>
      </el-tabs>

      <!-- 已选汇总与合并规则 -->
      <div class="p-3.5 rounded-xl bg-[color:var(--rf-surface)] border border-[color:var(--rf-border)] flex flex-col gap-3">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <span class="text-sm font-semibold">
            当前已选待合并文件：
            <span class="text-blue-600">{{ totalSelectedCount }}</span> 份
            <span class="text-xs font-normal text-[color:var(--rf-text-muted)] ml-1">
              （云端 {{ selectedR2Keys.length }} 份 + 本地 {{ localFiles.length }} 份）
            </span>
          </span>
        </div>

        <div class="flex flex-wrap gap-4">
          <el-checkbox v-model="deduplicate" :disabled="busy">
            智能去重（按第 8 列 PDF 文件名或整行去重，避免重复记账）
          </el-checkbox>
          <el-checkbox v-model="sortByDateAsc" :disabled="busy">
            按发票日期（第 3 列）升序排列
          </el-checkbox>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div class="flex flex-col gap-1">
            <label class="text-xs font-semibold text-[color:var(--rf-text-muted)]">合并后文件名</label>
            <el-input
              v-model="outputFilename"
              size="small"
              placeholder="例如 report_merged.xlsx"
              :disabled="busy"
            />
          </div>

          <div class="flex flex-col gap-1">
            <label class="text-xs font-semibold text-[color:var(--rf-text-muted)]">
              保存到 R2 的目标目录（仅点「保存到 R2」时生效）
            </label>
            <el-select
              v-model="targetFolder"
              size="small"
              filterable
              allow-create
              default-first-option
              clearable
              style="width: 100%"
              placeholder="留空则保存至根目录"
              :disabled="busy"
            >
              <el-option
                v-for="folder in existingFolders"
                :key="folder"
                :label="folder"
                :value="folder"
              />
            </el-select>
          </div>
        </div>
      </div>

      <el-alert
        v-if="statusSuccess"
        :title="statusSuccess"
        type="success"
        show-icon
        :closable="false"
      />
      <el-alert
        v-if="statusError"
        :title="statusError"
        type="error"
        show-icon
        :closable="false"
      />
    </div>

    <template #footer>
      <div class="flex items-center justify-end gap-2 flex-wrap">
        <el-button :disabled="busy" @click="$emit('update:modelValue', false)">关闭</el-button>
        <el-button
          type="primary"
          plain
          :loading="busy && actionType === 'download'"
          :disabled="busy || totalSelectedCount < 2"
          @click="runMerge('download')"
        >
          合并并下载到本地 (.xlsx)
        </el-button>
        <el-button
          type="primary"
          :loading="busy && actionType === 'r2'"
          :disabled="busy || totalSelectedCount < 2 || needPassword"
          @click="runMerge('r2')"
        >
          ☁️ 合并并保存到 Cloudflare R2
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import {
  clearDashboardPassword,
  getDashboardPassword,
  setDashboardPassword
} from '../lib/storage'
import {
  DashboardApiError,
  extractExcelFiles,
  extractFolderPaths,
  fetchInvoiceFileUrl,
  fetchInvoiceTree,
  requestUploadUrls,
  uploadBlobToR2,
  type InvoiceTreeNode
} from '../lib/dashboard'
import { mergeExcelBuffers } from '../lib/excelMerge'

const props = defineProps<{
  modelValue: boolean
  initialFolder?: string
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', v: boolean): void
  (e: 'saved-to-r2'): void
}>()

const sourceTab = ref<'r2' | 'local'>('r2')
const password = ref('')
const passwordInput = ref('')
const needPassword = ref(false)
const r2Error = ref('')
const loadingR2 = ref(false)

const r2ExcelFiles = ref<InvoiceTreeNode[]>([])
const existingFolders = ref<string[]>([])
const r2Search = ref('')
const selectedR2Keys = ref<string[]>([])

const fileInputRef = ref<HTMLInputElement | null>(null)
const localFiles = ref<File[]>([])

const deduplicate = ref(true)
const sortByDateAsc = ref(false)
const outputFilename = ref('')
const targetFolder = ref('')

const busy = ref(false)
const actionType = ref<'download' | 'r2' | ''>('')
const statusSuccess = ref('')
const statusError = ref('')

const filteredR2Excels = computed(() => {
  const q = r2Search.value.trim().toLowerCase()
  if (!q) return r2ExcelFiles.value
  return r2ExcelFiles.value.filter(f => f.path.toLowerCase().includes(q))
})

const totalSelectedCount = computed(() => selectedR2Keys.value.length + localFiles.value.length)

function defaultMergedName(): string {
  const now = new Date()
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  return `report_${ym}_merged.xlsx`
}

function normalizeFolderPrefix(raw: string): string {
  return raw
    .replace(/\\/g, '/')
    .split('/')
    .map(s => s.trim())
    .filter(s => s && s !== '.' && s !== '..')
    .join('/')
}

async function loadR2Excels() {
  if (!password.value) {
    needPassword.value = true
    return
  }
  loadingR2.value = true
  r2Error.value = ''
  try {
    const res = await fetchInvoiceTree(password.value)
    r2ExcelFiles.value = extractExcelFiles(res.tree)
    existingFolders.value = extractFolderPaths(res.tree)
    needPassword.value = false
  } catch (err: any) {
    if (err instanceof DashboardApiError && err.status === 401) {
      clearDashboardPassword()
      password.value = ''
      needPassword.value = true
      r2Error.value = '访问密码不正确，请重新输入'
    } else {
      r2Error.value = err?.message || '读取 R2 Excel 列表失败'
    }
  } finally {
    loadingR2.value = false
  }
}

async function verifyAndLoadR2() {
  const trimmed = passwordInput.value.trim()
  if (!trimmed) {
    r2Error.value = '请输入访问密码'
    return
  }
  password.value = trimmed
  setDashboardPassword(trimmed)
  await loadR2Excels()
}

function onLocalFilesSelected(ev: Event) {
  const input = ev.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  if (files.length > 0) {
    localFiles.value = [...localFiles.value, ...files]
  }
  input.value = ''
}

// 当用户勾选了云端文件时，自动把首个文件的所在目录作为默认输出目录
watch(selectedR2Keys, keys => {
  if (!targetFolder.value && keys.length > 0) {
    const parts = keys[0].split('/')
    if (parts.length > 1) {
      targetFolder.value = parts.slice(0, -1).join('/')
    }
  }
})

watch(
  () => props.modelValue,
  async open => {
    if (!open) return
    statusSuccess.value = ''
    statusError.value = ''
    r2Error.value = ''
    if (!outputFilename.value) {
      outputFilename.value = defaultMergedName()
    }
    if (props.initialFolder && !targetFolder.value) {
      targetFolder.value = props.initialFolder
    }

    const saved = getDashboardPassword()
    password.value = saved
    passwordInput.value = saved
    needPassword.value = !saved
    if (saved) {
      await loadR2Excels()
    }
  }
)

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

async function runMerge(mode: 'download' | 'r2') {
  if (totalSelectedCount.value < 2) {
    ElMessage.warning('请至少选择 2 份 Excel 文件进行合并')
    return
  }

  busy.value = true
  actionType.value = mode
  statusSuccess.value = ''
  statusError.value = ''

  try {
    const buffers: ArrayBuffer[] = []

    // 1. 拉取选中的 R2 云端 Excel
    for (const key of selectedR2Keys.value) {
      const fileInfo = await fetchInvoiceFileUrl(password.value, key, false)
      const resp = await fetch(fileInfo.url)
      if (!resp.ok) {
        throw new Error(`下载云端表格失败 (${resp.status}): ${key}`)
      }
      buffers.push(await resp.arrayBuffer())
    }

    // 2. 读取选中的本地 Excel
    for (const f of localFiles.value) {
      buffers.push(await f.arrayBuffer())
    }

    // 3. 执行合并
    const merged = mergeExcelBuffers(buffers, {
      deduplicate: deduplicate.value,
      sortByDateAsc: sortByDateAsc.value
    })

    let finalName = outputFilename.value.trim() || defaultMergedName()
    if (!finalName.toLowerCase().endsWith('.xlsx')) {
      finalName += '.xlsx'
    }
    finalName = finalName.replace(/[\/\\:*?"<>|]+/g, '_')

    const summary = `合并成功（${buffers.length} 份表格 → 共 ${merged.rows.length} 条记录${
      merged.duplicateSkipped > 0 ? `，自动去重 ${merged.duplicateSkipped} 条` : ''
    }）`

    if (mode === 'download') {
      triggerDownload(merged.blob, finalName)
      statusSuccess.value = `${summary}，已下载文件：${finalName}`
      ElMessage.success(summary)
    } else {
      const prefix = normalizeFolderPrefix(targetFolder.value)
      const targetKey = prefix ? `${prefix}/${finalName}` : finalName
      const contentType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      const [presigned] = await requestUploadUrls(password.value, [{ key: targetKey, contentType }])
      if (!presigned) throw new Error('未能获取 R2 上传链接')
      await uploadBlobToR2(presigned.url, merged.blob, presigned.contentType)
      statusSuccess.value = `${summary}，已保存到 R2：${targetKey}（Mac 后台将自动同步到本地 iCloud）`
      ElMessage.success('合并后的 Excel 已保存到 Cloudflare R2')
      emit('saved-to-r2')
    }
  } catch (err: any) {
    statusError.value = err?.message || '合并 Excel 失败'
  } finally {
    busy.value = false
    actionType.value = ''
  }
}
</script>
