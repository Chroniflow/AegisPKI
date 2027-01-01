<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowDown, ArrowUp, Check, ChevronsUpDown, Minus, SearchX } from 'lucide-vue-next'
import CertGlyph from '@/components/ui/CertGlyph.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import {
  daysUntil,
  EFFECTIVE_TRUST_META,
  formatDate,
  getCertStatus,
  getEffectiveTrust,
  keychainDisplayLabel,
} from '@/lib/pki'
import type { CertColumnKey, Certificate } from '@/types'

const props = defineProps<{ certs: Certificate[] }>()
const emit = defineEmits<{
  open: [certId: string]
  'context-menu': [payload: { cert: Certificate; x: number; y: number }]
}>()

const ui = useUiStore()
const backend = useBackendStore()
const tableWrap = ref<HTMLElement | null>(null)
const now = Date.now()

interface ColumnDef {
  key: CertColumnKey
  label: string
  width: number
}

const COLUMNS: ColumnDef[] = [
  { key: 'name', label: '名称', width: 176 },
  { key: 'type', label: '类型', width: 82 },
  { key: 'subject', label: 'Subject', width: 142 },
  { key: 'issuer', label: 'Issuer', width: 118 },
  { key: 'validity', label: '有效期', width: 166 },
  { key: 'daysRemaining', label: '剩余天数', width: 66 },
  { key: 'trust', label: '信任状态', width: 84 },
  { key: 'keyAlgorithm', label: '密钥算法', width: 90 },
  { key: 'keychain', label: '钥匙串', width: 64 },
]

const columns = computed(() =>
  COLUMNS.map((column) => (column.key === 'keychain' && backend.isRemote ? { ...column, label: 'UCM 分类', width: 74 } : column)),
)
const visibleColumns = computed(() => columns.value.filter((column) => !ui.hiddenColumns.includes(column.key)))
const tableMinWidth = computed(() => 32 + visibleColumns.value.reduce((sum, column) => sum + column.width, 0))

const selectedSet = computed(() => new Set(ui.selectedCertIds))
const allSelected = computed(() => props.certs.length > 0 && props.certs.every((cert) => selectedSet.value.has(cert.id)))
const someSelected = computed(() => props.certs.some((cert) => selectedSet.value.has(cert.id)))
const hasActiveFilters = computed(
  () =>
    ui.searchQuery.trim().length > 0 ||
    ui.filters.trust.length > 0 ||
    ui.filters.types.length > 0 ||
    ui.filters.keychains.length > 0,
)

function isSelected(id: string): boolean {
  return selectedSet.value.has(id)
}

function daysValue(cert: Certificate): number {
  return daysUntil(cert.notAfter, now)
}

function daysText(cert: Certificate): string {
  const value = daysValue(cert)
  return value < 0 ? `-${Math.abs(value)} 天` : `${value} 天`
}

function daysClass(cert: Certificate): string {
  const status = getCertStatus(cert, now)
  if (status === 'expired') return 'is-danger'
  if (status === 'expiring') return 'is-warning'
  return ''
}

function cellTitle(cert: Certificate, key: CertColumnKey): string {
  switch (key) {
    case 'name':
      return cert.name
    case 'type':
      return cert.type
    case 'subject':
      return cert.subject
    case 'issuer':
      return cert.issuer
    case 'validity':
      return `${formatDate(cert.notBefore, true)} 至 ${formatDate(cert.notAfter, true)}`
    case 'daysRemaining': {
      const value = daysValue(cert)
      return value < 0 ? `已过期 ${Math.abs(value)} 天` : `剩余 ${value} 天`
    }
    case 'trust':
      return EFFECTIVE_TRUST_META[getEffectiveTrust(cert, now)].label
    case 'keyAlgorithm':
      return `${cert.keyAlgorithm} ${cert.keySize}`
    case 'keychain':
      return keychainDisplayLabel(cert.keychain, backend.isRemote)
  }
}

function handleSelect(certId: string, event: MouseEvent): void {
  const list = props.certs
  const index = list.findIndex((cert) => cert.id === certId)
  if (index < 0) return
  const toggle = event.metaKey || event.ctrlKey
  if (event.shiftKey && ui.anchorId) {
    const anchorIndex = list.findIndex((cert) => cert.id === ui.anchorId)
    if (anchorIndex >= 0) {
      const start = Math.min(anchorIndex, index)
      const end = Math.max(anchorIndex, index)
      const range = list.slice(start, end + 1).map((cert) => cert.id)
      if (toggle) {
        ui.setSelectedCertIds(Array.from(new Set([...ui.selectedCertIds, ...range])))
      } else {
        ui.setSelectedCertIds(range)
      }
      return
    }
  }
  if (toggle) {
    if (ui.selectedCertIds.includes(certId)) {
      ui.setSelectedCertIds(ui.selectedCertIds.filter((id) => id !== certId))
    } else {
      ui.setSelectedCertIds([...ui.selectedCertIds, certId])
    }
    ui.setAnchorId(certId)
    return
  }
  ui.setSelectedCertIds([certId])
  ui.setAnchorId(certId)
}

function toggleAll(): void {
  if (allSelected.value) {
    ui.setSelectedCertIds([])
    ui.setAnchorId(null)
    return
  }
  ui.setSelectedCertIds(props.certs.map((cert) => cert.id))
  ui.setAnchorId(props.certs[0]?.id ?? null)
}

function activeId(): string | null {
  if (ui.anchorId && props.certs.some((cert) => cert.id === ui.anchorId)) return ui.anchorId
  return ui.selectedCertIds[ui.selectedCertIds.length - 1] ?? null
}

function moveSelection(targetIndex: number, extend: boolean): void {
  const list = props.certs
  if (list.length === 0) return
  const clamped = Math.max(0, Math.min(list.length - 1, targetIndex))
  const target = list[clamped]
  if (!target) return
  if (extend) {
    const anchor = activeId() ?? target.id
    const anchorIndex = list.findIndex((cert) => cert.id === anchor)
    const from = anchorIndex >= 0 ? anchorIndex : clamped
    const start = Math.min(from, clamped)
    const end = Math.max(from, clamped)
    ui.setSelectedCertIds(list.slice(start, end + 1).map((cert) => cert.id))
    ui.setAnchorId(list[from]?.id ?? target.id)
  } else {
    ui.setSelectedCertIds([target.id])
    ui.setAnchorId(target.id)
  }
}

function onKeydown(event: KeyboardEvent): void {
  const list = props.certs
  if (list.length === 0) return
  const targetElement = event.target as HTMLElement
  const key = event.key
  const onButton = Boolean(targetElement.closest('button'))
  if ((key === 'Enter' || key === ' ') && onButton) return
  const currentId = activeId()
  const currentIndex = currentId ? list.findIndex((cert) => cert.id === currentId) : -1
  if ((event.metaKey || event.ctrlKey) && key.toLowerCase() === 'a') {
    event.preventDefault()
    ui.setSelectedCertIds(list.map((cert) => cert.id))
    ui.setAnchorId(list[0]?.id ?? null)
    return
  }
  if (key === 'ArrowDown') {
    event.preventDefault()
    moveSelection(currentIndex < 0 ? 0 : currentIndex + 1, event.shiftKey)
    return
  }
  if (key === 'ArrowUp') {
    event.preventDefault()
    moveSelection(currentIndex < 0 ? list.length - 1 : currentIndex - 1, event.shiftKey)
    return
  }
  if (key === 'Home') {
    event.preventDefault()
    moveSelection(0, event.shiftKey)
    return
  }
  if (key === 'End') {
    event.preventDefault()
    moveSelection(list.length - 1, event.shiftKey)
    return
  }
  if (key === 'PageDown') {
    event.preventDefault()
    moveSelection(currentIndex < 0 ? 0 : currentIndex + 10, event.shiftKey)
    return
  }
  if (key === 'PageUp') {
    event.preventDefault()
    moveSelection(currentIndex < 0 ? list.length - 1 : currentIndex - 10, event.shiftKey)
    return
  }
  if (key === 'Enter') {
    if (currentId) {
      event.preventDefault()
      emit('open', currentId)
    }
  }
}

function onRowContext(cert: Certificate, event: MouseEvent): void {
  if (!ui.selectedCertIds.includes(cert.id)) {
    ui.setSelectedCertIds([cert.id])
    ui.setAnchorId(cert.id)
  }
  emit('context-menu', { cert, x: event.clientX, y: event.clientY })
}

function scrollToCert(id: string): void {
  const wrap = tableWrap.value
  if (!wrap) return
  const row = wrap.querySelector<HTMLElement>(`[data-cert-id="${id}"]`)
  row?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

watch(
  () => ui.anchorId,
  (id) => {
    if (id) requestAnimationFrame(() => scrollToCert(id))
  },
  { flush: 'post' },
)

function resetFilters(): void {
  ui.setSearchQuery('')
  ui.clearFilters()
}
</script>

<template>
  <div
    ref="tableWrap"
    class="cert-table-wrap"
    tabindex="0"
    role="region"
    aria-label="证书列表。使用方向键选择，Enter 打开详情，右键打开操作菜单。"
    @keydown="onKeydown"
  >
    <table
      class="data-table"
      :class="{ 'is-comfortable': ui.density === 'comfortable' }"
      :style="{ minWidth: `${tableMinWidth}px` }"
      role="grid"
      aria-multiselectable="true"
    >
      <colgroup>
        <col style="width: 32px" />
        <col v-for="column in visibleColumns" :key="column.key" :style="{ width: `${column.width}px` }" />
      </colgroup>
      <thead>
        <tr>
          <th class="col-check" scope="col">
            <button
              type="button"
              class="row-check"
              :class="{ 'is-checked': allSelected, 'is-indeterminate': someSelected && !allSelected }"
              role="checkbox"
              :aria-checked="allSelected ? 'true' : someSelected ? 'mixed' : 'false'"
              :aria-label="allSelected ? '取消选择全部可见证书' : '选择全部可见证书'"
              :title="allSelected ? '取消全选' : '全选当前列表'"
              @click="toggleAll"
            >
              <Check v-if="allSelected" :size="11" :stroke-width="2.6" />
              <Minus v-else-if="someSelected" :size="11" :stroke-width="2.6" />
            </button>
          </th>
          <th
            v-for="column in visibleColumns"
            :key="column.key"
            :class="`col-${column.key}`"
            scope="col"
            :aria-sort="ui.sort.key === column.key ? (ui.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'"
          >
            <button
              type="button"
              class="sort-button"
              :class="{ 'is-active': ui.sort.key === column.key }"
              :title="`按${column.label}排序`"
              @click="ui.toggleSort(column.key)"
            >
              <span>{{ column.label }}</span>
              <ArrowUp v-if="ui.sort.key === column.key && ui.sort.dir === 'asc'" class="sort-icon" :size="11" :stroke-width="2" />
              <ArrowDown v-else-if="ui.sort.key === column.key" class="sort-icon" :size="11" :stroke-width="2" />
              <ChevronsUpDown v-else class="sort-icon" :size="11" :stroke-width="1.8" />
            </button>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="cert in certs"
          :key="cert.id"
          class="data-row"
          :class="{ 'is-selected': isSelected(cert.id), 'is-anchor': ui.anchorId === cert.id }"
          :data-cert-id="cert.id"
          :aria-selected="isSelected(cert.id)"
          @click="handleSelect(cert.id, $event)"
          @dblclick="emit('open', cert.id)"
          @contextmenu.prevent="onRowContext(cert, $event)"
        >
          <td class="col-check">
            <button
              type="button"
              class="row-check"
              :class="{ 'is-checked': isSelected(cert.id) }"
              role="checkbox"
              :aria-checked="isSelected(cert.id)"
              :aria-label="`选择 ${cert.name}`"
              @click.stop="handleSelect(cert.id, $event)"
              @dblclick.stop
            >
              <Check v-if="isSelected(cert.id)" :size="11" :stroke-width="2.6" />
            </button>
          </td>
          <td
            v-for="column in visibleColumns"
            :key="column.key"
            :class="[`col-${column.key}`, column.key === 'daysRemaining' ? `cell-days ${daysClass(cert)}` : '']"
            :title="cellTitle(cert, column.key)"
          >
            <template v-if="column.key === 'name'">
              <span class="cell-name">
                <CertGlyph class="cell-name-icon" :cert="cert" :size="14" />
                <span class="cell-name-text">{{ cert.name }}</span>
              </span>
            </template>
            <template v-else-if="column.key === 'type'">
              <span class="cell-muted">{{ cert.type }}</span>
            </template>
            <template v-else-if="column.key === 'subject'">
              <span class="cell-muted">{{ cert.subject }}</span>
            </template>
            <template v-else-if="column.key === 'issuer'">
              <span class="cell-muted">{{ cert.issuer }}</span>
            </template>
            <template v-else-if="column.key === 'validity'">
              <span class="cell-mono">{{ formatDate(cert.notBefore) }} → {{ formatDate(cert.notAfter) }}</span>
            </template>
            <template v-else-if="column.key === 'daysRemaining'">
              <span class="tabular">{{ daysText(cert) }}</span>
            </template>
            <template v-else-if="column.key === 'trust'">
              <span
                class="status-pill"
                :class="`tone-${EFFECTIVE_TRUST_META[getEffectiveTrust(cert, now)].tone}`"
              >
                <span class="status-dot" />{{ EFFECTIVE_TRUST_META[getEffectiveTrust(cert, now)].label }}
              </span>
            </template>
            <template v-else-if="column.key === 'keyAlgorithm'">
              <span class="cell-muted">{{ cert.keyAlgorithm }} {{ cert.keyAlgorithm === 'Ed25519' ? '' : cert.keySize }}</span>
            </template>
            <template v-else-if="column.key === 'keychain'">
              <span class="cell-muted">{{ keychainDisplayLabel(cert.keychain, backend.isRemote) }}</span>
            </template>
          </td>
        </tr>
        <tr v-if="certs.length === 0">
          <td class="table-empty-cell" :colspan="visibleColumns.length + 1">
            <EmptyState
              :icon="SearchX"
              title="没有符合条件的证书"
              :description="hasActiveFilters ? '当前搜索或筛选条件过于严格。可以清除条件后重新查看。' : '此分类下暂无证书。选择一个 CA 签发新证书，或切换到其他视图。'"
            >
              <button v-if="hasActiveFilters" type="button" class="btn btn-sm" @click="resetFilters">清除搜索与筛选</button>
            </EmptyState>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
