<template>
  <div class="flex flex-col h-full w-full bg-slate-100/90">
    <!-- 顶部缩放控制栏 -->
    <div
      class="flex items-center justify-between gap-2 px-3 py-2 bg-white border-b border-[color:var(--rf-border)] shrink-0 flex-wrap"
    >
      <div class="text-sm text-[color:var(--rf-text-muted)] font-medium">
        <span v-if="loading">正在加载 PDF...</span>
        <span v-else-if="numPages > 0">共 {{ numPages }} 页</span>
      </div>

      <div class="flex items-center gap-1.5">
        <el-button size="small" :disabled="loading || zoom <= 0.6" @click="adjustZoom(-0.2)">-</el-button>
        <span class="text-sm font-mono tabular-nums min-w-[52px] text-center">
          {{ Math.round(zoom * 100) }}%
        </span>
        <el-button size="small" :disabled="loading || zoom >= 2.6" @click="adjustZoom(0.2)">+</el-button>
        <el-button size="small" :disabled="loading" @click="resetZoom">适应宽度</el-button>
      </div>
    </div>

    <!-- 主渲染滚动区 -->
    <div ref="scrollContainer" class="flex-1 overflow-auto p-3 md:p-5">
      <div v-if="loading" class="flex flex-col items-center justify-center py-16 gap-3 text-[color:var(--rf-text-muted)]">
        <div class="w-8 h-8 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />
        <div class="text-sm">正在渲染发票页面...</div>
      </div>

      <div v-else-if="errorMsg" class="max-w-md mx-auto my-10 p-5 rounded-xl bg-white border border-red-200 text-center flex flex-col gap-3">
        <div class="text-base font-semibold text-red-600">PDF 内嵌渲染失败</div>
        <div class="text-sm text-[color:var(--rf-text-muted)] leading-relaxed">{{ errorMsg }}</div>
        <div class="flex justify-center gap-2 pt-1">
          <el-button type="primary" @click="$emit('open-external')">新窗口打开 PDF</el-button>
          <el-button @click="loadAndRender">重试</el-button>
        </div>
      </div>

      <div ref="pagesRoot" class="flex flex-col items-center gap-4" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import * as pdfjsLib from 'pdfjs-dist/build/pdf'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.js?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl

const props = defineProps<{
  url: string
}>()

defineEmits<{
  (e: 'open-external'): void
}>()

const scrollContainer = ref<HTMLElement | null>(null)
const pagesRoot = ref<HTMLElement | null>(null)
const loading = ref(false)
const errorMsg = ref('')
const numPages = ref(0)
const zoom = ref(1)

let pdfDoc: any = null
let renderSeq = 0

async function destroyDoc() {
  if (pdfDoc) {
    try {
      await pdfDoc.destroy()
    } catch {
      // ignore
    }
    pdfDoc = null
  }
}

async function renderAllPages(seq: number) {
  if (!pdfDoc || !pagesRoot.value || !scrollContainer.value) return
  pagesRoot.value.innerHTML = ''

  const containerWidth = Math.max(280, scrollContainer.value.clientWidth - 28)
  const dpr = Math.min(2, window.devicePixelRatio || 1)

  for (let p = 1; p <= pdfDoc.numPages; p++) {
    if (seq !== renderSeq) return
    const page = await pdfDoc.getPage(p)
    if (seq !== renderSeq) return

    const baseViewport = page.getViewport({ scale: 1 })
    const fitScale = containerWidth / baseViewport.width
    const cssScale = fitScale * zoom.value
    const displayViewport = page.getViewport({ scale: cssScale })
    const renderViewport = page.getViewport({ scale: cssScale * dpr })

    const wrapper = document.createElement('div')
    wrapper.className = 'bg-white shadow-sm rounded-md overflow-hidden border border-slate-200'
    wrapper.style.width = `${Math.floor(displayViewport.width)}px`

    const canvas = document.createElement('canvas')
    canvas.width = Math.floor(renderViewport.width)
    canvas.height = Math.floor(renderViewport.height)
    canvas.style.width = `${Math.floor(displayViewport.width)}px`
    canvas.style.height = `${Math.floor(displayViewport.height)}px`
    canvas.style.display = 'block'

    wrapper.appendChild(canvas)
    pagesRoot.value.appendChild(wrapper)

    const ctx = canvas.getContext('2d')
    if (ctx) {
      await page.render({ canvasContext: ctx, viewport: renderViewport }).promise
    }
  }
}

async function loadAndRender() {
  const seq = ++renderSeq
  loading.value = true
  errorMsg.value = ''
  numPages.value = 0

  await destroyDoc()
  if (pagesRoot.value) pagesRoot.value.innerHTML = ''

  if (!props.url) {
    loading.value = false
    return
  }

  try {
    const resp = await fetch(props.url)
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}：无法读取 PDF 文件`)
    }
    const bytes = await resp.arrayBuffer()
    if (seq !== renderSeq) return

    const loadingTask = pdfjsLib.getDocument({ data: bytes })
    const doc = await loadingTask.promise
    if (seq !== renderSeq) {
      await doc.destroy().catch(() => {})
      return
    }

    pdfDoc = doc
    numPages.value = doc.numPages
    loading.value = false
    await nextTick()
    await renderAllPages(seq)
  } catch (err: any) {
    if (seq !== renderSeq) return
    loading.value = false
    const msg = err?.message || String(err)
    errorMsg.value =
      msg.includes('Failed to fetch') || msg.includes('Load failed')
        ? '无法跨域拉取 PDF（请确认已在 Cloudflare R2 存储桶 Settings 中配置 CORS 策略），你也可以点击下方按钮直接在新窗口打开。'
        : msg
  }
}

function adjustZoom(delta: number) {
  zoom.value = Math.min(2.6, Math.max(0.6, Number((zoom.value + delta).toFixed(2))))
  if (pdfDoc) {
    const seq = ++renderSeq
    renderAllPages(seq)
  }
}

function resetZoom() {
  zoom.value = 1
  if (pdfDoc) {
    const seq = ++renderSeq
    renderAllPages(seq)
  }
}

watch(
  () => props.url,
  () => {
    zoom.value = 1
    loadAndRender()
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  renderSeq++
  destroyDoc()
})
</script>
