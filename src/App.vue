<template>
  <div class="min-h-screen w-full max-w-full overflow-x-clip">
    <div class="rf-container mx-auto px-3 sm:px-5 md:px-6 py-4 md:py-6 pb-24 flex flex-col gap-4 md:gap-5">
      <div class="flex items-end justify-between gap-4">
        <div class="flex flex-col gap-1 min-w-0">
          <div class="text-[22px] md:text-[24px] leading-8 font-semibold tracking-[-0.01em] truncate">
            {{
              activeTab === 'process'
                ? '发票处理'
                : activeTab === 'dashboard'
                  ? '发票看板'
                  : activeTab === 'upload'
                    ? '快速上传'
                    : '系统设置'
            }}
          </div>
        </div>
        <div class="hidden md:flex text-xs text-[color:var(--rf-text-muted)] shrink-0">
          {{
            activeTab === 'dashboard'
              ? '云端 iCloud 镜像目录实时浏览'
              : activeTab === 'upload'
                ? '一键上传至 Cloudflare R2「上传」目录'
                : '仅在浏览器内完成处理'
          }}
        </div>
      </div>

      <!-- 处理 Tab：四步渐进式向导（PC 横向步骤条 + 移动端 iOS 顶栏进度条） -->
      <div v-show="activeTab === 'process'" class="flex flex-col gap-4 min-w-0">
        <!-- PC 端横向四步进度导航 -->
        <nav
          class="hidden md:flex items-center justify-between gap-2 bg-white border border-[color:var(--rf-border)] rounded-[12px] px-5 py-3 shadow-[var(--rf-shadow-card)]"
          aria-label="发票处理步骤"
        >
          <template v-for="(s, idx) in PROCESS_STEPS" :key="s.id">
            <button
              type="button"
              class="flex items-center gap-2.5 px-2.5 py-1.5 rounded-[9px] transition-colors text-left"
              :class="
                canJumpToStep(s.id)
                  ? 'hover:bg-[color:var(--rf-surface-low)] cursor-pointer'
                  : 'opacity-45 cursor-not-allowed'
              "
              :disabled="!canJumpToStep(s.id)"
              @click="goToStep(s.id)"
            >
              <span
                class="w-7 h-7 rounded-full inline-flex items-center justify-center text-[13px] font-bold tabular-nums shrink-0 border"
                :class="
                  currentStep === s.id
                    ? 'bg-[color:var(--rf-accent)] border-[color:var(--rf-accent)] text-white'
                    : isStepDone(s.id)
                      ? 'bg-blue-50 border-blue-300 text-blue-600'
                      : 'bg-white border-slate-300 text-[color:var(--rf-text-muted)]'
                "
              >
                {{ isStepDone(s.id) ? '✓' : s.id }}
              </span>
              <span class="flex flex-col min-w-0">
                <span class="text-[14px] font-semibold text-[color:var(--rf-text)] leading-tight whitespace-nowrap">
                  {{ s.title }}
                </span>
                <span class="text-[12px] text-[color:var(--rf-text-muted)] tabular-nums whitespace-nowrap">
                  {{ getStepSubtitle(s.id) }}
                </span>
              </span>
            </button>

            <div
              v-if="idx < PROCESS_STEPS.length - 1"
              class="flex-1 h-[1.5px] min-w-[16px]"
              :class="isStepDone(s.id) ? 'bg-blue-300' : 'bg-[color:var(--rf-border)]'"
            />
          </template>
        </nav>

        <!-- 移动端紧凑 iOS 向导进度条 -->
        <div class="flex md:hidden flex-col gap-2 bg-white border border-[color:var(--rf-border)] rounded-[12px] px-3 py-2.5 shadow-[var(--rf-shadow-card)]">
          <div class="flex items-center justify-between gap-2 flex-nowrap">
            <el-button
              size="small"
              class="!ml-0 shrink-0"
              :disabled="currentStep === 1"
              @click="goToStep((currentStep - 1) as ProcessStep)"
            >
              ← 上一步
            </el-button>
            <span class="text-[14px] font-semibold text-[color:var(--rf-text)] tabular-nums truncate">
              第 {{ currentStep }}/4 步 · {{ PROCESS_STEPS[currentStep - 1].mobileTitle }}
            </span>
            <span class="text-[12px] text-[color:var(--rf-text-muted)] tabular-nums shrink-0 whitespace-nowrap">
              {{ getStepSubtitle(currentStep) }}
            </span>
          </div>
          <div class="grid grid-cols-4 gap-1.5">
            <div
              v-for="s in PROCESS_STEPS"
              :key="s.id"
              class="h-1 rounded-full transition-colors"
              :class="
                s.id === currentStep
                  ? 'bg-[color:var(--rf-accent)]'
                  : s.id < currentStep
                    ? 'bg-blue-300'
                    : 'bg-[color:var(--rf-border)]'
              "
            />
          </div>
        </div>

        <!-- Step 1 & Step 2（共享 PdfSplitter 保活实例） -->
        <div v-show="currentStep === 1 || currentStep === 2" class="min-w-0">
          <PdfSplitter
            ref="splitterRef"
            :step="currentStep === 2 ? 2 : 1"
            @files-loaded="onFilesLoaded"
            @split-ready="onSplitReady"
            @back-to-import="currentStep = 1"
            @open-merger="mergerDialogVisible = true"
          />
        </div>

        <!-- Step 3：Gemini 识别与校对（v-show 保活，返回上一步不丢数据） -->
        <div v-show="currentStep === 3" class="min-w-0">
          <InvoiceProcessor
            :invoices="invoices"
            @back="currentStep = 2"
            @next="currentStep = 4"
          />
        </div>

        <!-- Step 4：保存与导出 -->
        <div v-show="currentStep === 4" class="min-w-0">
          <Exporter
            :invoices="invoices"
            :saved-summary="savedSummary"
            @back="currentStep = 3"
            @saved-r2="onSavedToR2"
            @go-dashboard="activeTab = 'dashboard'"
            @start-new="startNewBatch"
          />
        </div>

        <!-- 独立多 Excel 合并弹窗（Step 1 顶栏入口） -->
        <ExcelMergerDialog v-model="mergerDialogVisible" />
      </div>

      <div v-show="activeTab === 'dashboard'" class="min-w-0">
        <InvoiceDashboard :active="activeTab === 'dashboard'" />
      </div>

      <div v-show="activeTab === 'upload'" class="min-w-0">
        <QuickUploadPage />
      </div>

      <div v-show="activeTab === 'settings'" class="min-w-0">
        <SettingsPanel />
      </div>
    </div>

    <div class="rf-navbar">
      <div class="rf-container mx-auto px-3 sm:px-5 md:px-6 h-full flex items-center justify-center">
        <div class="rf-navbar__inner">
          <button
            class="rf-nav-item"
            :class="activeTab === 'process' ? 'rf-nav-item--active' : ''"
            type="button"
            @click="activeTab = 'process'"
          >
            处理
          </button>
          <button
            class="rf-nav-item"
            :class="activeTab === 'dashboard' ? 'rf-nav-item--active' : ''"
            type="button"
            @click="activeTab = 'dashboard'"
          >
            看板
          </button>
          <button
            class="rf-nav-item"
            :class="activeTab === 'upload' ? 'rf-nav-item--active' : ''"
            type="button"
            @click="activeTab = 'upload'"
          >
            上传
          </button>
          <button
            class="rf-nav-item"
            :class="activeTab === 'settings' ? 'rf-nav-item--active' : ''"
            type="button"
            @click="activeTab = 'settings'"
          >
            设置
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import SettingsPanel from './components/SettingsPanel.vue'
import PdfSplitter from './components/PdfSplitter.vue'
import InvoiceProcessor from './components/InvoiceProcessor.vue'
import Exporter from './components/Exporter.vue'
import ExcelMergerDialog from './components/ExcelMergerDialog.vue'
import InvoiceDashboard from './components/InvoiceDashboard.vue'
import QuickUploadPage from './components/QuickUploadPage.vue'
import type { SplitInvoice } from './lib/types'

type ProcessStep = 1 | 2 | 3 | 4

const PROCESS_STEPS: Array<{ id: ProcessStep; title: string; mobileTitle: string }> = [
  { id: 1, title: '导入', mobileTitle: '导入文件' },
  { id: 2, title: '整理', mobileTitle: '拆分与整理' },
  { id: 3, title: '识别', mobileTitle: 'Gemini 识别' },
  { id: 4, title: '保存', mobileTitle: '保存与导出' }
]

const activeTab = ref<'process' | 'dashboard' | 'upload' | 'settings'>('process')
const currentStep = ref<ProcessStep>(1)
const importInfo = ref<{ mode: 'single-pdf' | 'multi-files'; label: string; count: number } | null>(null)
const invoices = ref<SplitInvoice[]>([])
const savedSummary = ref('')
const mergerDialogVisible = ref(false)
const splitterRef = ref<InstanceType<typeof PdfSplitter> | null>(null)

const validExtractedCount = computed(
  () => invoices.value.filter(i => i.extract && !i.error).length
)

function canJumpToStep(stepId: ProcessStep): boolean {
  if (stepId === 1) return true
  if (stepId === 2) return importInfo.value !== null
  if (stepId === 3) return invoices.value.length > 0
  if (stepId === 4) return validExtractedCount.value > 0
  return false
}

function isStepDone(stepId: ProcessStep): boolean {
  if (stepId === 1) return importInfo.value !== null && currentStep.value > 1
  if (stepId === 2) return invoices.value.length > 0 && currentStep.value > 2
  if (stepId === 3) return validExtractedCount.value > 0 && currentStep.value > 3
  if (stepId === 4) return Boolean(savedSummary.value)
  return false
}

function getStepSubtitle(stepId: ProcessStep): string {
  if (stepId === 1) return importInfo.value ? importInfo.value.label : '待选择'
  if (stepId === 2) {
    if (invoices.value.length > 0) return `已生成 ${invoices.value.length} 份`
    return importInfo.value ? '待确认' : '未开始'
  }
  if (stepId === 3) {
    if (validExtractedCount.value > 0) return `${validExtractedCount.value}/${invoices.value.length} 已识别`
    return invoices.value.length > 0 ? '待识别' : '未开始'
  }
  if (stepId === 4) {
    if (savedSummary.value) return '已存云端'
    return validExtractedCount.value > 0 ? '待保存' : '未开始'
  }
  return ''
}

function goToStep(stepId: ProcessStep) {
  if (!canJumpToStep(stepId)) return
  currentStep.value = stepId
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function onFilesLoaded(payload: { mode: 'single-pdf' | 'multi-files'; label: string; count: number }) {
  importInfo.value = payload
  savedSummary.value = ''
  currentStep.value = 2
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function onSplitReady(payload: { invoices: SplitInvoice[] }) {
  invoices.value = payload.invoices
  savedSummary.value = ''
  currentStep.value = 3
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function onSavedToR2(summary: string) {
  savedSummary.value = summary
}

function startNewBatch() {
  splitterRef.value?.resetWorkspace()
  importInfo.value = null
  invoices.value = []
  savedSummary.value = ''
  currentStep.value = 1
  window.scrollTo({ top: 0, behavior: 'smooth' })
}
</script>
