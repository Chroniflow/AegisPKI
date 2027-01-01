<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Ban, Copy, Download, ExternalLink, FileText, Filter, RefreshCw, ShieldCheck, X } from 'lucide-vue-next'
import AppToolbar from '@/components/layout/AppToolbar.vue'
import PreviewPane from '@/components/certificates/PreviewPane.vue'
import CertTable from '@/components/certificates/CertTable.vue'
import FilterPopover from '@/components/certificates/FilterPopover.vue'
import ContextMenu from '@/components/ui/ContextMenu.vue'
import { useDismiss } from '@/lib/useDismiss'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import { copyText } from '@/lib/download'
import { certCanBeRevoked, filterCertificates, sortCertificates } from '@/lib/pki'
import type { MenuItem } from '@/lib/menu'
import type { Certificate } from '@/types'

const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()
const now = Date.now()

const filtered = computed(() =>
  filterCertificates(pki.data.certificates, {
    selection: ui.sidebarSelection,
    query: ui.searchQuery,
    filters: ui.filters,
    now,
  }),
)

const sortedCerts = computed(() => sortCertificates(filtered.value, ui.sort.key, ui.sort.dir, now))
const visibleIds = computed(() => sortedCerts.value.map((cert) => cert.id))
const visibleSignature = computed(() => visibleIds.value.join('|'))

const selectedCerts = computed<Certificate[]>(() => {
  const byId = new Map(sortedCerts.value.map((cert) => [cert.id, cert]))
  return ui.selectedCertIds.map((id) => byId.get(id)).filter((cert): cert is Certificate => Boolean(cert))
})

const previousSignature = ref<string | null>(null)
watch(
  visibleSignature,
  (signature) => {
    if (previousSignature.value === signature) return
    previousSignature.value = signature
    const ids = visibleIds.value
    const visible = new Set(ids)
    const pruned = ui.selectedCertIds.filter((id) => visible.has(id))
    if (pruned.length === 0) {
      const first = ids[0] ?? null
      ui.setSelectedCertIds(first ? [first] : [])
      ui.setAnchorId(first)
      return
    }
    if (pruned.length !== ui.selectedCertIds.length) {
      ui.setSelectedCertIds(pruned)
      if (!ui.anchorId || !visible.has(ui.anchorId)) ui.setAnchorId(pruned[pruned.length - 1] ?? null)
    }
  },
  { immediate: true },
)

const filterOpen = ref(false)
const filterAnchor = ref<HTMLElement | null>(null)
useDismiss(filterAnchor, () => filterOpen.value, () => (filterOpen.value = false))

const filterCount = computed(
  () => ui.filters.trust.length + ui.filters.types.length + ui.filters.keychains.length,
)

const menu = ref<{ x: number; y: number; items: MenuItem[] } | null>(null)

function copyWithToast(text: string, label: string, detail: string): void {
  void copyText(text).then((ok) => {
    ui.notify({
      tone: ok ? 'success' : 'warning',
      title: ok ? label : '复制失败',
      detail: ok ? detail : '浏览器未授予剪贴板权限，请手动选择文本复制。',
    })
  })
}

function singleCertItems(cert: Certificate): MenuItem[] {
  const isLeaf = cert.certKind === 'leaf'
  const revocable = certCanBeRevoked(cert)
  const blockedRenew = backend.isRemote && Boolean(cert.revoked)
  const issuingCA = cert.caId ? pki.data.cas.find((ca) => ca.id === cert.caId) : undefined
  const items: MenuItem[] = [
    { section: cert.name },
    {
      id: 'open',
      label: '打开详情',
      icon: FileText,
      shortcut: 'Enter',
      onSelect: () => ui.openCertDetail(cert.id),
    },
    { id: 'export', label: '导出证书…', icon: Download, onSelect: () => ui.openDialog({ kind: 'export', certIds: [cert.id] }) },
    {
      id: 'renew',
      label: backend.isRemote ? (cert.revoked ? '重新签发…' : '续期…') : cert.revoked ? '重新签发…' : '续期 / 重新签发…',
      icon: RefreshCw,
      disabled: !isLeaf || blockedRenew,
      description: blockedRenew
        ? '已吊销证书请在“新建 → 签发新证书”中重新签发'
        : !isLeaf
          ? backend.isRemote
            ? 'CA 证书请在 UCM 控制台更新'
            : 'CA 证书请使用 CA 轮换'
          : undefined,
      onSelect: () => ui.openDialog({ kind: 'renew', certIds: [cert.id] }),
    },
    {
      id: 'revoke',
      label: '吊销证书…',
      icon: Ban,
      danger: true,
      disabled: !revocable,
      description: !isLeaf ? 'CA 证书请在 CA 管理中轮换' : cert.revoked ? '证书已吊销' : undefined,
      onSelect: () => ui.openDialog({ kind: 'revoke', certIds: [cert.id] }),
    },
    {
      id: 'verify',
      label: '验证证书链…',
      icon: ShieldCheck,
      onSelect: () => ui.openDialog({ kind: 'verify', certId: cert.id }),
    },
    { separator: true },
    {
      id: 'copy-pem',
      label: '复制 PEM',
      icon: Copy,
      onSelect: () => copyWithToast(cert.pem, '已复制 PEM', backend.isRemote ? '证书 PEM 已复制到剪贴板。' : '模拟证书 PEM 已复制到剪贴板。'),
    },
    {
      id: 'copy-fp',
      label: '复制 SHA-256 指纹',
      icon: Copy,
      onSelect: () => copyWithToast(cert.fingerprintSha256, '已复制指纹', 'SHA-256 指纹已复制到剪贴板。'),
    },
  ]
  if (issuingCA) {
    items.push({ separator: true })
    items.push({
      id: 'open-ca',
      label: isLeaf ? '在 CA 管理中查看签发者' : '在 CA 管理中查看 CA',
      icon: ExternalLink,
      onSelect: () => ui.openCA(issuingCA.id),
    })
  }
  return items
}

function onContextMenu(payload: { cert: Certificate; x: number; y: number }): void {
  const selected = selectedCerts.value
  if (selected.length > 1 && selected.some((cert) => cert.id === payload.cert.id)) {
    const revocable = selected.filter(certCanBeRevoked)
    const items: MenuItem[] = [
      { section: `已选择 ${selected.length} 个证书` },
      {
        id: 'open-clicked',
        label: `打开“${payload.cert.name}”`,
        icon: FileText,
        onSelect: () => ui.openCertDetail(payload.cert.id),
      },
      {
        id: 'export-selected',
        label: `导出所选 ${selected.length} 张证书…`,
        icon: Download,
        onSelect: () => ui.openDialog({ kind: 'export', certIds: selected.map((cert) => cert.id) }),
      },
      {
        id: 'revoke-selected',
        label: revocable.length > 0 ? `吊销所选 ${revocable.length} 张证书…` : '吊销所选证书…',
        icon: Ban,
        danger: true,
        disabled: revocable.length === 0,
        description: revocable.length === 0 ? '所选证书中没有可吊销的终端证书' : 'CA 证书与已吊销证书会被跳过',
        onSelect: () => ui.openDialog({ kind: 'revoke', certIds: revocable.map((cert) => cert.id) }),
      },
      { separator: true },
      {
        id: 'clear-selection',
        label: '取消选择',
        icon: X,
        onSelect: () => {
          ui.setSelectedCertIds([])
          ui.setAnchorId(null)
        },
      },
    ]
    menu.value = { x: payload.x, y: payload.y, items }
    return
  }
  menu.value = { x: payload.x, y: payload.y, items: singleCertItems(payload.cert) }
}
</script>

<template>
  <div class="workspace">
    <AppToolbar />

    <PreviewPane v-if="ui.previewEnabled" :certs="selectedCerts" />

    <div class="table-area">
      <div class="table-toolbar">
        <div class="table-toolbar-info">
          <span class="table-count">共 {{ sortedCerts.length }} 项</span>
          <span v-if="selectedCerts.length > 0" class="table-selection-info">已选择 {{ selectedCerts.length }} 项</span>
        </div>
        <div class="table-toolbar-actions">
          <div ref="filterAnchor" class="table-anchor">
            <button
              type="button"
              class="table-tool"
              :class="{ 'is-open': filterOpen, 'is-active': filterCount > 0 }"
              aria-haspopup="dialog"
              :aria-expanded="filterOpen"
              title="按信任状态、类型或钥匙串筛选"
              @click="filterOpen = !filterOpen"
            >
              <Filter :size="12" :stroke-width="1.8" />
              筛选
              <span v-if="filterCount > 0" class="tool-count">{{ filterCount }}</span>
            </button>
            <FilterPopover v-if="filterOpen" @close="filterOpen = false" />
          </div>
        </div>
      </div>

      <CertTable
        :certs="sortedCerts"
        @open="(certId) => ui.openCertDetail(certId)"
        @context-menu="onContextMenu"
      />
    </div>

    <ContextMenu v-if="menu" :x="menu.x" :y="menu.y" :items="menu.items" @close="menu = null" />
  </div>
</template>
