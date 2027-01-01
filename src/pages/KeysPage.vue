<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  Copy,
  ExternalLink,
  KeyRound,
  Lock,
  LockKeyhole,
  Plus,
  RefreshCw,
  Search,
  SearchX,
  ShieldCheck,
  TriangleAlert,
  Unlock,
} from 'lucide-vue-next'
import ContextMenu from '@/components/ui/ContextMenu.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import { copyText } from '@/lib/download'
import { formatKeyAlgorithm } from '@/lib/certFactory'
import { KEY_STATUS_META, formatDate, getKeyStats } from '@/lib/pki'
import type { MenuItem } from '@/lib/menu'
import type { KeyRecord, KeyStatus } from '@/types'

const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()

const search = ref('')
const statusFilter = ref<'all' | KeyStatus>('all')
const scopeFilter = ref<'all' | KeyRecord['scope']>('all')
const menu = ref<{ x: number; y: number; items: MenuItem[] } | null>(null)

const STATUS_FILTERS: { value: 'all' | KeyStatus; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'active', label: '活动' },
  { value: 'locked', label: '已锁定' },
  { value: 'missing', label: '缺失' },
  { value: 'retired', label: '已退役' },
]

const stats = computed(() => getKeyStats(pki.data.keys))

const filteredKeys = computed<KeyRecord[]>(() => {
  const tokens = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return pki.data.keys.filter((key) => {
    if (statusFilter.value !== 'all' && key.status !== statusFilter.value) return false
    if (scopeFilter.value !== 'all' && key.scope !== scopeFilter.value) return false
    if (tokens.length > 0) {
      const haystack = [
        key.name,
        key.usage,
        key.storage,
        key.protection,
        formatKeyAlgorithm(key.algorithm, key.keySize),
        linkedLabel(key),
      ]
        .join(' ')
        .toLowerCase()
      if (!tokens.every((token) => haystack.includes(token))) return false
    }
    return true
  })
})

const selectedKey = computed<KeyRecord | null>(() => {
  const fromUi = ui.selectedKeyId ? pki.data.keys.find((key) => key.id === ui.selectedKeyId) : undefined
  if (fromUi && filteredKeys.value.some((key) => key.id === fromUi.id)) return fromUi
  return filteredKeys.value[0] ?? null
})

watch(
  filteredKeys,
  (list) => {
    if (list.length === 0) return
    if (!list.some((key) => key.id === ui.selectedKeyId)) ui.setSelectedKeyId(list[0]!.id)
  },
  { immediate: true },
)

const linkedCert = computed(() =>
  selectedKey.value?.certId ? pki.data.certificates.find((cert) => cert.id === selectedKey.value!.certId) : undefined,
)
const linkedCA = computed(() =>
  selectedKey.value?.caId ? pki.data.cas.find((ca) => ca.id === selectedKey.value!.caId) : undefined,
)
const hasActiveFilters = computed(
  () => search.value.trim().length > 0 || statusFilter.value !== 'all' || scopeFilter.value !== 'all',
)

function linkedLabel(key: KeyRecord): string {
  if (key.caId) {
    const ca = pki.data.cas.find((item) => item.id === key.caId)
    if (ca) return ca.name
  }
  if (key.certId) {
    const cert = pki.data.certificates.find((item) => item.id === key.certId)
    if (cert) return cert.name
  }
  return '未关联'
}

function linkedKind(key: KeyRecord): string {
  return key.caId ? 'CA' : key.certId ? '证书' : ''
}

function statusMeta(key: KeyRecord) {
  return KEY_STATUS_META[key.status]
}

function selectKey(key: KeyRecord): void {
  ui.setSelectedKeyId(key.id)
}

function openLinked(key = selectedKey.value): void {
  if (!key) return
  const targetCA = key.caId ? pki.data.cas.find((item) => item.id === key.caId) : undefined
  if (targetCA) {
    ui.openCA(targetCA.id)
    return
  }
  if (key.certId) ui.openCertDetail(key.certId)
}

function copyPublicKey(key = selectedKey.value): void {
  if (!key) return
  if (!key.publicKeyPem) {
    ui.notify({
      tone: 'warning',
      title: '没有可复制的公钥',
      detail: '服务端未能从证书中提取公钥 PEM（可能缺少 OpenSSL），但 UCM 中的密钥仍然可用。',
    })
    return
  }
  void copyText(key.publicKeyPem).then((ok) => {
    ui.notify({
      tone: ok ? 'success' : 'warning',
      title: ok ? (backend.isRemote ? '已复制公钥' : '已复制模拟公钥') : '复制失败',
      detail: ok ? `「${key.name}」的公钥 PEM 已复制；其中不包含私钥。` : '浏览器未授予剪贴板权限，请手动选择文本复制。',
    })
  })
}

function requestRotate(key = selectedKey.value): void {
  if (!key) return
  if (backend.isRemote) {
    ui.notify({
      tone: 'info',
      title: 'UCM 模式请在 UCM 控制台管理密钥',
      detail: '本工作台不会在 UCM 模式下轮换或生成密钥，以免产生与 UCM 不一致的密钥元数据。',
    })
    return
  }
  if (key.scope === 'CA 私钥') {
    ui.notify({ tone: 'info', title: 'CA 私钥需要轮换 CA', detail: '请前往 CA 管理，使用“轮换 CA”生成新的 CA 证书、密钥与 CRL/OCSP 配置。' })
    return
  }
  if (key.status === 'missing' || key.status === 'retired' || key.status === 'locked') return
  ui.requestConfirm({
    title: '轮换密钥',
    message: '将为此密钥生成新的密钥版本，并更新模拟公钥与指纹。旧版本保留用于历史验证；不会生成、展示或导出真实私钥。',
    details: [
      { label: '密钥', value: key.name },
      { label: '版本', value: `v${key.version} → v${key.version + 1}` },
      { label: '存储与保护', value: `${key.storage} · ${key.protection}` },
      { label: '影响', value: '关联证书的密钥版本会随之变化；证书签名保持不变（原型模拟）。' },
    ],
    tone: 'warning',
    confirmLabel: '轮换密钥',
    onConfirm: () => {
      const fromVersion = key.version
      const updated = pki.rotateKey(key.id)
      ui.notify({
        tone: 'success',
        title: '密钥已轮换',
        detail: `「${updated.name}」版本 v${fromVersion} → v${updated.version}；新公钥与指纹已生成（模拟）。`,
      })
    },
  })
}

function requestToggleLock(key = selectedKey.value): void {
  if (!key) return
  if (backend.isRemote) {
    ui.notify({
      tone: 'info',
      title: 'UCM 模式请在 UCM 控制台管理密钥',
      detail: 'UCM 模式下密钥由服务端管理，本工作台仅展示同步的元数据与公开公钥。',
    })
    return
  }
  if (key.status !== 'active' && key.status !== 'locked') return
  const locking = key.status === 'active'
  ui.requestConfirm({
    title: locking ? '锁定密钥' : '解锁密钥',
    message: locking
      ? '锁定后，依赖此密钥的签名与 TLS 握手会被阻止（原型模拟）。已签发的证书不会因此被吊销。'
      : '解锁后，依赖此密钥的签名与 TLS 握手可恢复（原型模拟）。',
    details: [
      { label: '密钥', value: key.name },
      { label: '状态变更', value: locking ? '活动 → 已锁定' : '已锁定 → 活动' },
      { label: '影响范围', value: linkedLabel(key) },
    ],
    tone: locking ? 'warning' : 'default',
    confirmLabel: locking ? '锁定密钥' : '解锁密钥',
    onConfirm: () => {
      const updated = pki.setKeyLocked(key.id, locking)
      ui.notify({
        tone: 'success',
        title: locking ? '密钥已锁定' : '密钥已解锁',
        detail: `「${updated.name}」当前状态：${KEY_STATUS_META[updated.status].label}。`,
      })
    },
  })
}

function buildMenu(key: KeyRecord): MenuItem[] {
  const linked = Boolean(key.certId || key.caId)
  const canRotate = key.scope !== 'CA 私钥' && key.status === 'active'
  const canLock = key.status === 'active' || key.status === 'locked'
  const items: MenuItem[] = [{ section: key.name }]
  if (linked) {
    items.push({
      id: 'linked',
      label: key.caId ? '在 CA 管理中查看' : '打开关联证书',
      icon: ExternalLink,
      onSelect: () => {
        selectKey(key)
        if (key.caId) {
          const ca = pki.data.cas.find((item) => item.id === key.caId)
          if (ca) ui.openCA(ca.id)
        } else if (key.certId) {
          ui.openCertDetail(key.certId)
        }
      },
    })
  }
  items.push(
    {
      id: 'rotate',
      label: '轮换密钥…',
      icon: RefreshCw,
      disabled: !canRotate || backend.isRemote,
      description: backend.isRemote
        ? 'UCM 模式下请在 UCM 控制台轮换密钥'
        : key.scope === 'CA 私钥'
          ? 'CA 私钥请使用“轮换 CA”'
          : key.status !== 'active'
            ? '仅活动密钥可轮换'
            : undefined,
      onSelect: () => {
        selectKey(key)
        requestRotate(key)
      },
    },
    {
      id: 'lock',
      label: key.status === 'locked' ? '解锁密钥…' : '锁定密钥…',
      icon: key.status === 'locked' ? Unlock : Lock,
      disabled: !canLock || backend.isRemote,
      description: backend.isRemote ? 'UCM 模式下密钥由 UCM 服务端管理' : undefined,
      onSelect: () => {
        selectKey(key)
        requestToggleLock(key)
      },
    },
    { separator: true },
    { id: 'copy', label: backend.isRemote ? '复制公钥' : '复制模拟公钥', icon: Copy, onSelect: () => copyPublicKey(key) },
  )
  return items
}

function onContext(key: KeyRecord, event: MouseEvent): void {
  selectKey(key)
  menu.value = { x: event.clientX, y: event.clientY, items: buildMenu(key) }
}

function clearFilters(): void {
  search.value = ''
  statusFilter.value = 'all'
  scopeFilter.value = 'all'
}

</script>

<template>
  <div class="page keys-page">
    <header class="toolbar page-toolbar">
      <div class="toolbar-heading">
        <h1 class="toolbar-title">密钥库</h1>
        <span class="toolbar-sub">{{ backend.isRemote ? '从 UCM 同步的密钥元数据 · 只读 · 不显示、不导出私钥' : '密钥元数据、存储位置与保护状态 · 不显示、不导出私钥' }}</span>
      </div>
      <div class="toolbar-actions">
        <button
          type="button"
          class="btn btn-sm btn-primary"
          :disabled="backend.isRemote"
          :title="backend.isRemote ? 'UCM 模式下请在 UCM 控制台生成或导入密钥' : undefined"
          @click="ui.openDialog({ kind: 'new-key' })"
        >
          <Plus :size="13" :stroke-width="1.9" />生成密钥
        </button>
      </div>
    </header>

    <div class="ops-security-strip">
      <LockKeyhole :size="14" :stroke-width="1.8" />
      <span v-if="backend.isRemote"><strong>私钥材料由 UCM 保管，不可见、不可导出。</strong>此处仅展示从 UCM 同步的密钥元数据、保护方式与公开公钥；本工作台不会在 UCM 模式下锁定、轮换或生成密钥。</span>
      <span v-else><strong>私钥材料不可见、不可导出。</strong>此处仅展示算法、用途、存储位置、保护方式与模拟公钥；所有密钥与保护方式均为本地模拟数据。</span>
    </div>

    <div class="ops-stat-strip">
      <div class="ops-stat-cell"><span>密钥记录</span><strong>{{ stats.total }}</strong><small>证书密钥与 CA 私钥</small></div>
      <div class="ops-stat-cell"><span>活动</span><strong>{{ stats.active }}</strong><small>可立即用于签名与握手</small></div>
      <div class="ops-stat-cell"><span>已锁定</span><strong :class="{ 'text-warning': stats.locked > 0 }">{{ stats.locked }}</strong><small>需解锁后才能使用</small></div>
      <div class="ops-stat-cell"><span>缺失</span><strong :class="{ 'text-danger': stats.missing > 0 }">{{ stats.missing }}</strong><small>无法用于签名或握手</small></div>
      <div class="ops-stat-cell"><span>HSM / 硬件保护</span><strong>{{ stats.hsm }}</strong><small>{{ backend.isRemote ? '来自 UCM 的密钥元数据' : '包含 PKCS#11 与 TPM 模拟' }}</small></div>
    </div>

    <div class="keys-layout">
      <div class="keys-main">
        <div class="keys-filter-bar">
          <label class="keys-search">
            <Search :size="14" :stroke-width="1.8" />
            <input v-model="search" type="text" placeholder="搜索密钥、用途、存储位置…" aria-label="搜索密钥" autocomplete="off" spellcheck="false" />
          </label>
          <div class="segmented is-small" role="group" aria-label="按状态筛选密钥">
            <button
              v-for="option in STATUS_FILTERS"
              :key="option.value"
              type="button"
              :class="{ 'is-active': statusFilter === option.value }"
              @click="statusFilter = option.value"
            >
              {{ option.label }}
            </button>
          </div>
          <select v-model="scopeFilter" class="select input-sm keys-scope-select" aria-label="按范围筛选密钥">
            <option value="all">全部范围</option>
            <option value="证书密钥">证书密钥</option>
            <option value="CA 私钥">CA 私钥</option>
          </select>
          <button v-if="hasActiveFilters" type="button" class="popover-reset" @click="clearFilters">清除筛选</button>
        </div>

        <div class="table-scroll-panel keys-table-wrap">
          <table v-if="filteredKeys.length > 0" class="data-table keys-table">
            <colgroup>
              <col style="width: 188px" />
              <col style="width: 152px" />
              <col style="width: 76px" />
              <col style="width: 96px" />
              <col style="width: 132px" />
              <col style="width: 142px" />
              <col style="width: 48px" />
              <col style="width: 76px" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">名称</th>
                <th scope="col">关联对象</th>
                <th scope="col">范围</th>
                <th scope="col">算法</th>
                <th scope="col">用途</th>
                <th scope="col">存储位置</th>
                <th scope="col">版本</th>
                <th scope="col">状态</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="key in filteredKeys"
                :key="key.id"
                class="key-row"
                :class="{ 'is-selected': selectedKey?.id === key.id }"
                :aria-selected="selectedKey?.id === key.id"
                @click="selectKey(key)"
                @contextmenu.prevent="onContext(key, $event)"
              >
                <td>
                  <span class="cell-name">
                    <KeyRound class="cell-name-icon" :size="14" :stroke-width="1.8" />
                    <span class="cell-name-text">{{ key.name }}</span>
                  </span>
                </td>
                <td>
                  <span class="cell-muted">{{ linkedLabel(key) }}</span>
                  <span v-if="linkedKind(key)" class="key-linked-kind">{{ linkedKind(key) }}</span>
                </td>
                <td class="cell-muted">{{ key.scope }}</td>
                <td class="cell-muted">{{ formatKeyAlgorithm(key.algorithm, key.keySize) }}</td>
                <td class="cell-muted">{{ key.usage }}</td>
                <td class="cell-muted">{{ key.storage }}</td>
                <td class="tabular">v{{ key.version }}</td>
                <td>
                  <span class="status-pill" :class="`tone-${statusMeta(key).tone}`"><span class="status-dot" />{{ statusMeta(key).label }}</span>
                </td>
              </tr>
            </tbody>
          </table>
          <EmptyState
            v-else
            :icon="SearchX"
            title="没有符合条件的密钥"
            description="当前搜索或筛选条件过于严格。可以清除条件后重新查看全部密钥记录。"
          >
            <button type="button" class="btn btn-sm" @click="clearFilters">清除筛选</button>
          </EmptyState>
        </div>
      </div>

      <aside class="key-inspector" aria-label="密钥详情">
        <template v-if="selectedKey">
          <div class="key-inspector-head">
            <div class="key-inspector-glyph">
              <KeyRound :size="20" :stroke-width="1.7" />
            </div>
            <div class="key-inspector-title">
              <h2>{{ selectedKey.name }}</h2>
              <div class="key-inspector-tags">
                <span class="status-pill" :class="`tone-${statusMeta(selectedKey).tone}`"><span class="status-dot" />{{ statusMeta(selectedKey).label }}</span>
                <span class="tag">{{ selectedKey.scope }}</span>
                <span class="tag is-quiet">v{{ selectedKey.version }}</span>
              </div>
            </div>
          </div>

          <button v-if="linkedCert || linkedCA" type="button" class="key-linked-button" @click="openLinked()">
            <ExternalLink :size="13" :stroke-width="1.8" />
            <span>
              <small>{{ linkedCA ? '关联 CA' : '关联证书' }}</small>
              <strong>{{ linkedCA?.name ?? linkedCert?.name }}</strong>
            </span>
          </button>

          <div v-if="backend.isRemote" class="notice is-info key-inspector-notice">
            <ShieldCheck :size="14" :stroke-width="1.8" />
            <p>
              密钥由 UCM 生成与保管。本工作台仅展示同步的元数据与公开公钥，不执行锁定、轮换或生成密钥；
              CA 私钥的轮换与保护方式调整请在 UCM 控制台完成。
            </p>
          </div>

          <template v-if="!backend.isRemote">
          <div v-if="selectedKey.status === 'missing'" class="notice is-warning key-inspector-notice">
            <TriangleAlert :size="14" :stroke-width="1.8" />
            <p>密钥材料缺失，无法用于签名或握手。可以为关联证书重新签发以生成新密钥，或移除该记录。</p>
          </div>
          <div v-else-if="selectedKey.status === 'locked'" class="notice is-warning key-inspector-notice">
            <TriangleAlert :size="14" :stroke-width="1.8" />
            <p>密钥已锁定。依赖此密钥的签名与握手会被阻止，解锁后可恢复（原型模拟）。</p>
          </div>
          <div v-else-if="selectedKey.status === 'retired'" class="notice is-info key-inspector-notice">
            <ShieldCheck :size="14" :stroke-width="1.8" />
            <p>密钥已退役，不再用于新的签名与握手；保留记录用于历史验证与审计。</p>
          </div>
          <div v-else-if="selectedKey.scope === 'CA 私钥'" class="notice is-info key-inspector-notice">
            <ShieldCheck :size="14" :stroke-width="1.8" />
            <p>CA 私钥的轮换需通过“轮换 CA”完成，以确保同时生成新的 CA 证书、CRL 与 OCSP 配置。</p>
          </div>
          </template>

          <dl class="kv-list key-meta">
            <div class="kv-row"><dt>算法</dt><dd>{{ formatKeyAlgorithm(selectedKey.algorithm, selectedKey.keySize) }}</dd></div>
            <div class="kv-row"><dt>用途</dt><dd>{{ selectedKey.usage }}</dd></div>
            <div class="kv-row"><dt>存储位置</dt><dd>{{ selectedKey.storage }}</dd></div>
            <div class="kv-row"><dt>保护方式</dt><dd>{{ selectedKey.protection }}</dd></div>
            <div class="kv-row">
              <dt>版本</dt>
              <dd>
                v{{ selectedKey.version }}
                <span v-if="selectedKey.rotatedAt" class="kv-inline-note">上次轮换 {{ formatDate(selectedKey.rotatedAt, true) }}</span>
              </dd>
            </div>
            <div class="kv-row"><dt>创建时间</dt><dd>{{ formatDate(selectedKey.createdAt, true) }}</dd></div>
            <div class="kv-row"><dt>最近使用</dt><dd>{{ selectedKey.lastUsedAt ? formatDate(selectedKey.lastUsedAt, true) : '尚未使用' }}</dd></div>
          </dl>

          <div class="key-fingerprint-block">
            <div class="key-fingerprint-head">
              <span class="preview-label">公钥指纹（SHA-256）</span>
              <button type="button" class="icon-btn" title="复制公钥指纹" aria-label="复制公钥指纹" @click="copyPublicKey()">
                <Copy :size="12" :stroke-width="1.8" />
              </button>
            </div>
            <code class="mono">{{ selectedKey.fingerprintSha256 }}</code>
          </div>

          <div class="key-action-grid">
            <button
              v-if="!backend.isRemote"
              type="button"
              class="btn btn-sm"
              :disabled="selectedKey.scope === 'CA 私钥' || selectedKey.status !== 'active'"
              :title="selectedKey.scope === 'CA 私钥' ? 'CA 私钥请在 CA 管理中使用“轮换 CA”' : selectedKey.status !== 'active' ? '仅活动密钥可轮换' : '生成新的密钥版本与公钥指纹'"
              @click="requestRotate()"
            >
              <RefreshCw :size="13" :stroke-width="1.8" />轮换密钥
            </button>
            <button
              v-if="!backend.isRemote"
              type="button"
              class="btn btn-sm"
              :disabled="selectedKey.status !== 'active' && selectedKey.status !== 'locked'"
              @click="requestToggleLock()"
            >
              <component :is="selectedKey.status === 'locked' ? Unlock : Lock" :size="13" :stroke-width="1.8" />
              {{ selectedKey.status === 'locked' ? '解锁密钥' : '锁定密钥' }}
            </button>
            <button type="button" class="btn btn-sm" @click="copyPublicKey()">
              <Copy :size="13" :stroke-width="1.8" />复制公钥
            </button>
          </div>

          <details class="key-public-details">
            <summary>{{ backend.isRemote ? '查看公钥（PEM）' : '查看模拟公钥（PEM）' }}</summary>
            <pre class="code-block key-public-pre">{{ selectedKey.publicKeyPem || '服务端未提供公钥 PEM（可能缺少 OpenSSL）。' }}</pre>
            <p class="detail-footnote">
              {{ backend.isRemote
                ? '公钥由服务端从真实证书中提取，不包含私钥材料；可用于核验密钥是否匹配，但本工作台不提供签名操作。'
                : '公钥为模拟生成，不包含私钥材料，不能用于真实加密或验签。' }}
            </p>
          </details>
        </template>
        <EmptyState
          v-else
          :icon="KeyRound"
          title="未选择密钥"
          description="在左侧列表选择一条密钥记录查看元数据与操作。"
        />
      </aside>
    </div>

    <ContextMenu v-if="menu" :x="menu.x" :y="menu.y" :items="menu.items" @close="menu = null" />
  </div>
</template>
