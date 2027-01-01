<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, ChevronRight, Download, ScrollText, Search, SearchX } from 'lucide-vue-next'
import EmptyState from '@/components/ui/EmptyState.vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import { downloadText, fileTimestamp } from '@/lib/download'
import { AUDIT_CATEGORY_META, formatDateTime } from '@/lib/pki'
import type { AuditCategory, AuditEntry } from '@/types'

const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()

const search = ref('')
const categoryFilter = ref<'all' | AuditCategory>('all')
const resultFilter = ref<'all' | AuditEntry['result']>('all')
const sourceFilter = ref<'all' | AuditEntry['source']>('all')
const expandedId = ref<string | null>(null)

const CATEGORY_OPTIONS = (Object.keys(AUDIT_CATEGORY_META) as AuditCategory[]).map((value) => ({
  value,
  label: AUDIT_CATEGORY_META[value].label,
}))

const RESULT_META: Record<AuditEntry['result'], { label: string; tone: 'success' | 'warning' | 'danger' }> = {
  success: { label: '成功', tone: 'success' },
  warning: { label: '警告', tone: 'warning' },
  failure: { label: '失败', tone: 'danger' },
}

const sortedAudit = computed(() =>
  [...pki.data.audit].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()),
)

const filteredAudit = computed(() => {
  const tokens = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return sortedAudit.value.filter((entry) => {
    if (categoryFilter.value !== 'all' && entry.category !== categoryFilter.value) return false
    if (resultFilter.value !== 'all' && entry.result !== resultFilter.value) return false
    if (sourceFilter.value !== 'all' && entry.source !== sourceFilter.value) return false
    if (tokens.length > 0) {
      const haystack = [entry.action, entry.target, entry.actor, entry.detail, entry.source, entry.id, entry.targetId ?? '']
        .join(' ')
        .toLowerCase()
      if (!tokens.every((token) => haystack.includes(token))) return false
    }
    return true
  })
})

const hasFilters = computed(
  () =>
    search.value.trim().length > 0 ||
    categoryFilter.value !== 'all' ||
    resultFilter.value !== 'all' ||
    sourceFilter.value !== 'all',
)

function clearFilters(): void {
  search.value = ''
  categoryFilter.value = 'all'
  resultFilter.value = 'all'
  sourceFilter.value = 'all'
}

function toggleRow(id: string): void {
  expandedId.value = expandedId.value === id ? null : id
}

function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`
}

function exportCsv(): void {
  if (filteredAudit.value.length === 0) return
  const header = ['时间', '类别', '操作', '对象', '操作者', '来源', '结果', '详情', '目标 ID']
  const rows = filteredAudit.value.map((entry) => [
    formatDateTime(entry.at),
    AUDIT_CATEGORY_META[entry.category].label,
    entry.action,
    entry.target,
    entry.actor,
    entry.source,
    RESULT_META[entry.result].label,
    entry.detail,
    entry.targetId ?? '',
  ])
  const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')
  const filename = `aegis-audit-${fileTimestamp()}.csv`
  downloadText(filename, `\uFEFF${csv}`, 'text/csv;charset=utf-8')
  ui.notify({
    tone: 'success',
    title: '审计日志已导出',
    detail: `已导出 ${rows.length} 条记录到 ${filename}${hasFilters.value ? '（当前筛选结果）' : ''}。`,
  })
}
</script>

<template>
  <div class="page audit-page">
    <header class="toolbar page-toolbar">
      <div class="toolbar-heading">
        <h1 class="toolbar-title">审计日志</h1>
        <span class="toolbar-sub">{{ backend.isRemote ? '从 UCM 同步的真实审计记录 · 签发、吊销、CRL、账户与自动化操作' : '记录所有模拟操作、信任变更、签发、吊销与自动化执行' }}</span>
      </div>
      <div class="toolbar-actions">
        <button type="button" class="btn btn-sm" :disabled="filteredAudit.length === 0" @click="exportCsv">
          <Download :size="13" :stroke-width="1.8" />导出 CSV
        </button>
      </div>
    </header>

    <div class="audit-filter-bar">
      <label class="audit-search">
        <Search :size="14" :stroke-width="1.8" />
        <input v-model="search" type="text" placeholder="搜索操作、对象、详情…" aria-label="搜索审计日志" autocomplete="off" spellcheck="false" />
      </label>
      <select v-model="categoryFilter" class="select input-sm audit-select" aria-label="按类别筛选">
        <option value="all">全部类别</option>
        <option v-for="option in CATEGORY_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
      </select>
      <select v-model="resultFilter" class="select input-sm audit-select" aria-label="按结果筛选">
        <option value="all">全部结果</option>
        <option value="success">成功</option>
        <option value="warning">警告</option>
        <option value="failure">失败</option>
      </select>
      <select v-model="sourceFilter" class="select input-sm audit-select" aria-label="按来源筛选">
        <option value="all">全部来源</option>
        <option value="手动操作">手动操作</option>
        <option value="自动续期">自动续期</option>
        <option value="系统">系统</option>
      </select>
      <button v-if="hasFilters" type="button" class="popover-reset" @click="clearFilters">清除筛选</button>
      <span class="audit-count">显示 {{ filteredAudit.length }} / {{ sortedAudit.length }} 条</span>
    </div>

    <div v-if="filteredAudit.length > 0" class="audit-table-wrap">
      <table class="data-table audit-table">
        <colgroup>
          <col style="width: 148px" />
          <col style="width: 86px" />
          <col style="width: 158px" />
          <col style="width: 196px" />
          <col style="width: 108px" />
          <col style="width: 86px" />
          <col style="width: 72px" />
          <col style="width: 30px" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">时间</th>
            <th scope="col">类别</th>
            <th scope="col">操作</th>
            <th scope="col">对象</th>
            <th scope="col">操作者</th>
            <th scope="col">来源</th>
            <th scope="col">结果</th>
            <th scope="col"><span class="sr-only">展开详情</span></th>
          </tr>
        </thead>
        <tbody>
          <template v-for="entry in filteredAudit" :key="entry.id">
            <tr
              class="audit-row"
              :class="{ 'is-expanded': expandedId === entry.id }"
              tabindex="0"
              :aria-expanded="expandedId === entry.id"
              @click="toggleRow(entry.id)"
              @keydown.enter.prevent="toggleRow(entry.id)"
              @keydown.space.prevent="toggleRow(entry.id)"
            >
              <td class="cell-mono">{{ formatDateTime(entry.at) }}</td>
              <td>
                <span class="status-pill" :class="`tone-${AUDIT_CATEGORY_META[entry.category].tone}`">
                  <span class="status-dot" />{{ AUDIT_CATEGORY_META[entry.category].label }}
                </span>
              </td>
              <td class="audit-action">{{ entry.action }}</td>
              <td class="cell-muted" :title="entry.target">{{ entry.target }}</td>
              <td class="cell-muted">{{ entry.actor }}</td>
              <td class="cell-muted">{{ entry.source }}</td>
              <td>
                <span class="status-pill" :class="`tone-${RESULT_META[entry.result].tone}`">
                  <span class="status-dot" />{{ RESULT_META[entry.result].label }}
                </span>
              </td>
              <td class="audit-chevron-cell">
                <component :is="expandedId === entry.id ? ChevronDown : ChevronRight" :size="13" :stroke-width="1.8" />
              </td>
            </tr>
            <tr v-if="expandedId === entry.id" class="audit-detail-row">
              <td colspan="8">
                <div class="audit-detail">
                  <div class="audit-detail-title">详情</div>
                  <p>{{ entry.detail }}</p>
                  <div class="audit-detail-meta">
                    <span>记录 ID <code>{{ entry.id }}</code></span>
                    <span v-if="entry.targetId">目标 ID <code>{{ entry.targetId }}</code></span>
                    <span>时间 <code>{{ entry.at }}</code></span>
                  </div>
                </div>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>

    <div v-else class="audit-empty-wrap">
      <EmptyState
        :icon="hasFilters ? SearchX : ScrollText"
        :title="hasFilters ? '没有符合条件的审计记录' : '尚无审计记录'"
        :description="hasFilters ? '当前搜索或筛选条件过于严格。可以清除条件后查看全部记录。' : '签发、吊销、信任修改与自动化执行都会自动记录在此。'"
      >
        <button v-if="hasFilters" type="button" class="btn btn-sm" @click="clearFilters">清除筛选</button>
      </EmptyState>
    </div>
  </div>
</template>
