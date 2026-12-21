<template>
  <div class="w-full">
    <!-- 未解锁 / 密码鉴权卡片 -->
    <div v-if="!authenticated" class="max-w-md mx-auto my-8">
      <el-card class="rf-card">
        <template #header>
          <div class="flex items-center justify-between">
            <span>发票看板 · 访问验证</span>
            <span class="text-xs font-normal text-[color:var(--rf-text-muted)]">Cloudflare R2</span>
          </div>
        </template>

        <div class="flex flex-col gap-4">
          <p class="text-sm text-[color:var(--rf-text-muted)] leading-relaxed">
            请输入在 Vercel 环境变量 <code class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800">DASHBOARD_PASSWORD</code> 中配置的访问口令。验证通过后会自动记住在本机浏览器中。
          </p>

          <el-input
            v-model="passwordInput"
            type="password"
            show-password
            size="large"
            placeholder="请输入看板访问密码"
            @keyup.enter="submitPassword"
          />

          <el-alert
            v-if="authError"
            :title="authError"
            type="error"
            show-icon
            :closable="false"
          />

          <el-button
            type="primary"
            size="large"
            :loading="loadingTree"
            class="w-full"
            @click="submitPassword"
          >
            解锁并进入看板
          </el-button>
        </div>
      </el-card>
    </div>

    <!-- 已解锁：顶部「目录 | 统计」双视图切换 -->
    <div v-else class="flex flex-col gap-3 min-w-0">
      <div class="flex items-center justify-between gap-2 flex-nowrap">
        <div
          class="inline-flex items-center p-1 rounded-[10px] bg-white border border-[color:var(--rf-border)] shadow-[var(--rf-shadow-card)] shrink-0"
          role="tablist"
          aria-label="看板视图切换"
        >
          <button
            type="button"
            role="tab"
            :aria-selected="activeView === 'directory'"
            class="px-4 py-1.5 text-sm rounded-[7px] transition-colors whitespace-nowrap"
            :class="
              activeView === 'directory'
                ? 'bg-[color:var(--rf-accent)] text-white font-medium'
                : 'text-[color:var(--rf-text-muted)] hover:text-[color:var(--rf-text)]'
            "
            @click="activeView = 'directory'"
          >
            目录
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="activeView === 'analytics'"
            class="px-4 py-1.5 text-sm rounded-[7px] transition-colors whitespace-nowrap"
            :class="
              activeView === 'analytics'
                ? 'bg-[color:var(--rf-accent)] text-white font-medium'
                : 'text-[color:var(--rf-text-muted)] hover:text-[color:var(--rf-text)]'
            "
            @click="activeView = 'analytics'"
          >
            统计
          </button>
        </div>

        <el-button
          v-if="activeView === 'analytics'"
          size="small"
          class="!ml-0 shrink-0"
          @click="logout"
        >
          锁定
        </el-button>
      </div>

      <!-- 视图 B：统计分析看板 -->
      <InvoiceAnalytics
        v-show="activeView === 'analytics'"
        :password="password"
        :is-mobile="isMobile"
        :active="active && activeView === 'analytics'"
        @auth-expired="onAnalyticsAuthExpired"
      />

      <!-- 视图 A：原有目录看板（PC 端双栏分屏视图） -->
      <div
        v-if="activeView === 'directory' && !isMobile"
        class="flex gap-4 h-[calc(100vh-240px)] min-h-[520px]"
      >
      <!-- PC 左侧常驻目录栏 -->
      <div class="w-[340px] lg:w-[390px] shrink-0 flex flex-col bg-white border border-[color:var(--rf-border)] rounded-[12px] shadow-[var(--rf-shadow-card)] overflow-hidden">
        <div class="px-3.5 py-3 border-b border-[color:var(--rf-border)] flex items-center justify-between gap-2 flex-nowrap shrink-0">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="font-semibold text-base truncate">发票目录</span>
            <span class="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-medium tabular-nums shrink-0 whitespace-nowrap">
              {{ totalFiles }} 个
            </span>
          </div>
          <div class="flex items-center gap-1 shrink-0 flex-nowrap">
            <el-button size="small" class="!ml-0 !px-2.5" :type="reverseOrder ? 'primary' : 'default'" :plain="reverseOrder" @click="toggleSortOrder">
              排序{{ reverseOrder ? '↑' : '↓' }}
            </el-button>
            <el-button size="small" class="!ml-0 !px-2.5" @click="collapseAll">收起</el-button>
            <el-dropdown trigger="click" @command="onHeaderCommand">
              <el-button size="small" class="!ml-0 !px-2" :loading="loadingTree" aria-label="更多操作">
                ⋯
              </el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item command="merge">📊 合并 Excel</el-dropdown-item>
                  <el-dropdown-item command="refresh">🔄 刷新目录</el-dropdown-item>
                  <el-dropdown-item divided command="logout">🔒 锁定看板</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </div>

        <div class="p-3 border-b border-[color:var(--rf-border)] flex flex-col gap-2 shrink-0 bg-[color:var(--rf-surface)]">
          <el-input
            v-model="searchQuery"
            clearable
            placeholder="搜索发票文件名、公司或年份..."
          />
          <div class="flex items-center justify-between text-xs text-[color:var(--rf-text-muted)]">
            <span>{{ searchQuery ? `筛选结果` : '按 iCloud 目录结构展示' }}</span>
            <button
              type="button"
              class="text-blue-600 hover:underline font-medium"
              @click="toggleExpandAll"
            >
              {{ isAllExpanded ? '全部收起' : '全部展开' }}
            </button>
          </div>
        </div>

        <div class="flex-1 overflow-y-auto p-2">
          <div v-if="loadingTree && tree.length === 0" class="py-12 text-center text-sm text-[color:var(--rf-text-muted)]">
            正在加载云端发票目录...
          </div>
          <div v-else-if="filteredTree.length === 0" class="py-12 px-4 text-center text-sm text-[color:var(--rf-text-muted)]">
            {{ searchQuery ? '未找到匹配的发票文件' : 'R2 存储桶中暂无发票文件，请先运行 Mac 同步脚本' }}
          </div>
          <div v-else class="flex flex-col gap-0.5">
            <DirectoryTreeNode
              v-for="node in filteredTree"
              :key="node.path"
              :node="node"
              :depth="0"
              :expanded-paths="expandedPaths"
              :selected-path="selectedFile?.path || ''"
              :force-expand="Boolean(searchQuery.trim())"
              @toggle-folder="toggleFolder"
              @select-file="selectFile"
            />
          </div>
        </div>
      </div>

      <!-- PC 右侧内容预览区 -->
      <div class="flex-1 min-w-0 flex flex-col bg-white border border-[color:var(--rf-border)] rounded-[12px] shadow-[var(--rf-shadow-card)] overflow-hidden">
        <template v-if="selectedFile">
          <div class="px-4 py-3 border-b border-[color:var(--rf-border)] flex items-center justify-between gap-3 shrink-0 flex-wrap bg-[color:var(--rf-surface)]">
            <div class="min-w-0 flex-1">
              <div class="text-xs text-[color:var(--rf-text-muted)] truncate" :title="selectedFolderBreadcrumb">
                {{ selectedFolderBreadcrumb }}
              </div>
              <div class="text-base font-semibold text-[color:var(--rf-text)] truncate" :title="selectedFile.name">
                {{ selectedFile.name }}
              </div>
            </div>

            <div class="flex items-center gap-2 shrink-0 flex-wrap">
              <el-radio-group
                v-if="selectedCategory === 'pdf'"
                v-model="pcPdfMode"
                size="small"
              >
                <el-radio-button label="native">原生阅读</el-radio-button>
                <el-radio-button label="pdfjs">PDF.js</el-radio-button>
              </el-radio-group>
              <el-button
                v-if="selectedCategory === 'pdf'"
                size="small"
                :disabled="!previewUrl"
                @click="compressVisible = true"
              >
                压缩 PDF
              </el-button>
              <el-button size="small" :disabled="!previewUrl" @click="openExternal">新窗口打开</el-button>
              <el-button type="primary" size="small" :loading="downloading" @click="downloadCurrentFile">
                下载原文件
              </el-button>
            </div>
          </div>

          <div class="flex-1 min-h-0 relative bg-slate-100">
            <div v-if="loadingFile" class="h-full flex flex-col items-center justify-center gap-3 text-[color:var(--rf-text-muted)]">
              <div class="w-8 h-8 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />
              <div class="text-sm">正在获取安全访问链接...</div>
            </div>

            <div v-else-if="fileError" class="h-full flex flex-col items-center justify-center p-6 text-center gap-3">
              <div class="text-base font-semibold text-red-600">加载文件失败</div>
              <div class="text-sm text-[color:var(--rf-text-muted)]">{{ fileError }}</div>
              <el-button type="primary" @click="selectFile(selectedFile)">重试</el-button>
            </div>

            <template v-else-if="previewUrl">
              <iframe
                v-if="selectedCategory === 'pdf' && pcPdfMode === 'native'"
                :src="previewUrl"
                class="w-full h-full border-0 bg-white"
                title="发票 PDF 预览"
              />
              <PdfCanvasViewer
                v-else-if="selectedCategory === 'pdf'"
                :url="previewUrl"
                @open-external="openExternal"
              />
              <div
                v-else-if="selectedCategory === 'image'"
                class="h-full w-full overflow-auto flex items-center justify-center p-4"
              >
                <img
                  :src="previewUrl"
                  :alt="selectedFile.name"
                  class="max-w-full max-h-full object-contain rounded shadow bg-white"
                />
              </div>
              <div
                v-else
                class="h-full flex flex-col items-center justify-center p-8 text-center gap-4"
              >
                <div class="w-16 h-16 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center text-2xl font-bold">
                  {{ (selectedFile.ext || 'FILE').toUpperCase() }}
                </div>
                <div class="max-w-lg">
                  <div class="text-lg font-semibold break-all">{{ selectedFile.name }}</div>
                  <div class="text-sm text-[color:var(--rf-text-muted)] mt-1">
                    <span v-if="selectedFile.size">大小：{{ formatFileSize(selectedFile.size) }}</span>
                    <span v-if="selectedFile.lastModified" class="ml-3">
                      更新：{{ formatDateTime(selectedFile.lastModified) }}
                    </span>
                  </div>
                </div>
                <el-button type="primary" size="large" :loading="downloading" @click="downloadCurrentFile">
                  下载该文件
                </el-button>
              </div>
            </template>
          </div>
        </template>

        <div v-else class="flex-1 flex flex-col items-center justify-center p-8 text-center gap-3 text-[color:var(--rf-text-muted)]">
          <div class="text-4xl" aria-hidden="true">🗂️</div>
          <div class="text-base font-medium text-[color:var(--rf-text)]">请在左侧选择一张发票进行查看</div>
          <div class="text-sm max-w-sm">
            支持在线预览 PDF 发票、图片，以及一键下载 Excel 汇总表。
          </div>
        </div>
      </div>
    </div>

      <!-- 视图 A：原有目录看板（移动端 / iOS 自适应视图） -->
      <div v-else-if="activeView === 'directory'" class="flex flex-col gap-3">
      <!-- 移动端状态 A：未选发票，全屏展示文件夹目录 -->
      <div
        v-if="!selectedFile"
        class="bg-white border border-[color:var(--rf-border)] rounded-[12px] shadow-[var(--rf-shadow-card)] overflow-hidden"
      >
        <div class="px-3.5 py-3 border-b border-[color:var(--rf-border)] flex items-center justify-between gap-2 flex-nowrap">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="font-semibold text-base truncate">发票目录</span>
            <span class="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-medium tabular-nums shrink-0 whitespace-nowrap">
              {{ totalFiles }} 个
            </span>
          </div>
          <div class="flex items-center gap-1 shrink-0 flex-nowrap">
            <el-button size="small" class="!ml-0 !px-2.5" :type="reverseOrder ? 'primary' : 'default'" :plain="reverseOrder" @click="toggleSortOrder">
              排序{{ reverseOrder ? '↑' : '↓' }}
            </el-button>
            <el-button size="small" class="!ml-0 !px-2.5" @click="collapseAll">收起</el-button>
            <el-dropdown trigger="click" @command="onHeaderCommand">
              <el-button size="small" class="!ml-0 !px-2" :loading="loadingTree" aria-label="更多操作">
                ⋯
              </el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item command="merge">📊 合并 Excel</el-dropdown-item>
                  <el-dropdown-item command="refresh">🔄 刷新目录</el-dropdown-item>
                  <el-dropdown-item divided command="logout">🔒 锁定看板</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </div>

        <div class="p-3 border-b border-[color:var(--rf-border)] flex flex-col gap-2 bg-[color:var(--rf-surface)]">
          <el-input
            v-model="searchQuery"
            clearable
            size="large"
            placeholder="搜索发票文件名、公司或年份..."
          />
          <div class="flex items-center justify-between text-xs text-[color:var(--rf-text-muted)]">
            <span>点击文件夹展开，点击发票查看内容</span>
            <button
              type="button"
              class="text-blue-600 font-medium"
              @click="toggleExpandAll"
            >
              {{ isAllExpanded ? '全部收起' : '全部展开' }}
            </button>
          </div>
        </div>

        <div class="p-2 min-h-[55vh]">
          <div v-if="loadingTree && tree.length === 0" class="py-12 text-center text-sm text-[color:var(--rf-text-muted)]">
            正在加载云端发票目录...
          </div>
          <div v-else-if="filteredTree.length === 0" class="py-12 px-4 text-center text-sm text-[color:var(--rf-text-muted)]">
            {{ searchQuery ? '未找到匹配的发票文件' : 'R2 存储桶中暂无发票文件' }}
          </div>
          <div v-else class="flex flex-col gap-1">
            <DirectoryTreeNode
              v-for="node in filteredTree"
              :key="node.path"
              :node="node"
              :depth="0"
              :expanded-paths="expandedPaths"
              :selected-path="''"
              :force-expand="Boolean(searchQuery.trim())"
              @toggle-folder="toggleFolder"
              @select-file="selectFile"
            />
          </div>
        </div>
      </div>

      <!-- 移动端状态 B：已选发票，主界面展示发票内容 + 左上角返回按钮 + 左侧目录抽屉 -->
      <div
        v-else
        class="bg-white border border-[color:var(--rf-border)] rounded-[12px] shadow-[var(--rf-shadow-card)] overflow-hidden flex flex-col"
      >
        <!-- 顶部导航条：左上角返回目录 + 右侧目录抽屉、压缩与下载 -->
        <div class="sticky top-0 z-20 px-3 py-2.5 bg-white/95 backdrop-blur border-b border-[color:var(--rf-border)] flex items-center justify-between gap-2 flex-nowrap">
          <el-button
            type="default"
            size="default"
            class="!px-2.5 shrink-0"
            @click="backToDirectory"
          >
            ← 返回
          </el-button>

          <div class="flex items-center gap-1.5 shrink-0 flex-nowrap">
            <el-button size="default" class="!px-2.5 !ml-0" @click="drawerVisible = true">
              ☰ 目录
            </el-button>
            <el-button
              v-if="selectedCategory === 'pdf'"
              size="default"
              class="!px-2.5 !ml-0"
              :disabled="!previewUrl"
              @click="compressVisible = true"
            >
              压缩
            </el-button>
            <el-button
              type="primary"
              size="default"
              class="!px-2.5 !ml-0"
              :loading="downloading"
              @click="downloadCurrentFile"
            >
              下载
            </el-button>
          </div>
        </div>

        <!-- 当前文件标题信息 -->
        <div class="px-3.5 py-2.5 bg-[color:var(--rf-surface)] border-b border-[color:var(--rf-border)]">
          <div class="text-xs text-[color:var(--rf-text-muted)] break-all">
            {{ selectedFolderBreadcrumb }}
          </div>
          <div class="text-sm font-semibold text-[color:var(--rf-text)] break-words mt-0.5 leading-snug">
            {{ selectedFile.name }}
          </div>
        </div>

        <!-- 主预览内容 -->
        <div class="min-h-[65vh] flex flex-col bg-slate-100">
          <div v-if="loadingFile" class="flex-1 flex flex-col items-center justify-center py-16 gap-3 text-[color:var(--rf-text-muted)]">
            <div class="w-8 h-8 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />
            <div class="text-sm">正在加载发票...</div>
          </div>

          <div v-else-if="fileError" class="flex-1 flex flex-col items-center justify-center p-6 text-center gap-3">
            <div class="text-base font-semibold text-red-600">加载失败</div>
            <div class="text-sm text-[color:var(--rf-text-muted)]">{{ fileError }}</div>
            <el-button type="primary" @click="selectFile(selectedFile)">重试</el-button>
          </div>

          <template v-else-if="previewUrl">
            <PdfCanvasViewer
              v-if="selectedCategory === 'pdf'"
              :url="previewUrl"
              @open-external="openExternal"
            />
            <div
              v-else-if="selectedCategory === 'image'"
              class="p-3 flex items-center justify-center"
            >
              <img
                :src="previewUrl"
                :alt="selectedFile.name"
                class="w-full h-auto rounded shadow bg-white"
              />
            </div>
            <div
              v-else
              class="flex-1 flex flex-col items-center justify-center p-6 text-center gap-4"
            >
              <div class="w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center text-xl font-bold">
                {{ (selectedFile.ext || 'FILE').toUpperCase() }}
              </div>
              <div class="text-base font-semibold break-all">{{ selectedFile.name }}</div>
              <div class="text-sm text-[color:var(--rf-text-muted)]">
                {{ formatFileSize(selectedFile.size) }}
                <span v-if="selectedFile.lastModified"> · {{ formatDateTime(selectedFile.lastModified) }}</span>
              </div>
              <el-button type="primary" size="large" :loading="downloading" @click="downloadCurrentFile">
                下载该文件
              </el-button>
            </div>
          </template>
        </div>
      </div>

      <!-- 移动端左侧滑出目录抽屉 -->
      <el-drawer
        v-model="drawerVisible"
        direction="ltr"
        size="86%"
        :with-header="true"
        title="发票目录"
      >
        <div class="flex flex-col h-full gap-3 -mt-2">
          <div class="flex items-center gap-1.5">
            <el-input
              v-model="searchQuery"
              clearable
              placeholder="搜索文件名..."
              class="flex-1 min-w-0"
            />
            <el-button size="small" class="!ml-0 !px-2 shrink-0" :type="reverseOrder ? 'primary' : 'default'" :plain="reverseOrder" @click="toggleSortOrder">
              排序
            </el-button>
            <el-button size="small" class="!ml-0 !px-2 shrink-0" @click="collapseAll">收起</el-button>
            <el-button size="small" class="!ml-0 !px-2 shrink-0" :loading="loadingTree" @click="loadTree(true)">刷新</el-button>
          </div>

          <div class="flex-1 overflow-y-auto">
            <div v-if="filteredTree.length === 0" class="py-10 text-center text-sm text-[color:var(--rf-text-muted)]">
              未找到匹配文件
            </div>
            <div v-else class="flex flex-col gap-0.5">
              <DirectoryTreeNode
                v-for="node in filteredTree"
                :key="node.path"
                :node="node"
                :depth="0"
                :expanded-paths="expandedPaths"
                :selected-path="selectedFile?.path || ''"
                :force-expand="Boolean(searchQuery.trim())"
                @toggle-folder="toggleFolder"
                @select-file="onDrawerSelectFile"
              />
            </div>
          </div>
        </div>
      </el-drawer>
      </div>
    </div>

    <!-- 多 Excel 合并弹窗 -->
    <ExcelMergerDialog
      v-model="mergerVisible"
      @saved-to-r2="loadTree(false)"
    />

    <!-- PDF 压缩弹窗 -->
    <PdfCompressDialog
      v-model="compressVisible"
      :file="selectedFile"
      :password="password"
      @compressed-saved="onCompressedSaved"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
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
  type InvoiceTreeNode
} from '../lib/dashboard'
import DirectoryTreeNode from './DirectoryTreeNode.vue'
import PdfCanvasViewer from './PdfCanvasViewer.vue'
import ExcelMergerDialog from './ExcelMergerDialog.vue'
import PdfCompressDialog from './PdfCompressDialog.vue'
import InvoiceAnalytics from './InvoiceAnalytics.vue'

const props = defineProps<{
  active: boolean
}>()

const password = ref(getDashboardPassword())
const passwordInput = ref(password.value)
const authenticated = ref(false)
const authError = ref('')

const tree = ref<InvoiceTreeNode[]>([])
const totalFiles = ref(0)
const loadingTree = ref(false)
const hasLoadedOnce = ref(false)

const searchQuery = ref('')
const expandedPaths = ref<Set<string>>(new Set())

const selectedFile = ref<InvoiceTreeNode | null>(null)
const previewUrl = ref('')
const loadingFile = ref(false)
const fileError = ref('')
const downloading = ref(false)

const pcPdfMode = ref<'native' | 'pdfjs'>('native')
const drawerVisible = ref(false)
const mergerVisible = ref(false)
const compressVisible = ref(false)
const reverseOrder = ref(true)
const activeView = ref<'directory' | 'analytics'>('directory')

// 响应式屏幕断点检测（< 768px 切换为移动端抽屉交互）
const isMobile = ref(false)
let mql: MediaQueryList | null = null

function updateIsMobile() {
  isMobile.value = mql ? mql.matches : window.innerWidth < 768
}

onMounted(() => {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    mql = window.matchMedia('(max-width: 767px)')
    updateIsMobile()
    mql.addEventListener?.('change', updateIsMobile)
  }
})

onBeforeUnmount(() => {
  mql?.removeEventListener?.('change', updateIsMobile)
})

const selectedCategory = computed(() => getFileCategory(selectedFile.value?.ext))

const selectedFolderBreadcrumb = computed(() => {
  if (!selectedFile.value) return ''
  const parts = selectedFile.value.path.split('/').filter(Boolean)
  if (parts.length <= 1) return '根目录'
  return parts.slice(0, -1).join(' / ')
})

function collectAllFolderPaths(nodes: InvoiceTreeNode[], out: string[] = []): string[] {
  for (const n of nodes) {
    if (n.type === 'folder') {
      out.push(n.path)
      if (n.children) collectAllFolderPaths(n.children, out)
    }
  }
  return out
}

const allFolderPaths = computed(() => collectAllFolderPaths(tree.value))

const isAllExpanded = computed(() => {
  return allFolderPaths.value.length > 0 && expandedPaths.value.size >= allFolderPaths.value.length
})

function toggleExpandAll() {
  if (isAllExpanded.value) {
    expandedPaths.value = new Set()
  } else {
    expandedPaths.value = new Set(allFolderPaths.value)
  }
}

function collapseAll() {
  expandedPaths.value = new Set()
  if (searchQuery.value.trim()) {
    searchQuery.value = ''
  }
}

function toggleFolder(path: string) {
  const next = new Set(expandedPaths.value)
  if (next.has(path)) {
    next.delete(path)
  } else {
    next.add(path)
  }
  expandedPaths.value = next
}

function filterNodes(nodes: InvoiceTreeNode[], query: string): InvoiceTreeNode[] {
  const out: InvoiceTreeNode[] = []
  for (const n of nodes) {
    if (n.type === 'file') {
      if (n.name.toLowerCase().includes(query) || n.path.toLowerCase().includes(query)) {
        out.push(n)
      }
    } else {
      const matchedChildren = filterNodes(n.children ?? [], query)
      if (matchedChildren.length > 0 || n.name.toLowerCase().includes(query)) {
        out.push({
          ...n,
          children: matchedChildren.length > 0 ? matchedChildren : n.children
        })
      }
    }
  }
  return out
}

function toggleSortOrder() {
  reverseOrder.value = !reverseOrder.value
}

function onHeaderCommand(cmd: string) {
  if (cmd === 'merge') {
    mergerVisible.value = true
  } else if (cmd === 'refresh') {
    loadTree(true)
  } else if (cmd === 'logout') {
    logout()
  }
}

function reverseTreeOrder(nodes: InvoiceTreeNode[]): InvoiceTreeNode[] {
  const folders = nodes
    .filter(n => n.type === 'folder')
    .reverse()
    .map(n => ({
      ...n,
      children: n.children ? reverseTreeOrder(n.children) : undefined
    }))
  const files = nodes.filter(n => n.type === 'file').reverse()
  return [...folders, ...files]
}

const filteredTree = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const base = q ? filterNodes(tree.value, q) : tree.value
  return reverseOrder.value ? reverseTreeOrder(base) : base
})

async function loadTree(showToast = false) {
  const pwd = password.value.trim()
  if (!pwd) {
    authenticated.value = false
    return
  }

  loadingTree.value = true
  authError.value = ''

  try {
    const res = await fetchInvoiceTree(pwd)
    tree.value = res.tree
    totalFiles.value = res.totalFiles
    authenticated.value = true
    hasLoadedOnce.value = true

    if (showToast) {
      ElMessage.success(`目录已刷新，共 ${res.totalFiles} 个文件`)
    }
  } catch (err: any) {
    if (err instanceof DashboardApiError && err.status === 401) {
      authenticated.value = false
      authError.value = '访问密码不正确，请重新输入'
      clearDashboardPassword()
    } else {
      authError.value = err?.message || '无法加载发票目录'
      if (authenticated.value) {
        ElMessage.error(authError.value)
      }
    }
  } finally {
    loadingTree.value = false
  }
}

async function submitPassword() {
  const trimmed = passwordInput.value.trim()
  if (!trimmed) {
    authError.value = '请输入访问密码'
    return
  }
  password.value = trimmed
  setDashboardPassword(trimmed)
  await loadTree(false)
}

function logout() {
  clearDashboardPassword()
  password.value = ''
  passwordInput.value = ''
  authenticated.value = false
  selectedFile.value = null
  previewUrl.value = ''
  drawerVisible.value = false
  ElMessage.info('已锁定发票看板')
}

function onAnalyticsAuthExpired() {
  logout()
  authError.value = '访问密码已失效，请重新输入'
}

async function selectFile(node: InvoiceTreeNode) {
  if (node.type !== 'file') return
  selectedFile.value = node
  previewUrl.value = ''
  fileError.value = ''
  loadingFile.value = true

  try {
    const res = await fetchInvoiceFileUrl(password.value, node.path, false)
    // 防止快速连续点击导致旧请求覆盖新请求
    if (selectedFile.value?.path === node.path) {
      previewUrl.value = res.url
    }
  } catch (err: any) {
    if (err instanceof DashboardApiError && err.status === 401) {
      logout()
      authError.value = '访问密码已失效，请重新输入'
      return
    }
    fileError.value = err?.message || '获取文件预览链接失败'
  } finally {
    if (selectedFile.value?.path === node.path) {
      loadingFile.value = false
    }
  }
}

function onDrawerSelectFile(node: InvoiceTreeNode) {
  drawerVisible.value = false
  selectFile(node)
}

function backToDirectory() {
  selectedFile.value = null
  previewUrl.value = ''
  fileError.value = ''
  drawerVisible.value = false
}

async function onCompressedSaved(targetKey: string) {
  // 保持目标所在目录处于展开状态，便于刷新后立刻看到新生成的 - compressed.pdf
  const parts = targetKey.split('/').filter(Boolean)
  if (parts.length > 1) {
    const next = new Set(expandedPaths.value)
    let acc = ''
    for (let i = 0; i < parts.length - 1; i++) {
      acc = acc ? `${acc}/${parts[i]}` : parts[i]
      next.add(acc)
    }
    expandedPaths.value = next
  }
  await loadTree(false)
}

function openExternal() {
  if (!previewUrl.value) return
  window.open(previewUrl.value, '_blank', 'noopener,noreferrer')
}

async function downloadCurrentFile() {
  if (!selectedFile.value) return
  downloading.value = true
  try {
    const res = await fetchInvoiceFileUrl(password.value, selectedFile.value.path, true)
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
    downloading.value = false
  }
}

watch(
  () => props.active,
  (isActive) => {
    if (isActive && !hasLoadedOnce.value && password.value) {
      loadTree(false)
    }
  },
  { immediate: true }
)
</script>
