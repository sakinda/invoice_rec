<template>
  <el-card class="rf-card">
    <template #header>PDF 预处理器（拆分/排序/删除）</template>

    <div class="flex flex-col gap-4">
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

      <div class="rf-dropzone p-5 md:p-6 flex items-center justify-between gap-4 flex-wrap">
        <div class="flex flex-col gap-1 min-w-0">
          <div class="text-[15px] font-medium text-[color:var(--rf-text)]">导入 PDF、文件夹或压缩包</div>
          <div class="text-[13px] text-[color:var(--rf-text-muted)]">支持递归遍历子目录及自动解压 ZIP / 7Z / RAR</div>
        </div>
        <div class="flex items-center gap-2 shrink-0 flex-nowrap">
          <el-button :disabled="busy" @click="openFolderPicker">选择文件夹</el-button>
          <el-button type="primary" :disabled="busy" @click="openPicker">选择文件</el-button>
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

      <div v-if="fileName" class="text-[14px] text-[color:var(--rf-text-muted)]">已选择：{{ fileName }}</div>

      <div v-if="fileItems.length > 0" class="flex flex-col gap-3">
        <div class="flex items-baseline justify-between gap-3 flex-nowrap">
          <div class="text-[15px] font-semibold">待导入发票</div>
          <div class="text-[14px] text-[color:var(--rf-text-muted)] tabular-nums shrink-0">
            {{ activeFileCount }} / {{ fileItems.length }} 份
          </div>
        </div>

        <div class="border rounded-[12px] p-3 bg-[color:var(--rf-surface-low)] flex flex-col gap-2 max-h-[380px] overflow-y-auto">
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

        <div class="flex items-center gap-2 flex-wrap">
          <el-button type="primary" :disabled="busy || activeFileCount === 0" @click="confirmSplit">
            确认导入 {{ activeFileCount }} 份发票
          </el-button>
          <el-button :disabled="busy" @click="resetAll">恢复全部</el-button>
        </div>
      </div>

      <div v-else-if="pages.length" class="flex items-center gap-2">
        <el-button type="primary" :disabled="busy" @click="confirmSplit">拆分 PDF</el-button>
        <el-button :disabled="busy" @click="resetAll">重置</el-button>
        <div class="text-xs text-gray-500">拖拽页面可排序；点击“剪断/缝合”控制分组；点击“删除”丢入垃圾桶</div>
      </div>

      <div v-if="pages.length" class="border rounded-[12px] p-3 md:p-4 bg-[color:var(--rf-surface-low)]">
        <div ref="sortableRoot" class="rf-thumb-grid">
          <div
            v-for="p in pages"
            :key="p.id"
            class="rf-thumb-card border rounded-[12px] p-3 md:p-4 bg-white shadow-[0px_1px_2px_rgba(15,23,42,0.04)]"
            :class="p.deleted ? 'opacity-40' : ''"
            :data-id="p.id"
          >
            <div class="text-xs text-gray-700 mb-2 flex items-center justify-between">
              <span>Page {{ p.originalIndex + 1 }}</span>
              <el-button size="small" type="danger" plain @click="toggleDelete(p.id)">
                {{ p.deleted ? '恢复' : '删除' }}
              </el-button>
            </div>
            <div class="w-full">
              <img v-if="p.thumbUrl" :src="p.thumbUrl" class="w-full h-auto rounded-[8px]" />
              <div v-else class="w-full aspect-[3/4] bg-gray-100 animate-pulse rounded-[8px]"></div>
            </div>

            <div class="mt-2 flex items-center justify-between" v-if="p.isLast !== true">
              <el-button size="small" @click="toggleBreakAfter(p.id)">
                {{ p.breakAfter ? '缝合' : '剪断' }}
              </el-button>
              <div class="text-xs text-gray-500">{{ p.breakAfter ? '断开' : '连接' }}</div>
            </div>
          </div>
        </div>
      </div>

      <div v-if="pages.length" class="text-sm">
        <div class="flex items-center justify-between gap-3">
          <div class="font-medium">逻辑分组</div>
          <div class="text-xs text-[color:var(--rf-text-muted)]">{{ groupsSummary }}</div>
        </div>
        <div class="mt-2 flex gap-2 overflow-x-auto pb-1">
          <el-tooltip v-for="(g, idx) in groups" :key="idx" placement="top" :content="formatGroupFull(g)">
            <div class="px-3 py-2 rounded-full border bg-white text-xs font-medium whitespace-nowrap">
              组{{ idx + 1 }}: {{ formatGroupCompact(g) }}
            </div>
          </el-tooltip>
        </div>
      </div>
    </div>
  </el-card>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, computed } from 'vue'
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
  isLast?: boolean
}

const emit = defineEmits<{
  (e: 'split-ready', payload: { invoices: SplitInvoice[]; sourceName: string; pdfBytes?: ArrayBuffer }): void
}>()

const fileName = ref('')
const pdfBytes = ref<ArrayBuffer | null>(null)
const pages = ref<PageItem[]>([])
const busy = ref(false)
const scanStatus = ref('')
const importWarnings = ref<string[]>([])
const fileInput = ref<HTMLInputElement | null>(null)
const folderInput = ref<HTMLInputElement | null>(null)

type FileItem = {
  id: string
  file: File
  sourcePath: string
  deleted: boolean
}

const selectedFiles = ref<File[]>([])
const activeFileIndex = ref(0)
const fileItems = ref<FileItem[]>([])

const activeFileCount = computed(() => fileItems.value.filter(it => !it.deleted).length)

const sortableRoot = ref<HTMLElement | null>(null)
let sortable: any = null

const alivePageCount = computed(() => pages.value.filter((p: PageItem) => !p.deleted).length)

const groups = computed(() => {
  const alive = pages.value.filter((p: PageItem) => !p.deleted)
  const out: number[][] = []
  let cur: number[] = []
  for (let i = 0; i < alive.length; i++) {
    const p = alive[i]
    cur.push(p.originalIndex)
    const isLast = i === alive.length - 1
    if (p.breakAfter && !isLast) {
      out.push(cur)
      cur = []
    }
  }
  if (cur.length) out.push(cur)
  return out
})

const groupsSummary = computed(() => `${groups.value.length} 组 / ${alivePageCount.value} 页`)

function toRanges1Based(pages0: number[]): string {
  if (pages0.length === 0) return ''
  const pages1 = pages0.map(n => n + 1)
  const out: string[] = []
  let start = pages1[0]
  let prev = pages1[0]
  for (let i = 1; i < pages1.length; i++) {
    const cur = pages1[i]
    if (cur === prev + 1) {
      prev = cur
      continue
    }
    out.push(start === prev ? `${start}` : `${start}-${prev}`)
    start = cur
    prev = cur
  }
  out.push(start === prev ? `${start}` : `${start}-${prev}`)
  return out.join(',')
}

function formatGroupCompact(g: number[]): string {
  return toRanges1Based(g)
}

function formatGroupFull(g: number[]): string {
  return `页码(1-based): ${toRanges1Based(g)}`
}

async function loadFile(f: File, inputEl?: HTMLInputElement) {
  const name = (f.name ?? '').toLowerCase()
  const looksLikePdfByMeta = f.type === 'application/pdf' || f.type.includes('pdf') || name.endsWith('.pdf')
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
        thumbUrl: '',
        isLast: i === n - 1
      })
    }
    pages.value = list

    await nextTick()
    initSortable()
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

async function onPickPdf(e: Event) {
  const input = e.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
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
      input.value = ''
      return
    }

    selectedFiles.value = result.pdfs.map(x => x.file)
    activeFileIndex.value = 0

    if (result.archiveCount > 0) {
      ElMessage.success(`已扫描并解压 ${result.archiveCount} 个压缩包，共找到 ${result.pdfs.length} 份 PDF`)
    }

    if (result.pdfs.length === 1) {
      fileItems.value = []
      scanStatus.value = ''
      await loadFile(result.pdfs[0].file, input)
      input.value = ''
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
    input.value = ''
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    ElMessage.error(msg || '读取文件或解压失败')
    input.value = ''
  } finally {
    scanStatus.value = ''
    busy.value = false
  }
}

async function onActiveFileChange() {
  const f = selectedFiles.value[activeFileIndex.value]
  if (!f) return
  await loadFile(f)
}

function openPicker() {
  fileInput.value?.click()
}

function openFolderPicker() {
  folderInput.value?.click()
}

function initSortable() {
  if (!sortableRoot.value) return
  sortable?.destroy()
  sortable = new Sortable(sortableRoot.value, {
    animation: 150,
    draggable: '.rf-thumb-card',
    onEnd: () => {
      const els = Array.from(sortableRoot.value?.querySelectorAll('.rf-thumb-card[data-id]') ?? []) as HTMLElement[]
      const ids = els.map(el => el.dataset.id ?? '')
      const map = new Map(pages.value.map((p: PageItem) => [p.id, p] as const))
      const next = ids.map(id => map.get(id)).filter(Boolean) as PageItem[]
      next.forEach((p: PageItem, idx: number) => (p.isLast = idx === next.length - 1))
      pages.value = next
    }
  })
}

async function renderThumbs() {
  const bytes = pdfBytes.value
  if (!bytes) return

  const w = window.innerWidth
  const cols = w > 1180 ? 5 : w > 500 ? 3 : 1
  const gapPx = w > 500 ? 16 : 12

  const containerWidth = sortableRoot.value?.clientWidth ?? w
  const cardCssWidth = Math.max(240, Math.floor((containerWidth - gapPx * (cols - 1)) / cols))

  const targetWidth = Math.min(720, cardCssWidth)
  const pixelRatio = Math.min(2, window.devicePixelRatio || 1)

  for (const p of pages.value) {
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
  const p = pages.value.find((x: PageItem) => x.id === id)
  if (!p) return
  p.breakAfter = !p.breakAfter
}

function toggleDelete(id: string) {
  const p = pages.value.find((x: PageItem) => x.id === id)
  if (!p) return
  p.deleted = !p.deleted
}

function resetAll() {
  if (fileItems.value.length > 0) {
    fileItems.value = fileItems.value.map(it => ({ ...it, deleted: false }))
    return
  }
  pages.value.forEach((p: PageItem) => {
    p.deleted = false
    p.breakAfter = true
  })
}

function toggleFileDelete(id: string) {
  const it = fileItems.value.find(x => x.id === id)
  if (!it) return
  it.deleted = !it.deleted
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

onBeforeUnmount(() => {
  sortable?.destroy()
  sortable = null
})
</script>

<style scoped>
.rf-thumb-grid {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 12px;
}

.rf-thumb-card {
  flex: 0 0 100%;
  max-width: 100%;
}

@media (min-width: 500px) {
  .rf-thumb-grid {
    gap: 16px;
  }

  .rf-thumb-card {
    flex-basis: calc((100% - 16px * 2) / 3);
    max-width: calc((100% - 16px * 2) / 3);
  }
}

@media (min-width: 1181px) {
  .rf-thumb-card {
    flex-basis: calc((100% - 16px * 4) / 5);
    max-width: calc((100% - 16px * 4) / 5);
  }
}
</style>
