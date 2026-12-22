<template>
  <el-card class="rf-card">
    <template #header>
      <!-- Step 1 顶栏 -->
      <div v-if="step === 1" class="flex items-center justify-between gap-2 flex-nowrap">
        <span class="truncate">1. 导入发票文件</span>
        <el-button size="small" class="!ml-0 shrink-0" @click="emit('open-merger')">
          合并 Excel
        </el-button>
      </div>

      <!-- Step 2 顶栏 -->
      <div v-else class="flex items-center justify-between gap-2 flex-nowrap">
        <div class="flex items-baseline gap-2 min-w-0">
          <span class="truncate">
            2. {{ fileItems.length > 0 ? '核对待处理文件' : '拆分与排序' }}
          </span>
          <span
            v-if="pages.length > 0"
            class="text-xs px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 font-semibold tabular-nums shrink-0 whitespace-nowrap"
          >
            {{ alivePageCount }} 页 → {{ displayGroups.length }} 份
          </span>
          <span
            v-else-if="fileItems.length > 0"
            class="text-xs px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 font-semibold tabular-nums shrink-0 whitespace-nowrap"
          >
            {{ activeFileCount }} / {{ fileItems.length }} 份
          </span>
        </div>

        <el-button
          size="small"
          class="!ml-0 shrink-0"
          :disabled="busy"
          @click="emit('back-to-import')"
        >
          重新选择
        </el-button>
      </div>
    </template>

    <div class="flex flex-col gap-4 min-w-0">
      <input
        ref="fileInput"
        class="hidden"
        type="file"
        multiple
        accept="application/pdf,.pdf,.zip,.7z,.rar,.tar,.tgz,.gz,.bz2,.xz"
        @change="onPickPdf"
      />
      <input
        ref="folderInput"
        class="hidden"
        type="file"
        webkitdirectory
        directory
        multiple
        @change="onPickPdf"
      />

      <!-- ==================== Step 1：导入主视图 ==================== -->
      <template v-if="step === 1">
        <div
          class="rf-dropzone px-5 py-9 md:py-12 flex flex-col items-center justify-center text-center gap-4 transition-colors"
          :class="isDraggingOver ? 'bg-blue-50/60 border-blue-500' : ''"
          @dragover.prevent="isDraggingOver = true"
          @dragleave.prevent="isDraggingOver = false"
          @drop.prevent="onDropFiles"
        >
          <div class="w-12 h-12 rounded-[14px] bg-blue-50 text-blue-600 flex items-center justify-center text-2xl font-semibold">
            +
          </div>
          <div class="flex flex-col gap-1 max-w-md">
            <div class="text-[16px] font-semibold text-[color:var(--rf-text)]">
              选择 PDF、文件夹或压缩包
            </div>
            <div class="text-[14px] text-[color:var(--rf-text-muted)]">
              支持多页扫描件拆分，以及 ZIP / 7Z / RAR 自动解压
            </div>
          </div>
          <div class="flex items-center justify-center gap-2.5 flex-wrap pt-1">
            <el-button type="primary" size="large" :loading="busy" @click="openPicker">
              选择文件
            </el-button>
            <el-button size="large" :disabled="busy" @click="openFolderPicker">
              选择文件夹
            </el-button>
          </div>
        </div>

        <div
          v-if="scanStatus"
          class="rounded-xl border border-[color:var(--rf-border)] bg-[color:var(--rf-surface-low)] px-4 py-3 text-[14px] text-[color:var(--rf-text-muted)] flex items-center gap-2.5"
        >
          <span class="w-4 h-4 rounded-full border-2 border-[color:var(--rf-accent)] border-t-transparent animate-spin shrink-0" />
          <span class="truncate">{{ scanStatus }}</span>
        </div>

        <div
          v-if="importWarnings.length > 0"
          class="rounded-xl border border-[color:var(--rf-border)] bg-[color:var(--rf-surface-low)] px-4 py-3 text-[14px] text-[color:var(--rf-text-muted)] flex flex-col gap-1"
        >
          <div v-for="(w, idx) in importWarnings" :key="idx" class="break-all">{{ w }}</div>
        </div>
      </template>

      <!-- ==================== Step 2：整理与拆分视图 ==================== -->
      <template v-else>
        <div
          v-if="importWarnings.length > 0"
          class="rounded-xl border border-[color:var(--rf-border)] bg-[color:var(--rf-surface-low)] px-4 py-3 text-[14px] text-[color:var(--rf-text-muted)] flex flex-col gap-1"
        >
          <div v-for="(w, idx) in importWarnings" :key="idx" class="break-all">{{ w }}</div>
        </div>

        <!-- 多文件 / 文件夹 / 压缩包核对清单 -->
        <div v-if="fileItems.length > 0" class="flex flex-col gap-3">
          <div class="border rounded-[12px] p-3 bg-[color:var(--rf-surface-low)] flex flex-col gap-2 max-h-[420px] overflow-y-auto">
            <div
              v-for="it in fileItems"
              :key="it.id"
              class="flex items-center justify-between gap-3 border rounded-[12px] px-3.5 py-2.5 bg-white"
              :class="it.deleted ? 'opacity-40' : ''"
            >
              <div class="min-w-0 flex-1">
                <div class="text-[15px] font-medium truncate" :title="it.file.name">{{ it.file.name }}</div>
                <div
                  v-if="it.sourcePath && it.sourcePath !== it.file.name"
                  class="text-[13px] text-[color:var(--rf-text-muted)] truncate mt-0.5"
                  :title="it.sourcePath"
                >
                  {{ it.sourcePath }}
                </div>
              </div>
              <el-button size="small" class="shrink-0" @click="toggleFileDelete(it.id)">
                {{ it.deleted ? '恢复' : '移除' }}
              </el-button>
            </div>
          </div>

          <!-- Step 2 底部统一流转栏 -->
          <div class="pt-3 border-t border-[color:var(--rf-border)] flex items-center justify-between gap-2 flex-nowrap">
            <div class="flex items-center gap-2 shrink-0">
              <el-button size="default" class="!ml-0" :disabled="busy" @click="emit('back-to-import')">
                ← 返回导入
              </el-button>
              <el-button
                v-if="activeFileCount < fileItems.length"
                size="default"
                class="!ml-0 hidden sm:inline-flex"
                :disabled="busy"
                @click="resetAll"
              >
                恢复全部
              </el-button>
            </div>
            <el-button
              type="primary"
              size="default"
              class="!ml-0 shrink-0"
              :loading="busy"
              :disabled="busy || activeFileCount === 0"
              @click="confirmSplit"
            >
              确认并进入识别 ({{ activeFileCount }} 份) →
            </el-button>
          </div>
        </div>

        <!-- 单文件多页拆分模式（分组容器 + 页间缝合线） -->
        <template v-else-if="pages.length > 0">
          <!-- 快捷控制栏 -->
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-1.5 flex-wrap">
              <el-button size="small" class="!ml-0" :disabled="busy" @click="splitAll">
                全部拆开
              </el-button>
              <el-button size="small" class="!ml-0" :disabled="busy" @click="mergeAll">
                全部合并
              </el-button>
              <el-button size="small" class="!ml-0" :disabled="busy" @click="resetAll">
                重置
              </el-button>
            </div>

            <div
              v-if="fileName"
              class="text-[13px] text-[color:var(--rf-text-muted)] truncate max-w-full sm:max-w-[320px]"
              :title="fileName"
            >
              {{ fileName }}
            </div>
          </div>

          <!-- 所见即所得分组工作区 -->
          <div
            ref="workspaceRoot"
            class="border border-[color:var(--rf-border)] rounded-[12px] p-2.5 sm:p-4 bg-[color:var(--rf-surface-low)] min-w-0"
          >
            <div
              v-if="displayGroups.length === 0"
              class="py-10 text-center text-[14px] text-[color:var(--rf-text-muted)]"
            >
              当前所有页面均已移除，可在下方点击恢复。
            </div>

            <div v-else :key="sortableRenderKey" class="rf-groups-flow">
              <div
                v-for="(group, gIdx) in displayGroups"
                :key="group.key"
                class="rf-group-unit"
              >
                <!-- 单个发票分组容器 -->
                <div
                  class="rf-invoice-group"
                  :class="{
                    'is-merged': group.pages.length > 1,
                    'is-merge-preview': hoverMergeIdx === gIdx || hoverMergeIdx === gIdx - 1
                  }"
                >
                  <div class="rf-group-header">
                    <div class="rf-group-badge">
                      <span>第 {{ gIdx + 1 }} 份</span>
                      <span class="rf-group-pages-count">{{ group.pages.length }} 页</span>
                    </div>
                  </div>

                  <!-- 组内页面列表（PC 横排 / 移动端纵排） -->
                  <div class="rf-group-pages" :data-group-index="gIdx">
                    <template v-for="(p, pIdx) in group.pages" :key="p.id">
                      <div class="rf-page-card" :data-page-id="p.id">
                        <div class="rf-page-top">
                          <span
                            class="rf-page-num rf-page-drag"
                            :title="isMobile ? '' : '拖拽可调整顺序'"
                          >
                            <span v-if="!isMobile" class="rf-drag-dots" aria-hidden="true">⋮⋮</span>
                            原第 {{ p.originalIndex + 1 }} 页
                          </span>

                          <div class="rf-page-actions">
                            <button
                              type="button"
                              class="rf-icon-btn"
                              :disabled="aliveIndexMap.get(p.id) === 0"
                              :title="isMobile ? '上移一页' : '前移一页'"
                              @click="moveAlivePage(p.id, -1)"
                            >
                              {{ isMobile ? '↑' : '←' }}
                            </button>
                            <button
                              type="button"
                              class="rf-icon-btn"
                              :disabled="aliveIndexMap.get(p.id) === alivePageCount - 1"
                              :title="isMobile ? '下移一页' : '后移一页'"
                              @click="moveAlivePage(p.id, 1)"
                            >
                              {{ isMobile ? '↓' : '→' }}
                            </button>
                            <button
                              type="button"
                              class="rf-icon-btn rf-icon-btn--danger"
                              @click="toggleDelete(p.id)"
                            >
                              移除
                            </button>
                          </div>
                        </div>

                        <button
                          type="button"
                          class="rf-thumb-btn"
                          :disabled="!p.thumbUrl"
                          title="点击放大预览"
                          @click="openZoomPreview(p)"
                        >
                          <img
                            v-if="p.thumbUrl"
                            :src="p.thumbUrl"
                            :alt="`第 ${p.originalIndex + 1} 页`"
                            class="w-full h-auto block rounded-[6px]"
                          />
                          <div
                            v-else
                            class="w-full aspect-[3/4] bg-slate-100 animate-pulse rounded-[6px]"
                          />
                        </button>
                      </div>

                      <!-- 组内两页之间的蓝色实线桥：点击拆开 -->
                      <div v-if="pIdx < group.pages.length - 1" class="rf-intra-seam">
                        <button
                          type="button"
                          class="rf-seam-pill rf-seam-pill--split"
                          @click="toggleBreakAfter(p.id)"
                        >
                          {{ isMobile ? '✂ 从此处拆开' : '✂ 拆开' }}
                        </button>
                      </div>
                    </template>
                  </div>
                </div>

                <!-- 两个独立分组框之间的虚线分割缝：点击合并 -->
                <div
                  v-if="gIdx < displayGroups.length - 1"
                  class="rf-inter-seam"
                  @mouseenter="hoverMergeIdx = gIdx"
                  @mouseleave="hoverMergeIdx = null"
                >
                  <button
                    type="button"
                    class="rf-seam-pill rf-seam-pill--merge"
                    @click="toggleBreakAfter(group.pages[group.pages.length - 1].id)"
                  >
                    {{ isMobile ? '＋ 合并为同一份' : '＋ 合并' }}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- 已移除页面回收栏 -->
          <div
            v-if="deletedPages.length > 0"
            class="rounded-[10px] border border-[color:var(--rf-border)] bg-[color:var(--rf-surface)] px-3.5 py-2.5 flex items-center justify-between gap-2.5 flex-wrap"
          >
            <div class="flex items-center gap-2 flex-wrap min-w-0">
              <span class="text-[13px] font-semibold text-[color:var(--rf-text-muted)] shrink-0">
                已移除 ({{ deletedPages.length }} 页)
              </span>
              <button
                v-for="dp in deletedPages"
                :key="dp.id"
                type="button"
                class="px-2.5 py-1 rounded-full border border-[color:var(--rf-border)] bg-white text-[13px] text-[color:var(--rf-text-muted)] hover:border-[color:var(--rf-accent)] hover:text-blue-600 transition-colors tabular-nums"
                @click="toggleDelete(dp.id)"
              >
                恢复 原第 {{ dp.originalIndex + 1 }} 页
              </button>
            </div>
            <button
              type="button"
              class="text-[13px] font-medium text-blue-600 hover:underline shrink-0"
              @click="restoreAllDeleted"
            >
              全部恢复
            </button>
          </div>

          <!-- Step 2 底部统一流转栏 -->
          <div class="pt-3 border-t border-[color:var(--rf-border)] flex items-center justify-between gap-2 flex-nowrap">
            <el-button size="default" class="!ml-0 shrink-0" :disabled="busy" @click="emit('back-to-import')">
              ← 返回导入
            </el-button>
            <el-button
              type="primary"
              size="default"
              class="!ml-0 shrink-0"
              :loading="busy"
              :disabled="busy || displayGroups.length === 0"
              @click="confirmSplit"
            >
              确认并进入识别 ({{ displayGroups.length }} 份) →
            </el-button>
          </div>
        </template>
      </template>
    </div>

    <!-- 单页高清放大预览弹窗 -->
    <el-dialog
      v-model="zoomDialogVisible"
      :title="zoomPage ? `原第 ${zoomPage.originalIndex + 1} 页预览` : '页面预览'"
      :width="isMobile ? '96%' : 'min(90vw, 760px)'"
      :lock-scroll="false"
      append-to-body
    >
      <div v-if="zoomPage?.thumbUrl" class="flex justify-center bg-[color:var(--rf-surface-low)] rounded-[10px] p-2 max-h-[75vh] overflow-y-auto">
        <img
          :src="zoomPage.thumbUrl"
          :alt="`原第 ${zoomPage.originalIndex + 1} 页`"
          class="max-w-full h-auto rounded-[6px] shadow-xs bg-white"
        />
      </div>
    </el-dialog>
  </el-card>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Sortable from 'sortablejs'
import { ElMessage } from 'element-plus'
import { loadPdfPageCount, renderPdfPageToCanvas, splitPdfByGroups } from '../lib/pdf'
import { collectPdfsRecursively } from '../lib/archiveImport'
import type { SplitInvoice } from '../lib/types'

function newId(): string {
  const c = (globalThis as any).crypto
  if (c?.randomUUID) return c.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function isPdfBytes(bytes: ArrayBuffer): boolean {
  const u8 = new Uint8Array(bytes.slice(0, 4))
  return u8[0] === 0x25 && u8[1] === 0x50 && u8[2] === 0x44 && u8[3] === 0x46
}

type PageItem = {
  id: string
  originalIndex: number
  deleted: boolean
  breakAfter: boolean
  thumbUrl: string
}

type FileItem = {
  id: string
  file: File
  sourcePath: string
  deleted: boolean
}

const props = withDefaults(
  defineProps<{
    step?: 1 | 2
  }>(),
  { step: 1 }
)

const emit = defineEmits<{
  (e: 'files-loaded', payload: { mode: 'single-pdf' | 'multi-files'; label: string; count: number }): void
  (e: 'split-ready', payload: { invoices: SplitInvoice[]; sourceName: string; pdfBytes?: ArrayBuffer }): void
  (e: 'back-to-import'): void
  (e: 'open-merger'): void
}>()

const isDraggingOver = ref(false)

const fileName = ref('')
const pdfBytes = ref<ArrayBuffer | null>(null)
const pages = ref<PageItem[]>([])
const busy = ref(false)
const scanStatus = ref('')
const importWarnings = ref<string[]>([])
const fileInput = ref<HTMLInputElement | null>(null)
const folderInput = ref<HTMLInputElement | null>(null)
const workspaceRoot = ref<HTMLElement | null>(null)

const fileItems = ref<FileItem[]>([])
const hoverMergeIdx = ref<number | null>(null)
const sortableRenderKey = ref(0)
let sortables: any[] = []

// 放大预览弹窗
const zoomDialogVisible = ref(false)
const zoomPage = ref<PageItem | null>(null)

// 响应式断点检测（< 640px 切换为移动端纵向堆叠与大热区横条）
const isMobile = ref(false)
let mql: MediaQueryList | null = null

function updateIsMobile() {
  isMobile.value = mql ? mql.matches : window.innerWidth < 640
}

onMounted(() => {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    mql = window.matchMedia('(max-width: 639px)')
    updateIsMobile()
    mql.addEventListener?.('change', updateIsMobile)
  }
})

const activeFileCount = computed(() => fileItems.value.filter(it => !it.deleted).length)
const alivePages = computed(() => pages.value.filter(p => !p.deleted))
const deletedPages = computed(() => pages.value.filter(p => p.deleted))
const alivePageCount = computed(() => alivePages.value.length)

const aliveIndexMap = computed(() => {
  const m = new Map<string, number>()
  alivePages.value.forEach((p, idx) => m.set(p.id, idx))
  return m
})

const displayGroups = computed(() => {
  const alive = alivePages.value
  const out: Array<{ key: string; pages: PageItem[] }> = []
  let cur: PageItem[] = []
  for (let i = 0; i < alive.length; i++) {
    const p = alive[i]
    cur.push(p)
    if (p.breakAfter || i === alive.length - 1) {
      out.push({
        key: cur.map(x => x.id).join('_'),
        pages: cur
      })
      cur = []
    }
  }
  return out
})

const groups = computed<number[][]>(() =>
  displayGroups.value.map(g => g.pages.map(p => p.originalIndex))
)

function destroySortables() {
  for (const s of sortables) {
    s.destroy()
  }
  sortables = []
}

function initSortables() {
  destroySortables()
  if (isMobile.value || !workspaceRoot.value) return

  const containers = Array.from(
    workspaceRoot.value.querySelectorAll('.rf-group-pages')
  ) as HTMLElement[]

  for (const el of containers) {
    const instance = new Sortable(el, {
      group: 'pdf-pages',
      animation: 150,
      draggable: '.rf-page-card',
      handle: '.rf-page-drag',
      onEnd: () => {
        if (!workspaceRoot.value) return
        const groupEls = Array.from(
          workspaceRoot.value.querySelectorAll('.rf-group-pages')
        ) as HTMLElement[]

        const pageMap = new Map(pages.value.map(p => [p.id, p] as const))
        const nextAlive: PageItem[] = []

        for (const gEl of groupEls) {
          const cards = Array.from(
            gEl.querySelectorAll('.rf-page-card[data-page-id]')
          ) as HTMLElement[]
          const ids = cards.map(c => c.dataset.pageId || '').filter(Boolean)
          ids.forEach((id, idx) => {
            const item = pageMap.get(id)
            if (!item) return
            // 保持目标分组内部相连，分组末尾断开
            item.breakAfter = idx === ids.length - 1
            nextAlive.push(item)
          })
        }

        if (nextAlive.length === alivePages.value.length) {
          const deleted = pages.value.filter(p => p.deleted)
          pages.value = [...nextAlive, ...deleted]
          sortableRenderKey.value++
        }
      }
    })
    sortables.push(instance)
  }
}

watch(
  [() => displayGroups.value.map(g => g.key).join('|'), isMobile, sortableRenderKey],
  async () => {
    await nextTick()
    initSortables()
  }
)

async function loadFile(f: File, inputEl?: HTMLInputElement) {
  const name = (f.name ?? '').toLowerCase()
  const looksLikePdfByMeta =
    f.type === 'application/pdf' || f.type.includes('pdf') || name.endsWith('.pdf')
  if (!looksLikePdfByMeta) {
    ElMessage.error('请选择 PDF 文件')
    if (inputEl) inputEl.value = ''
    return
  }

  busy.value = true
  try {
    fileName.value = f.name
    pages.value = []
    pdfBytes.value = null
    hoverMergeIdx.value = null

    const bytes = await f.arrayBuffer()
    if (!isPdfBytes(bytes)) {
      ElMessage.error('文件不是有效的 PDF')
      if (inputEl) inputEl.value = ''
      return
    }

    pdfBytes.value = bytes

    const n = await loadPdfPageCount(bytes)
    const list: PageItem[] = []
    for (let i = 0; i < n; i++) {
      list.push({
        id: newId(),
        originalIndex: i,
        deleted: false,
        breakAfter: true,
        thumbUrl: ''
      })
    }
    pages.value = list
    emit('files-loaded', {
      mode: 'single-pdf',
      label: `${n} 页 PDF`,
      count: n
    })

    await nextTick()
    initSortables()
    await renderThumbs()
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    ElMessage.error(msg || '处理 PDF 失败')
    pages.value = []
    pdfBytes.value = null
    fileName.value = ''
    if (inputEl) inputEl.value = ''
  } finally {
    busy.value = false
  }
}

async function handleSelectedFiles(files: File[], inputEl?: HTMLInputElement) {
  if (files.length === 0) return

  busy.value = true
  scanStatus.value = '正在扫描文件...'
  importWarnings.value = []

  try {
    const result = await collectPdfsRecursively(files, p => {
      scanStatus.value = p.message
    })

    importWarnings.value = result.warnings

    if (result.pdfs.length === 0) {
      ElMessage.error('未找到有效的 PDF 文件')
      if (inputEl) inputEl.value = ''
      return
    }

    if (result.archiveCount > 0) {
      ElMessage.success(
        `已扫描并解压 ${result.archiveCount} 个压缩包，共找到 ${result.pdfs.length} 份 PDF`
      )
    }

    if (result.pdfs.length === 1) {
      fileItems.value = []
      scanStatus.value = ''
      await loadFile(result.pdfs[0].file, inputEl)
      if (inputEl) inputEl.value = ''
      return
    }

    fileName.value = ''
    pages.value = []
    pdfBytes.value = null
    fileItems.value = result.pdfs.map(item => ({
      id: newId(),
      file: item.file,
      sourcePath: item.sourcePath,
      deleted: false
    }))
    emit('files-loaded', {
      mode: 'multi-files',
      label: `${result.pdfs.length} 份文件`,
      count: result.pdfs.length
    })
    if (inputEl) inputEl.value = ''
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    ElMessage.error(msg || '读取文件或解压失败')
    if (inputEl) inputEl.value = ''
  } finally {
    scanStatus.value = ''
    busy.value = false
  }
}

async function onPickPdf(e: Event) {
  const input = e.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  await handleSelectedFiles(files, input)
}

async function onDropFiles(e: DragEvent) {
  isDraggingOver.value = false
  if (busy.value) return
  const files = Array.from(e.dataTransfer?.files ?? [])
  await handleSelectedFiles(files)
}

function openPicker() {
  fileInput.value?.click()
}

function openFolderPicker() {
  folderInput.value?.click()
}

async function renderThumbs() {
  const bytes = pdfBytes.value
  if (!bytes) return

  // 使用清晰度兼顾卡片与放大预览的分辨率
  const targetWidth = 640
  const pixelRatio = Math.min(2, window.devicePixelRatio || 1)

  for (const p of pages.value) {
    if (pdfBytes.value !== bytes) break
    const canvas = await renderPdfPageToCanvas({
      pdfBytes: bytes,
      pageNumber1: p.originalIndex + 1,
      maxWidth: targetWidth,
      pixelRatio,
      maxRenderScale: 3
    })
    p.thumbUrl = canvas.toDataURL('image/png')
  }
}

function toggleBreakAfter(id: string) {
  const p = pages.value.find(x => x.id === id)
  if (!p) return
  p.breakAfter = !p.breakAfter
  hoverMergeIdx.value = null
}

function toggleDelete(id: string) {
  const p = pages.value.find(x => x.id === id)
  if (!p) return
  p.deleted = !p.deleted
  hoverMergeIdx.value = null
}

function restoreAllDeleted() {
  pages.value.forEach(p => {
    p.deleted = false
  })
}

function moveAlivePage(id: string, delta: number) {
  const alive = alivePages.value
  const idx = alive.findIndex(p => p.id === id)
  const targetIdx = idx + delta
  if (idx < 0 || targetIdx < 0 || targetIdx >= alive.length) return

  const a = alive[idx]
  const b = alive[targetIdx]
  const realA = pages.value.indexOf(a)
  const realB = pages.value.indexOf(b)
  if (realA < 0 || realB < 0) return

  // 交换位置时保持各自所在槽位的分组边界，避免意外粘连或断裂
  const breakA = a.breakAfter
  const breakB = b.breakAfter
  a.breakAfter = breakB
  b.breakAfter = breakA

  const next = [...pages.value]
  next[realA] = b
  next[realB] = a
  pages.value = next
}

function splitAll() {
  pages.value.forEach(p => {
    p.breakAfter = true
  })
  hoverMergeIdx.value = null
}

function mergeAll() {
  pages.value.forEach(p => {
    p.breakAfter = false
  })
  hoverMergeIdx.value = null
}

function resetAll() {
  if (fileItems.value.length > 0) {
    fileItems.value = fileItems.value.map(it => ({ ...it, deleted: false }))
    return
  }
  const sorted = [...pages.value].sort((a, b) => a.originalIndex - b.originalIndex)
  sorted.forEach(p => {
    p.deleted = false
    p.breakAfter = true
  })
  pages.value = sorted
  hoverMergeIdx.value = null
}

function toggleFileDelete(id: string) {
  const it = fileItems.value.find(x => x.id === id)
  if (!it) return
  it.deleted = !it.deleted
}

function openZoomPreview(p: PageItem) {
  if (!p.thumbUrl) return
  zoomPage.value = p
  zoomDialogVisible.value = true
}

async function confirmSplit() {
  if (fileItems.value.length > 0) {
    const alive = fileItems.value.filter(it => !it.deleted)
    if (alive.length === 0) {
      ElMessage.error('没有可导入的文件')
      return
    }

    const invoices: SplitInvoice[] = alive.map((it, idx) => ({
      id: newId(),
      pagesOriginal: [idx],
      pdfBlob: it.file,
      filenameSuggested: it.file.name
    }))

    emit('split-ready', { invoices, sourceName: 'multiple' })
    ElMessage.success(`已导入 ${invoices.length} 份发票`)
    return
  }

  const bytes = pdfBytes.value
  if (!bytes) return
  if (!groups.value.length) {
    ElMessage.error('没有可生成的分组')
    return
  }

  busy.value = true
  try {
    const parts = await splitPdfByGroups({ pdfBytes: bytes, groups: groups.value })
    const invoices: SplitInvoice[] = parts.map((u8, idx) => {
      const copy = new Uint8Array(u8.byteLength)
      copy.set(u8)
      return {
        id: newId(),
        pagesOriginal: groups.value[idx],
        pdfBlob: new Blob([copy.buffer], { type: 'application/pdf' })
      }
    })
    emit('split-ready', { pdfBytes: bytes, invoices, sourceName: fileName.value || 'source.pdf' })
    ElMessage.success(`已生成 ${invoices.length} 份单发票 PDF`)
  } finally {
    busy.value = false
  }
}

function resetWorkspace() {
  destroySortables()
  fileName.value = ''
  pdfBytes.value = null
  pages.value = []
  fileItems.value = []
  importWarnings.value = []
  scanStatus.value = ''
  hoverMergeIdx.value = null
}

defineExpose({ resetWorkspace })

onBeforeUnmount(() => {
  destroySortables()
  mql?.removeEventListener?.('change', updateIsMobile)
})
</script>

<style scoped>
/* ==================== PC 大屏：流式分组容器 ==================== */
.rf-groups-flow {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  row-gap: 16px;
  column-gap: 0;
  min-width: 0;
}

.rf-group-unit {
  display: inline-flex;
  align-items: stretch;
  max-width: 100%;
  min-width: 0;
}

.rf-invoice-group {
  background: var(--rf-surface-card);
  border: 1.5px solid var(--rf-border);
  border-radius: 14px;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-width: 100%;
  min-width: 0;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background-color 0.15s ease;
}

.rf-invoice-group.is-merged {
  border-color: #93c5fd;
  background: #fbfdff;
  box-shadow: 0 2px 8px rgba(59, 130, 246, 0.08);
}

.rf-invoice-group.is-merge-preview {
  border-color: var(--rf-accent);
  border-style: dashed;
  background: #eff6ff;
}

.rf-group-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 2px;
}

.rf-group-badge {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  font-size: 14px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--rf-text);
}

.rf-invoice-group.is-merged .rf-group-badge {
  color: #2563eb;
}

.rf-group-pages-count {
  font-size: 12px;
  font-weight: 600;
  color: var(--rf-text-muted);
  background: var(--rf-surface-low);
  padding: 1px 7px;
  border-radius: 999px;
}

.rf-invoice-group.is-merged .rf-group-pages-count {
  color: #2563eb;
  background: #eff6ff;
}

.rf-group-pages {
  display: flex;
  align-items: stretch;
  flex-wrap: wrap;
  gap: 0;
  min-width: 0;
}

.rf-page-card {
  width: 184px;
  background: var(--rf-surface-card);
  border: 1px solid var(--rf-border);
  border-radius: 10px;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.rf-invoice-group.is-merged .rf-page-card {
  border-color: #dbeafe;
}

.rf-page-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  min-width: 0;
}

.rf-page-num {
  font-size: 13px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--rf-text-muted);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
  cursor: grab;
  user-select: none;
}

.rf-drag-dots {
  color: #94a3b8;
  font-size: 12px;
  letter-spacing: -1px;
}

.rf-page-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.rf-icon-btn {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--rf-text-muted);
  font-size: 13px;
  font-weight: 600;
  padding: 3px 6px;
  border-radius: 6px;
  cursor: pointer;
  line-height: 1.2;
}

.rf-icon-btn:hover:not(:disabled) {
  background: var(--rf-surface-low);
  color: var(--rf-text);
}

.rf-icon-btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.rf-icon-btn--danger:hover:not(:disabled) {
  background: #fef2f2;
  color: #dc2626;
}

.rf-thumb-btn {
  appearance: none;
  border: 1px solid var(--rf-border);
  background: #ffffff;
  padding: 0;
  border-radius: 7px;
  overflow: hidden;
  cursor: zoom-in;
  width: 100%;
  display: block;
}

.rf-thumb-btn:hover {
  border-color: var(--rf-accent);
}

/* ==================== 组内页间连接桥（拆开） ==================== */
.rf-intra-seam {
  width: 48px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  position: relative;
  flex-shrink: 0;
}

.rf-intra-seam::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  height: 2px;
  background: #93c5fd;
  z-index: 0;
}

/* ==================== 组间虚线分割缝（合并） ==================== */
.rf-inter-seam {
  width: 60px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  position: relative;
  flex-shrink: 0;
}

.rf-inter-seam::before {
  content: '';
  position: absolute;
  top: 12px;
  bottom: 12px;
  left: 50%;
  border-left: 1.5px dashed #cbd5e1;
  z-index: 0;
}

.rf-seam-pill {
  position: relative;
  z-index: 1;
  appearance: none;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: var(--rf-text-muted);
  font-size: 12px;
  font-weight: 600;
  padding: 5px 8px;
  border-radius: 999px;
  cursor: pointer;
  white-space: nowrap;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
  transition: all 0.15s ease;
}

.rf-seam-pill--split {
  border-color: #93c5fd;
  color: #2563eb;
}

.rf-seam-pill--split:hover {
  background: var(--rf-accent);
  border-color: var(--rf-accent);
  color: #ffffff;
}

.rf-seam-pill--merge:hover {
  border-color: var(--rf-accent);
  color: #2563eb;
  background: #eff6ff;
}

/* ==================== 移动端 (< 640px)：单列纵向堆叠 + 大热区横条 ==================== */
@media (max-width: 639px) {
  .rf-groups-flow {
    flex-direction: column;
    flex-wrap: nowrap;
    row-gap: 0;
  }

  .rf-group-unit {
    display: flex;
    flex-direction: column;
    width: 100%;
  }

  .rf-invoice-group {
    width: 100%;
    padding: 10px;
  }

  .rf-group-pages {
    flex-direction: column;
    flex-wrap: nowrap;
    width: 100%;
  }

  .rf-page-card {
    width: 100%;
    padding: 10px;
  }

  .rf-page-num {
    font-size: 14px;
    cursor: default;
  }

  .rf-icon-btn {
    font-size: 14px;
    padding: 5px 9px;
    border: 1px solid var(--rf-border);
    background: var(--rf-surface-card);
  }

  .rf-intra-seam {
    width: 100%;
    height: 42px;
    flex-direction: row;
  }

  .rf-intra-seam::before {
    left: 10px;
    right: 10px;
    top: 50%;
    height: 2px;
  }

  .rf-inter-seam {
    width: 100%;
    height: 46px;
    flex-direction: row;
  }

  .rf-inter-seam::before {
    top: 50%;
    bottom: auto;
    left: 8px;
    right: 8px;
    border-left: 0;
    border-top: 1.5px dashed #cbd5e1;
  }

  .rf-seam-pill {
    font-size: 14px;
    padding: 6px 16px;
  }
}
</style>
