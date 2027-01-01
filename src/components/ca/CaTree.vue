<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import {
  ChevronDown,
  ChevronRight,
  Copy,
  FileText,
  GitBranch,
  Globe,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-vue-next'
import ContextMenu from '@/components/ui/ContextMenu.vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import { copyText } from '@/lib/download'
import {
  CA_STATUS_META,
  formatDate,
  getCAStatus,
  getIssuedByCA,
  getPendingRevocations,
  getTemplatesForCA,
} from '@/lib/pki'
import type { MenuItem } from '@/lib/menu'
import type { CertificateAuthority } from '@/types'

const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()
const now = Date.now()

interface CaRow {
  ca: CertificateAuthority
  depth: number
  hasChildren: boolean
  expanded: boolean
}

const collapsed = reactive(new Set<string>())
const menu = ref<{ x: number; y: number; items: MenuItem[] } | null>(null)

const managedRoots = computed(() => pki.data.cas.filter((ca) => ca.managed && !ca.parentId))
const externalRoots = computed(() => pki.data.cas.filter((ca) => !ca.managed && !ca.parentId))

function buildRows(roots: CertificateAuthority[]): CaRow[] {
  const rows: CaRow[] = []
  const walk = (ca: CertificateAuthority, depth: number): void => {
    const children = pki.data.cas.filter((child) => child.parentId === ca.id)
    const expanded = !collapsed.has(ca.id)
    rows.push({ ca, depth, hasChildren: children.length > 0, expanded })
    if (expanded) children.forEach((child) => walk(child, depth + 1))
  }
  roots.forEach((root) => walk(root, 0))
  return rows
}

const managedRows = computed(() => buildRows(managedRoots.value))
const externalRows = computed(() => buildRows(externalRoots.value))

function toggle(id: string): void {
  if (collapsed.has(id)) collapsed.delete(id)
  else collapsed.add(id)
}

function select(id: string): void {
  ui.setSelectedCAId(id)
}

function issuedCount(ca: CertificateAuthority): number {
  return getIssuedByCA(ca, pki.data.cas, pki.data.certificates).length
}

function statusMeta(ca: CertificateAuthority) {
  return CA_STATUS_META[getCAStatus(ca, now)]
}

function canUseKey(ca: CertificateAuthority): boolean {
  return ca.privateKeyState !== 'missing' && ca.privateKeyState !== 'external'
}

function canCreateChild(ca: CertificateAuthority): boolean {
  const status = getCAStatus(ca, now)
  return ca.managed && !ca.offline && (status === 'active' || status === 'expiring') && canUseKey(ca) && ca.pathLen > 0
}

function canSign(ca: CertificateAuthority): boolean {
  const status = getCAStatus(ca, now)
  return (
    ca.managed &&
    ca.kind === 'intermediate' &&
    (status === 'active' || status === 'expiring') &&
    canUseKey(ca) &&
    !ca.offline &&
    getTemplatesForCA(pki.data.templates, ca.id).length > 0
  )
}

function confirmGenerateCRL(ca: CertificateAuthority): void {
  const pending = getPendingRevocations(pki.data.certificates, ca.id)
  const remote = backend.isRemote
  const generated = Boolean(ca.crl.lastGeneratedAt) || ca.crl.number > 0
  ui.requestConfirm({
    title: remote ? '由 UCM 重新生成 CRL' : '生成 CRL',
    message: remote
      ? '将通过服务端网关调用 UCM 重新生成该 CA 的 CRL 并发布；编号与下次更新时间以服务端返回为准。'
      : '将立即发布新一版证书吊销列表，待发布的吊销记录会标记为已发布。',
    details: [
      { label: 'CA', value: ca.name },
      {
        label: 'CRL 编号',
        value: remote ? (generated ? `当前 #${ca.crl.number} → UCM 新版本` : '尚未生成 → UCM 首版') : generated ? `#${ca.crl.number} → #${ca.crl.number + 1}` : '#0 → #1',
      },
      { label: '待发布吊销', value: `${pending.length} 条` },
      { label: '下次更新', value: remote ? '由 UCM 的 CRL 有效期配置决定' : '生成后 7 天' },
    ],
    tone: 'warning',
    confirmLabel: '生成 CRL',
    onConfirm: async () => {
      if (backend.isRemote) {
        const result = await backend.regenerateCRL(ca.id)
        ui.notify({
          tone: 'success',
          title: `UCM 已重新生成 CRL #${result.number}`,
          detail: `${ca.name} · UCM 报告的吊销条目 ${result.entries} 条；下次更新 ${formatDate(result.nextUpdateAt, true)}。`,
        })
        return
      }
      const result = pki.generateCRL(ca.id)
      ui.notify({
        tone: 'success',
        title: `已生成 CRL #${result.number}`,
        detail: `${result.caName} · 新发布 ${result.entries} 条吊销记录；下次更新 ${formatDate(result.nextUpdateAt, true)}。`,
      })
    },
  })
}

function copyName(ca: CertificateAuthority): void {
  void copyText(ca.name).then((ok) => {
    ui.notify({
      tone: ok ? 'success' : 'warning',
      title: ok ? '已复制 CA 名称' : '复制失败',
      detail: ok ? ca.name : '浏览器未授予剪贴板权限。',
    })
  })
}

function buildMenu(ca: CertificateAuthority): MenuItem[] {
  const status = getCAStatus(ca, now)
  const items: MenuItem[] = [{ section: ca.name }]
  if (!ca.managed) {
    items.push(
      {
        id: 'view-cert',
        label: '查看 CA 证书',
        icon: FileText,
        onSelect: () => ui.openCertDetail(ca.certId),
      },
      { separator: true },
      { id: 'copy-name', label: '复制 CA 名称', icon: Copy, onSelect: () => copyName(ca) },
    )
    return items
  }
  if (!ca.retired) {
    if (ca.kind === 'intermediate') {
      items.push({
        id: 'issue',
        label: '签发证书…',
        icon: FileText,
        disabled: !canSign(ca),
        description: canSign(ca) ? undefined : '需要 CA 处于活动状态、私钥可用且已授权模板',
        onSelect: () => ui.openDialog({ kind: 'issue', caId: ca.id }),
      })
    }
    items.push({
      id: 'create-child',
      label: '创建中间 CA…',
      icon: GitBranch,
      disabled: !canCreateChild(ca),
      description: canCreateChild(ca) ? undefined : '需要 CA 活动、私钥可用且路径长度约束大于 0',
      onSelect: () => ui.openDialog({ kind: 'new-ca', caKind: 'intermediate', parentId: ca.id }),
    })
    items.push({ separator: true })
    items.push({
      id: 'generate-crl',
      label: '生成 CRL…',
      icon: RefreshCw,
      disabled: ca.offline,
      description: ca.offline ? '离线 CA 不能重新生成 CRL' : undefined,
      onSelect: () => confirmGenerateCRL(ca),
    })
    items.push({
      id: 'ocsp',
      label: '测试 OCSP…',
      icon: ShieldCheck,
      disabled: backend.isRemote,
      description: backend.isRemote ? 'UCM 模式不提供本地模拟 OCSP 查询' : undefined,
      onSelect: () => ui.openDialog({ kind: 'ocsp', caId: ca.id }),
    })
    items.push({ separator: true })
    items.push({
      id: 'rotate',
      label: '轮换 CA…',
      icon: RotateCcw,
      disabled: backend.isRemote,
      description: backend.isRemote ? '请在 UCM 控制台轮换 CA' : undefined,
      onSelect: () => ui.openDialog({ kind: 'rotate-ca', caId: ca.id }),
    })
  } else {
    items.push(
      {
        id: 'ocsp',
        label: '测试 OCSP…',
        icon: ShieldCheck,
        disabled: backend.isRemote,
        description: backend.isRemote ? 'UCM 模式不提供本地模拟 OCSP 查询' : undefined,
        onSelect: () => ui.openDialog({ kind: 'ocsp', caId: ca.id }),
      },
      { id: 'retired-note', label: '已退役 · 不再用于新签发', disabled: true },
    )
  }
  items.push({ separator: true })
  items.push({ id: 'view-cert', label: '查看 CA 证书', icon: FileText, onSelect: () => ui.openCertDetail(ca.certId) })
  items.push({ id: 'copy-name', label: '复制 CA 名称', icon: Copy, onSelect: () => copyName(ca) })
  if (status === 'expired') {
    items.push({ id: 'expired-note', label: 'CA 证书已过期', disabled: true })
  }
  return items
}

function onContext(ca: CertificateAuthority, event: MouseEvent): void {
  select(ca.id)
  menu.value = { x: event.clientX, y: event.clientY, items: buildMenu(ca) }
}
</script>

<template>
  <aside class="ca-tree-pane" aria-label="证书颁发机构层级">
    <div class="ca-tree-heading">
      <div class="ca-tree-heading-title">证书颁发机构</div>
      <div class="ca-tree-heading-sub">{{ managedRows.length }} 个受管 · {{ externalRows.length }} 个外部</div>
    </div>

    <div class="ca-tree-scroll">
      <section class="ca-tree-section">
        <div class="ca-tree-section-head">
          <span>受管 CA</span>
          <span class="ca-tree-section-count">{{ managedRows.filter((row) => row.ca.managed).length }}</span>
        </div>
        <div v-if="managedRows.length > 0" class="ca-tree-list">
          <div
            v-for="row in managedRows"
            :key="row.ca.id"
            class="ca-tree-row"
            :style="{ '--depth': row.depth }"
          >
            <button
              v-if="row.hasChildren"
              type="button"
              class="ca-tree-toggle"
              :title="row.expanded ? '折叠下级 CA' : '展开下级 CA'"
              :aria-label="row.expanded ? '折叠下级 CA' : '展开下级 CA'"
              @click.stop="toggle(row.ca.id)"
            >
              <component :is="row.expanded ? ChevronDown : ChevronRight" :size="13" :stroke-width="1.9" />
            </button>
            <span v-else class="ca-tree-toggle-spacer" />
            <button
              type="button"
              class="ca-tree-item"
              :class="{ 'is-active': ui.selectedCAId === row.ca.id }"
              :aria-current="ui.selectedCAId === row.ca.id ? 'true' : undefined"
              @click="select(row.ca.id)"
              @contextmenu.prevent="onContext(row.ca, $event)"
            >
              <component :is="row.ca.kind === 'root' ? ShieldCheck : GitBranch" class="ca-tree-icon" :size="15" :stroke-width="1.7" />
              <span class="ca-tree-text">
                <span class="ca-tree-name">{{ row.ca.name }}</span>
                <span class="ca-tree-meta">
                  <span class="status-pill" :class="`tone-${statusMeta(row.ca).tone}`">
                    <span class="status-dot" />{{ statusMeta(row.ca).label }}
                  </span>
                  <span class="ca-tree-count">{{ issuedCount(row.ca) }} 张</span>
                </span>
              </span>
              <TriangleAlert
                v-if="row.ca.privateKeyState === 'missing'"
                class="ca-tree-flag tone-danger"
                :size="13"
                :stroke-width="1.8"
                aria-label="私钥缺失"
              />
            </button>
          </div>
        </div>
        <div v-else class="ca-tree-empty">尚无受管 CA</div>
      </section>

      <section class="ca-tree-section">
        <div class="ca-tree-section-head">
          <span>外部信任锚</span>
          <span class="ca-tree-section-count">{{ externalRows.filter((row) => !row.ca.managed).length }}</span>
        </div>
        <div v-if="externalRows.length > 0" class="ca-tree-list">
          <div
            v-for="row in externalRows"
            :key="row.ca.id"
            class="ca-tree-row"
            :style="{ '--depth': row.depth }"
          >
            <button
              v-if="row.hasChildren"
              type="button"
              class="ca-tree-toggle"
              :title="row.expanded ? '折叠下级 CA' : '展开下级 CA'"
              :aria-label="row.expanded ? '折叠下级 CA' : '展开下级 CA'"
              @click.stop="toggle(row.ca.id)"
            >
              <component :is="row.expanded ? ChevronDown : ChevronRight" :size="13" :stroke-width="1.9" />
            </button>
            <span v-else class="ca-tree-toggle-spacer" />
            <button
              type="button"
              class="ca-tree-item"
              :class="{ 'is-active': ui.selectedCAId === row.ca.id }"
              @click="select(row.ca.id)"
              @contextmenu.prevent="onContext(row.ca, $event)"
            >
              <component :is="row.ca.kind === 'root' ? Globe : GitBranch" class="ca-tree-icon" :size="15" :stroke-width="1.7" />
              <span class="ca-tree-text">
                <span class="ca-tree-name">{{ row.ca.name }}</span>
                <span class="ca-tree-meta">
                  <span class="status-pill" :class="`tone-${statusMeta(row.ca).tone}`">
                    <span class="status-dot" />{{ statusMeta(row.ca).label }}
                  </span>
                  <span class="ca-tree-count">只读</span>
                </span>
              </span>
            </button>
          </div>
        </div>
        <div v-else class="ca-tree-empty">尚无外部信任锚</div>
      </section>
    </div>

    <div class="ca-tree-hint">
      {{ backend.isRemote ? '右键 CA 可签发、创建子 CA 或由 UCM 重新生成 CRL；OCSP 与轮换请在 UCM 控制台操作。' : '右键 CA 可执行签发、生成 CRL、测试 OCSP 与轮换。' }}
    </div>

    <ContextMenu v-if="menu" :x="menu.x" :y="menu.y" :items="menu.items" @close="menu = null" />
  </aside>
</template>
