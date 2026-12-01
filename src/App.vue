<template>
  <div class="min-h-screen w-full max-w-full overflow-x-clip">
    <div class="rf-container mx-auto px-3 sm:px-5 md:px-6 py-4 md:py-6 pb-24 flex flex-col gap-5 md:gap-6">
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

      <div v-show="activeTab === 'process'" class="flex flex-col gap-5 md:gap-6 min-w-0">
        <PdfSplitter @split-ready="onSplitReady" />
        <InvoiceProcessor :invoices="invoices" />
        <Exporter :invoices="invoices" />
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
import { ref } from 'vue'
import SettingsPanel from './components/SettingsPanel.vue'
import PdfSplitter from './components/PdfSplitter.vue'
import InvoiceProcessor from './components/InvoiceProcessor.vue'
import Exporter from './components/Exporter.vue'
import InvoiceDashboard from './components/InvoiceDashboard.vue'
import QuickUploadPage from './components/QuickUploadPage.vue'
import type { SplitInvoice } from './lib/types'

const activeTab = ref<'process' | 'dashboard' | 'upload' | 'settings'>('process')
const invoices = ref<SplitInvoice[]>([])

function onSplitReady(payload: { invoices: SplitInvoice[] }) {
  invoices.value = payload.invoices
}
</script>
