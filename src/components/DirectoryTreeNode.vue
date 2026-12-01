<template>
  <div class="select-none">
    <div v-if="node.type === 'folder'">
      <button
        type="button"
        class="w-full max-w-full flex items-center gap-2 rounded-lg px-2.5 py-2.5 text-left transition-colors hover:bg-[color:var(--rf-surface-low)] active:bg-slate-200/70"
        :style="{ paddingLeft: `${Math.min(depth, 5) * 14 + 10}px` }"
        @click="$emit('toggle-folder', node.path)"
      >
        <span class="shrink-0 text-[color:var(--rf-text-muted)] text-xs w-4 text-center">
          {{ isExpanded ? '▾' : '▸' }}
        </span>
        <span class="shrink-0 text-amber-500 text-base leading-none" aria-hidden="true">
          {{ isExpanded ? '📂' : '📁' }}
        </span>
        <span class="flex-1 min-w-0 truncate text-[0.95rem] font-semibold text-[color:var(--rf-text)]">
          {{ node.name }}
        </span>
        <span
          v-if="typeof node.fileCount === 'number'"
          class="shrink-0 text-xs px-2 py-0.5 rounded-full bg-[color:var(--rf-surface-low)] text-[color:var(--rf-text-muted)] tabular-nums"
        >
          {{ node.fileCount }}
        </span>
      </button>

      <div v-if="isExpanded && node.children?.length" class="flex flex-col">
        <DirectoryTreeNode
          v-for="child in node.children"
          :key="child.path"
          :node="child"
          :depth="depth + 1"
          :expanded-paths="expandedPaths"
          :selected-path="selectedPath"
          :force-expand="forceExpand"
          @toggle-folder="$emit('toggle-folder', $event)"
          @select-file="$emit('select-file', $event)"
        />
      </div>
    </div>

    <button
      v-else
      type="button"
      class="w-full max-w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-left transition-colors border"
      :class="
        isSelected
          ? 'bg-blue-50 border-blue-200 text-blue-700 font-semibold'
          : 'border-transparent hover:bg-[color:var(--rf-surface-low)] active:bg-slate-200/70 text-[color:var(--rf-text)]'
      "
      :style="{ paddingLeft: `${Math.min(depth, 5) * 14 + 14}px` }"
      :title="node.name"
      @click="$emit('select-file', node)"
    >
      <span
        class="shrink-0 inline-flex items-center justify-center rounded px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide"
        :class="badgeClass"
      >
        {{ badgeText }}
      </span>
      <span class="flex-1 min-w-0 break-words line-clamp-2 text-[0.94rem] leading-snug">
        {{ node.name }}
      </span>
      <span
        v-if="sizeText"
        class="shrink-0 text-xs text-[color:var(--rf-text-muted)] tabular-nums hidden sm:inline"
      >
        {{ sizeText }}
      </span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { formatFileSize, getFileCategory, type InvoiceTreeNode } from '../lib/dashboard'

defineOptions({
  name: 'DirectoryTreeNode'
})

const props = defineProps<{
  node: InvoiceTreeNode
  depth: number
  expandedPaths: Set<string>
  selectedPath: string
  forceExpand?: boolean
}>()

defineEmits<{
  (e: 'toggle-folder', path: string): void
  (e: 'select-file', node: InvoiceTreeNode): void
}>()

const isExpanded = computed(() => Boolean(props.forceExpand) || props.expandedPaths.has(props.node.path))
const isSelected = computed(() => props.node.type === 'file' && props.selectedPath === props.node.path)
const sizeText = computed(() => formatFileSize(props.node.size))

const category = computed(() => getFileCategory(props.node.ext))

const badgeText = computed(() => {
  if (category.value === 'pdf') return 'PDF'
  if (category.value === 'image') return 'IMG'
  if (category.value === 'excel') return 'XLS'
  return (props.node.ext || 'FILE').slice(0, 4)
})

const badgeClass = computed(() => {
  if (category.value === 'pdf') return 'bg-red-100 text-red-700'
  if (category.value === 'image') return 'bg-sky-100 text-sky-700'
  if (category.value === 'excel') return 'bg-emerald-100 text-emerald-700'
  return 'bg-slate-200 text-slate-700'
})
</script>
