<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  ChevronDown,
  FileText,
  GitBranch,
  KeyRound,
  PanelTop,
  Plus,
  RefreshCw,
  Search,
  Shield,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-vue-next'
import DropdownMenu from '@/components/ui/DropdownMenu.vue'
import { useDismiss } from '@/lib/useDismiss'
import { usePkiStore } from '@/stores/pki'
import { ALL_COLUMNS, useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import { filterCertificates, selectionDisplayLabel } from '@/lib/pki'
import type { MenuItem } from '@/lib/menu'
import type { CertColumnKey } from '@/types'

const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()

const newOpen = ref(false)
const viewOpen = ref(false)
const newAnchor = ref<HTMLElement | null>(null)
const viewAnchor = ref<HTMLElement | null>(null)

useDismiss(newAnchor, () => newOpen.value, () => (newOpen.value = false))
useDismiss(viewAnchor, () => viewOpen.value, () => (viewOpen.value = false))

const title = computed(() => selectionDisplayLabel(ui.sidebarSelection, backend.isRemote))

const filterCount = computed(
  () => ui.filters.trust.length + ui.filters.types.length + ui.filters.keychains.length,
)

const filteredCount = computed(
  () =>
    filterCertificates(pki.data.certificates, {
      selection: ui.sidebarSelection,
      query: ui.searchQuery,
      filters: ui.filters,
    }).length,
)

const isFiltering = computed(() => ui.searchQuery.trim().length > 0 || filterCount.value > 0)

const subtitle = computed(
  () => `${isFiltering.value ? '筛选结果' : '证书工作台'} · ${filteredCount.value} 项`,
)

const columnLabels: Record<CertColumnKey, string> = {
  name: '名称',
  type: '类型',
  subject: 'Subject',
  issuer: 'Issuer',
  validity: '有效期',
  daysRemaining: '剩余天数',
  trust: '信任状态',
  keyAlgorithm: '密钥算法',
  keychain: '钥匙串',
}

const visibleColumnCount = computed(() => ALL_COLUMNS.length - ui.hiddenColumns.length)

function isColumnLocked(key: CertColumnKey): boolean {
  return !ui.hiddenColumns.includes(key) && visibleColumnCount.value <= 2
}

const newItems = computed<MenuItem[]>(() => {
  const items: MenuItem[] = [
    {
      id: 'issue',
      label: '签发新证书…',
      icon: FileText,
      description: backend.isRemote ? '由 UCM 中间 CA 与模板签发' : '选择中间 CA、模板与有效期',
      onSelect: () => ui.openDialog({ kind: 'issue' }),
    },
    { separator: true },
    {
      id: 'new-root',
      label: '新建根 CA…',
      icon: Shield,
      description: backend.isRemote ? '在 UCM 中创建自签名根 CA' : '创建自签名信任锚并初始化 CRL / OCSP',
      onSelect: () => ui.openDialog({ kind: 'new-ca', caKind: 'root' }),
    },
    {
      id: 'new-intermediate',
      label: '新建中间 CA…',
      icon: GitBranch,
      description: backend.isRemote ? '由 UCM 中的父 CA 签发' : '由受管根 CA 签发',
      onSelect: () => ui.openDialog({ kind: 'new-ca', caKind: 'intermediate' }),
    },
  ]
  if (!backend.isRemote) {
    items.push(
      {
        id: 'new-template',
        label: '新建签发模板…',
        icon: SlidersHorizontal,
        onSelect: () => ui.openDialog({ kind: 'template' }),
      },
      { separator: true },
      {
        id: 'new-key',
        label: '生成密钥…',
        icon: KeyRound,
        description: '仅创建密钥元数据与模拟公钥',
        onSelect: () => ui.openDialog({ kind: 'new-key' }),
      },
      {
        id: 'new-policy',
        label: '新建续期策略…',
        icon: RefreshCw,
        onSelect: () => ui.openDialog({ kind: 'policy' }),
      },
    )
  }
  return items
})

function openNew(): void {
  viewOpen.value = false
  newOpen.value = !newOpen.value
}

function openView(): void {
  newOpen.value = false
  viewOpen.value = !viewOpen.value
}

function onSearchInput(event: Event): void {
  ui.setSearchQuery((event.target as HTMLInputElement).value)
}

function clearSearch(): void {
  ui.setSearchQuery('')
  document.querySelector<HTMLInputElement>('[data-search-input]')?.focus()
}

function onSearchEscape(event: KeyboardEvent): void {
  if (ui.searchQuery.length > 0) {
    ui.setSearchQuery('')
  } else {
    ;(event.target as HTMLInputElement).blur()
  }
}

function focusTable(): void {
  document.querySelector<HTMLElement>('.cert-table-wrap')?.focus()
}
</script>

<template>
  <header class="toolbar app-toolbar">
    <div class="toolbar-heading">
      <h1 class="toolbar-title">{{ title }}</h1>
      <span class="toolbar-sub">{{ subtitle }}</span>
    </div>

    <label class="toolbar-search">
      <Search :size="14" :stroke-width="1.8" aria-hidden="true" />
      <input
        data-search-input
        type="text"
        :value="ui.searchQuery"
        placeholder="搜索名称、Subject、序列号…"
        aria-label="搜索证书"
        autocomplete="off"
        spellcheck="false"
        @input="onSearchInput"
        @keydown.esc="onSearchEscape"
        @keydown.down.prevent="focusTable"
        @keydown.enter.prevent="focusTable"
      />
      <button v-if="ui.searchQuery" class="search-clear" type="button" title="清除搜索" aria-label="清除搜索" @click="clearSearch">
        <X :size="13" :stroke-width="1.9" />
      </button>
      <span v-else class="kbd search-kbd" title="⌘F / Ctrl+F">⌘F</span>
    </label>

    <div class="toolbar-actions">
      <button
        type="button"
        class="tb-button"
        :disabled="backend.isRemote"
        :title="backend.isRemote ? 'UCM 模式下请在 UCM 控制台导入证书' : '导入证书（PEM）'"
        @click="ui.openDialog({ kind: 'import' })"
      >
        <Upload :size="14" :stroke-width="1.8" />
        导入
      </button>

      <div ref="newAnchor" class="tb-menu-anchor">
        <button
          type="button"
          class="tb-button tb-primary"
          :class="{ 'is-open': newOpen }"
          title="新建（⌘N）"
          aria-haspopup="menu"
          :aria-expanded="newOpen"
          @click="openNew"
        >
          <Plus :size="14" :stroke-width="1.9" />
          新建
          <ChevronDown class="tb-chevron" :size="12" :stroke-width="1.9" />
        </button>
        <DropdownMenu v-if="newOpen" :items="newItems" align="right" :width="264" @close="newOpen = false" />
      </div>

      <span class="tb-sep" />

      <div ref="viewAnchor" class="tb-menu-anchor">
        <button
          type="button"
          class="tb-button"
          :class="{ 'is-open': viewOpen }"
          title="视图选项：密度与列"
          aria-haspopup="dialog"
          :aria-expanded="viewOpen"
          @click="openView"
        >
          <SlidersHorizontal :size="14" :stroke-width="1.8" />
          视图
        </button>
        <div v-if="viewOpen" class="popover view-popover" role="dialog" aria-label="视图选项">
          <div class="popover-title">显示密度</div>
          <div class="segmented" role="group" aria-label="表格显示密度">
            <button type="button" :class="{ 'is-active': ui.density === 'compact' }" @click="ui.setDensity('compact')">紧凑</button>
            <button type="button" :class="{ 'is-active': ui.density === 'comfortable' }" @click="ui.setDensity('comfortable')">舒适</button>
          </div>
          <div class="popover-divider" />
          <div class="popover-title">
            <span>显示的列</span>
            <button type="button" class="popover-reset" @click="ui.resetColumns()">恢复默认</button>
          </div>
          <div class="popover-check-list">
            <label
              v-for="column in ALL_COLUMNS"
              :key="column"
              class="popover-check"
              :class="{ 'is-disabled': isColumnLocked(column) }"
            >
              <input
                type="checkbox"
                :checked="!ui.hiddenColumns.includes(column)"
                :disabled="isColumnLocked(column)"
                @change="ui.toggleColumn(column)"
              />
              <span>{{ columnLabels[column] }}</span>
            </label>
          </div>
          <p class="popover-hint">至少保留两列。列宽与密度即时应用到当前列表，并保存在此浏览器。</p>
        </div>
      </div>

      <button
        type="button"
        class="tb-button"
        :class="{ 'is-active': ui.previewEnabled }"
        title="显示或隐藏信息预览（⌘I）"
        :aria-pressed="ui.previewEnabled"
        @click="ui.setPreviewEnabled(!ui.previewEnabled)"
      >
        <PanelTop :size="14" :stroke-width="1.8" />
        信息
      </button>
    </div>
  </header>
</template>
