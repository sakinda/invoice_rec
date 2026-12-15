<template>
  <el-dialog
    :model-value="modelValue"
    title="压缩 PDF"
    width="min(520px, 94vw)"
    :close-on-click-modal="!busy"
    :close-on-press-escape="!busy"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div v-if="file" class="flex flex-col gap-5 text-[15px] leading-relaxed text-[color:var(--rf-text)]">
      <!-- 核心信息：严格基线对齐 -->
      <div class="grid grid-cols-[72px_1fr] items-baseline gap-x-3 gap-y-3">
        <span class="text-[14px] text-[color:var(--rf-text-muted)]">原文件</span>
        <div class="min-w-0 flex items-baseline justify-between gap-2">
          <span class="font-medium break-all">{{ file.name }}</span>
          <span
            v-if="file.size"
            class="shrink-0 text-[14px] text-[color:var(--rf-text-muted)] tabular-nums"
          >
            {{ formatFileSize(file.size) }}
          </span>
        </div>

        <span class="text-[14px] text-[color:var(--rf-text-muted)]">保存为</span>
        <span class="font-medium break-all text-[color:var(--rf-text)]">
          {{ targetFilename }}
        </span>

        <span class="text-[14px] text-[color:var(--rf-text-muted)]">路径</span>
        <span class="text-[14px] text-[color:var(--rf-text-muted)] break-all">
          {{ targetFolderLabel }}
        </span>

        <span class="text-[14px] text-[color:var(--rf-text-muted)]">档位</span>
        <div>
          <el-radio-group v-model="preset" :disabled="busy">
            <el-radio-button label="light">高清轻压</el-radio-button>
            <el-radio-button label="balanced">标准均衡</el-radio-button>
            <el-radio-button label="strong">强力压缩</el-radio-button>
          </el-radio-group>
        </div>
      </div>

      <!-- 进度区 -->
      <div v-if="busy" class="flex flex-col gap-2 pt-1">
        <div class="flex items-baseline justify-between text-[14px] text-[color:var(--rf-text-muted)]">
          <span>{{ statusText }}</span>
          <span class="tabular-nums">{{ progressPercent }}%</span>
        </div>
        <el-progress :percentage="progressPercent" :show-text="false" :stroke-width="6" />
      </div>

      <!-- 压缩结果区（低饱和中性卡片） -->
      <div
        v-else-if="result"
        class="rounded-xl border border-[color:var(--rf-border)] bg-[color:var(--rf-surface)] px-4 py-3.5 flex flex-col gap-2"
      >
        <div class="flex items-baseline justify-between gap-2 flex-wrap">
          <span class="font-semibold tabular-nums">
            {{ formatFileSize(result.originalSize) }} → {{ formatFileSize(result.compressedSize) }}
          </span>
          <span class="text-[14px] font-medium tabular-nums text-[color:var(--rf-text-muted)]">
            {{ result.savedBytes > 0 ? `减少 ${result.savedPercent.toFixed(1)}%` : '体积未减小' }}
          </span>
        </div>

        <div v-if="savedToR2" class="text-[14px] text-[color:var(--rf-accent)] font-medium">
          已保存至原目录
        </div>
        <div v-else-if="needsConfirmLarger" class="text-[14px] text-[color:var(--rf-text-muted)]">
          压缩后未变小，可改用「强力压缩」或手动确认保存
        </div>
      </div>

      <!-- 错误提示 -->
      <div
        v-if="errorMsg"
        class="rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-[14px] text-[color:var(--rf-text)]"
      >
        {{ errorMsg }}
      </div>
    </div>

    <template #footer>
      <div class="flex items-center justify-end gap-2">
        <el-button :disabled="busy" @click="$emit('update:modelValue', false)">关闭</el-button>

        <el-button
          v-if="result && savedToR2"
          @click="downloadResult"
        >
          下载到本地
        </el-button>

        <el-button
          v-if="needsConfirmLarger && !savedToR2"
          :loading="busy"
          @click="uploadCompressedResult"
        >
          仍要保存
        </el-button>

        <el-button
          v-if="!savedToR2"
          type="primary"
          :loading="busy"
          @click="startCompress"
        >
          {{ result ? '重新压缩' : '开始压缩' }}
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import {
  fetchInvoiceFileUrl,
  formatFileSize,
  requestUploadUrls,
  uploadBlobToR2,
  type InvoiceTreeNode
} from '../lib/dashboard'
import {
  buildCompressedKey,
  compressPdfBuffer,
  type PdfCompressPreset,
  type PdfCompressResult
} from '../lib/pdfCompress'

const props = defineProps<{
  modelValue: boolean
  file: InvoiceTreeNode | null
  password: string
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', v: boolean): void
  (e: 'compressed-saved', targetKey: string): void
}>()

const preset = ref<PdfCompressPreset>('balanced')
const busy = ref(false)
const statusText = ref('')
const progressPercent = ref(0)
const result = ref<PdfCompressResult | null>(null)
const savedToR2 = ref(false)
const needsConfirmLarger = ref(false)
const errorMsg = ref('')

const targetKey = computed(() => (props.file ? buildCompressedKey(props.file.path) : ''))

const targetFilename = computed(() => {
  const key = targetKey.value
  const idx = key.lastIndexOf('/')
  return idx >= 0 ? key.slice(idx + 1) : key
})

const targetFolderLabel = computed(() => {
  const key = targetKey.value
  const idx = key.lastIndexOf('/')
  return idx > 0 ? key.slice(0, idx) : '根目录'
})

function resetState() {
  busy.value = false
  statusText.value = ''
  progressPercent.value = 0
  result.value = null
  savedToR2.value = false
  needsConfirmLarger.value = false
  errorMsg.value = ''
}

watch(
  () => [props.modelValue, props.file?.path],
  ([open]) => {
    if (open) {
      resetState()
    }
  }
)

async function uploadCompressedResult() {
  if (!result.value || !targetKey.value) return
  busy.value = true
  errorMsg.value = ''
  statusText.value = '正在保存至原目录...'
  progressPercent.value = 92

  try {
    const [presigned] = await requestUploadUrls(props.password, [
      { key: targetKey.value, contentType: 'application/pdf' }
    ])
    if (!presigned) throw new Error('未能获取上传链接')

    await uploadBlobToR2(presigned.url, result.value.blob, presigned.contentType)
    progressPercent.value = 100
    savedToR2.value = true
    needsConfirmLarger.value = false
    ElMessage.success(`已保存：${targetFilename.value}`)
    emit('compressed-saved', targetKey.value)
  } catch (err: any) {
    errorMsg.value = err?.message || '上传压缩文件失败'
  } finally {
    busy.value = false
  }
}

async function startCompress() {
  if (!props.file) return
  resetState()
  busy.value = true
  statusText.value = '正在读取原文件...'
  progressPercent.value = 8

  try {
    const fileInfo = await fetchInvoiceFileUrl(props.password, props.file.path, false)
    const resp = await fetch(fileInfo.url)
    if (!resp.ok) {
      throw new Error(`读取原 PDF 失败 (${resp.status})`)
    }
    const rawBytes = await resp.arrayBuffer()

    const compressed = await compressPdfBuffer(rawBytes, {
      preset: preset.value,
      onProgress: ({ currentPage, totalPages }) => {
        statusText.value = `正在压缩第 ${currentPage} / ${totalPages} 页...`
        progressPercent.value = Math.min(
          88,
          12 + Math.round((currentPage / Math.max(1, totalPages)) * 76)
        )
      }
    })

    result.value = compressed

    if (compressed.compressedSize < compressed.originalSize) {
      await uploadCompressedResult()
    } else {
      needsConfirmLarger.value = true
      progressPercent.value = 100
      busy.value = false
    }
  } catch (err: any) {
    errorMsg.value = err?.message || 'PDF 压缩失败'
    busy.value = false
  }
}

function downloadResult() {
  if (!result.value) return
  const url = URL.createObjectURL(result.value.blob)
  const a = document.createElement('a')
  a.href = url
  a.download = targetFilename.value || 'compressed.pdf'
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
</script>
