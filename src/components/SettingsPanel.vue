<template>
  <div class="flex flex-col gap-6">
    <el-card class="rf-card">
      <template #header>基础设置</template>

    <el-form label-position="top" class="rf-form">
      <div class="grid grid-cols-1 gap-4">
        <el-form-item label="API Key（多个用逗号分隔，自动轮替）">
          <el-input v-model="apiKeysCsv" type="textarea" :rows="3" placeholder="请输入您的 Gemini API Key，支持填入多个，以英文逗号分隔，系统将自动轮替请求" />
        </el-form-item>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div class="flex flex-col gap-4">
            <el-form-item label="模型">
              <el-select v-model="modelId" style="width: 100%">
                <el-option label="🚀 gemini-4-hydrogen (最新 Gemini 4 代免费主力，已优化 LOW 思考延迟)" value="gemini-4-hydrogen" />
                <el-option label="⚡ gemini-3.5-flash-lite (官方推荐首选，500 RPD 高吞吐极速)" value="gemini-3.5-flash-lite" />
                <el-option label="🍃 gemini-3.1-flash-lite (高频低成本，500 RPD)" value="gemini-3.1-flash-lite" />
                <el-option label="🌟 gemini-3.8-flash (深度推理，已优化 LOW 思考延迟，20 RPD)" value="gemini-3.8-flash" />
              </el-select>
            </el-form-item>

            <el-form-item label="并发识别数量 (同时处理发票数)">
              <div class="flex flex-col gap-2 w-full">
                <div class="flex items-center gap-3">
                  <el-input-number
                    v-model="concurrency"
                    :min="1"
                    :max="10"
                    :step="1"
                    controls-position="right"
                    style="width: 130px"
                  />
                  <span class="text-xs text-[color:var(--rf-text-muted)]">
                    当前并发：{{ concurrency }} 个任务同时识别
                  </span>
                </div>
                <div class="text-xs text-[color:var(--rf-text-muted)] leading-relaxed">
                  单 API Key 免费层建议设为 1~2 以免触发 RPM 限流；配置多个 API Key 时可调高至 3~5 大幅提升批量处理效率。
                </div>
              </div>
            </el-form-item>

            <el-form-item label="界面字体大小">
              <div class="flex flex-col gap-2 w-full">
                <el-radio-group v-model="fontSize">
                  <el-radio-button label="default">默认字体</el-radio-button>
                  <el-radio-button label="large">大字体模式</el-radio-button>
                </el-radio-group>
                <div class="text-xs text-[color:var(--rf-text-muted)] leading-relaxed">
                  开启“大字体模式”后全局生效，发票看板目录、处理表格与导航文字将同步放大，便于阅读与触控操作。
                </div>
              </div>
            </el-form-item>
          </div>

          <el-form-item label="重命名模板">
            <div class="flex flex-col gap-3 w-full">
              <div class="flex items-center justify-between gap-3">
                <div class="text-xs text-[color:var(--rf-text-muted)]">点击添加，拖拽调整顺序</div>
                <el-radio-group v-model="separator" size="small">
                  <el-radio-button label="_">下划线</el-radio-button>
                  <el-radio-button label=" ">空格</el-radio-button>
                </el-radio-group>
              </div>

              <div class="flex flex-wrap gap-2">
                <button
                  v-for="t in availableTokens"
                  :key="t.key"
                  type="button"
                  class="px-3 py-2 rounded-full border bg-white text-xs font-semibold tracking-[-0.01em]"
                  :class="selectedTokenKeys.includes(t.key) ? 'opacity-50 cursor-not-allowed' : 'hover:border-[color:var(--rf-accent)]'"
                  :disabled="selectedTokenKeys.includes(t.key)"
                  @click="addToken(t.key)"
                >
                  {{ t.label }}
                </button>
              </div>

              <div class="border rounded-[12px] bg-[color:var(--rf-surface-low)] p-3">
                <div class="text-xs text-[color:var(--rf-text-muted)] mb-2">已选（可拖拽）</div>
                <div ref="selectedTokensRoot" class="flex flex-wrap gap-2">
                  <div
                    v-for="k in selectedTokenKeys"
                    :key="k"
                    class="px-3 py-2 rounded-full border bg-white text-xs font-semibold flex items-center gap-2"
                    :data-key="k"
                  >
                    <span class="cursor-move select-none">{{ tokenLabel(k) }}</span>
                    <button type="button" class="text-[color:var(--rf-text-muted)] hover:text-black" @click="removeToken(k)">
                      ×
                    </button>
                  </div>
                </div>
              </div>

              <div class="flex items-center justify-between gap-3">
                <div class="text-xs text-[color:var(--rf-text-muted)] truncate">预览：{{ renameTpl }}</div>
                <el-button size="small" @click="resetRenameTpl">重置</el-button>
              </div>
            </div>
          </el-form-item>
        </div>

        <el-form-item label="Prompt 模板">
          <div class="flex flex-col gap-2 w-full">
            <div class="flex items-center justify-between gap-3">
              <div class="text-xs text-[color:var(--rf-text-muted)]">可自由编辑；重置会恢复到包含兜底禁令的最新默认版本</div>
              <el-button size="small" @click="resetPrompt">重置 Prompt</el-button>
            </div>
            <el-input v-model="prompt" type="textarea" :rows="12" />
          </div>
        </el-form-item>

        <div class="border-t pt-4 mt-2 flex flex-col items-center gap-3">
          <el-button type="primary" size="large" style="width: min(520px, 100%)" @click="save">保存设置</el-button>
        </div>
      </div>
    </el-form>
  </el-card>

  <ExperienceManager />
</div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch, watchEffect } from 'vue'
import Sortable from 'sortablejs'
import { ElMessage } from 'element-plus'
import ExperienceManager from './ExperienceManager.vue'
import {
  defaultPrompt,
  getApiKeys,
  getConcurrency,
  getFontSize,
  getModelId,
  getPrompt,
  getRenameTemplate,
  getSeparator,
  setApiKeys,
  setConcurrency,
  setFontSize,
  setModelId,
  setPrompt,
  setRenameTemplate,
  setSeparator,
  type FontSizeMode,
  type TemplateSeparator
} from '../lib/storage'
import type { GeminiModelId } from '../lib/types'

type TokenKey = 'date' | 'company' | 'amount' | 'invoice_no' | 'purpose_short' | 'currency'

const tokenMeta: Array<{ key: TokenKey; label: string; tpl: string }> = [
  { key: 'date', label: '日期', tpl: '{date}' },
  { key: 'company', label: '公司', tpl: '{company}' },
  { key: 'invoice_no', label: '发票号', tpl: '{invoice_no}' },
  { key: 'purpose_short', label: '用途(精简)', tpl: '{purpose_short}' },
  { key: 'amount', label: '金额', tpl: '{amount}' },
  { key: 'currency', label: '货币', tpl: '{currency}' }
]

const availableTokens = tokenMeta

function tokenLabel(k: TokenKey): string {
  return tokenMeta.find(t => t.key === k)?.label ?? k
}

function tokenTpl(k: TokenKey): string {
  return tokenMeta.find(t => t.key === k)?.tpl ?? `{${k}}`
}

function parseTemplate(tpl: string, fallbackSep: TemplateSeparator = ' '): { keys: TokenKey[]; sep: TemplateSeparator } {
  // 必须先剥离大括号内的字段标识（防止 invoice_no 与 purpose_short 中自带的下划线产生误判）
  const withoutTokens = tpl.replace(/\{[^}]+\}/g, '').replace(/\.pdf$/i, '')
  const sep: TemplateSeparator = withoutTokens.includes('_') ? '_' : (withoutTokens.includes(' ') ? ' ' : fallbackSep)
  const matches = Array.from(tpl.matchAll(/\{(date|company|invoice_no|purpose_short|amount|currency)\}/g)).map(
    m => m[1] as TokenKey
  )
  const uniq: TokenKey[] = []
  for (const k of matches) {
    if (!uniq.includes(k)) uniq.push(k)
  }
  if (uniq.length === 0) return { keys: ['date', 'company', 'invoice_no', 'purpose_short', 'amount', 'currency'], sep }
  return { keys: uniq, sep }
}

function buildTemplate(keys: TokenKey[], sep: '_' | ' '): string {
  const base = keys.map(k => tokenTpl(k)).join(sep)
  return base.endsWith('.pdf') ? base : `${base}.pdf`
}

const apiKeysCsv = ref('')
const prompt = ref('')
const renameTpl = ref('')
const modelId = ref<GeminiModelId>('gemini-3.5-flash-lite')
const concurrency = ref<number>(getConcurrency())
const fontSize = ref<FontSizeMode>(getFontSize())

const separator = ref<TemplateSeparator>(getSeparator())
const selectedTokenKeys = ref<TokenKey[]>(['date', 'company', 'invoice_no', 'purpose_short', 'amount', 'currency'])

const selectedTokensRoot = ref<HTMLElement | null>(null)
let sortable: any = null

watchEffect(() => {
  apiKeysCsv.value = getApiKeys().join(',')
  prompt.value = getPrompt()
  modelId.value = getModelId()
  concurrency.value = getConcurrency()
  fontSize.value = getFontSize()

  const savedSep = getSeparator()
  separator.value = savedSep

  const tpl = getRenameTemplate()
  renameTpl.value = tpl
  const parsed = parseTemplate(tpl, savedSep)
  // 如果模板中有明确匹配出的 key 顺序，采用解析出来的 tokens；分隔符优先尊重固化的设置
  selectedTokenKeys.value = parsed.keys
})

watch(
  separator,
  (newSep) => {
    setSeparator(newSep)
  }
)

watch(
  concurrency,
  (newConcurrency) => {
    if (typeof newConcurrency === 'number' && newConcurrency >= 1) {
      setConcurrency(newConcurrency)
    }
  }
)

watch(
  fontSize,
  (newFontSize) => {
    setFontSize(newFontSize)
  }
)

watch(
  [selectedTokenKeys, separator],
  () => {
    renameTpl.value = buildTemplate(selectedTokenKeys.value, separator.value)
  },
  { deep: true }
)

watch(
  () => selectedTokenKeys.value.length,
  async () => {
    await nextTick()
    initSortable()
  }
)

function initSortable() {
  if (!selectedTokensRoot.value) return
  sortable?.destroy()
  sortable = new Sortable(selectedTokensRoot.value, {
    animation: 150,
    draggable: '[data-key]',
    onEnd: () => {
      const els = Array.from(selectedTokensRoot.value?.querySelectorAll('[data-key]') ?? []) as HTMLElement[]
      const keys = els.map(el => (el.dataset.key ?? '') as TokenKey).filter(Boolean)
      selectedTokenKeys.value = keys
    }
  })
}

function addToken(k: TokenKey) {
  if (selectedTokenKeys.value.includes(k)) return
  selectedTokenKeys.value = [...selectedTokenKeys.value, k]
}

function removeToken(k: TokenKey) {
  selectedTokenKeys.value = selectedTokenKeys.value.filter(x => x !== k)
}

function resetRenameTpl() {
  selectedTokenKeys.value = ['date', 'company', 'invoice_no', 'purpose_short', 'amount', 'currency']
  separator.value = ' '
  setSeparator(' ')
}

function resetPrompt() {
  prompt.value = defaultPrompt
}

function save() {
  setApiKeys(apiKeysCsv.value)
  setPrompt(prompt.value)
  setRenameTemplate(renameTpl.value)
  setSeparator(separator.value)
  setModelId(modelId.value)
  setConcurrency(concurrency.value)
  setFontSize(fontSize.value)
  ElMessage.success('已保存')
}

onBeforeUnmount(() => {
  sortable?.destroy()
  sortable = null
})
</script>
