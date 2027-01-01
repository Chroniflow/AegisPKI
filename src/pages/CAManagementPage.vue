<script setup lang="ts">
import { computed } from 'vue'
import { GitBranch, Plus, Shield, SlidersHorizontal } from 'lucide-vue-next'
import CaTree from '@/components/ca/CaTree.vue'
import CaDetail from '@/components/ca/CaDetail.vue'
import TemplateBoard from '@/components/ca/TemplateBoard.vue'
import CrlBoard from '@/components/ca/CrlBoard.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import { getCAStatus, getTemplatesForCA } from '@/lib/pki'

const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()
const now = Date.now()

const selectedCA = computed(() => pki.data.cas.find((ca) => ca.id === ui.selectedCAId) ?? pki.data.cas[0] ?? null)
const managedCount = computed(() => pki.data.cas.filter((ca) => ca.managed).length)
const issuableCAs = computed(() =>
  pki.data.cas.filter((ca) => {
    if (!ca.managed || ca.kind !== 'intermediate') return false
    if (ca.offline) return false
    const status = getCAStatus(ca, now)
    if (status !== 'active' && status !== 'expiring') return false
    if (ca.privateKeyState === 'missing' || ca.privateKeyState === 'external') return false
    return getTemplatesForCA(pki.data.templates, ca.id).length > 0
  }),
)

function openIssue(): void {
  ui.openDialog({ kind: 'issue' })
}
</script>

<template>
  <div class="page ca-page">
    <header class="toolbar page-toolbar">
      <div class="toolbar-heading">
        <h1 class="toolbar-title">CA 管理</h1>
        <span class="toolbar-sub">{{ backend.isRemote ? 'UCM 中的证书颁发机构、模板与吊销服务 · 本地只读管理' : '证书颁发机构、签发策略与吊销服务' }}</span>
      </div>
      <div class="toolbar-actions">
        <button type="button" class="btn btn-sm" @click="ui.openDialog({ kind: 'new-ca', caKind: 'root' })">
          <Shield :size="13" :stroke-width="1.8" />新建根 CA
        </button>
        <button type="button" class="btn btn-sm" @click="ui.openDialog({ kind: 'new-ca', caKind: 'intermediate' })">
          <GitBranch :size="13" :stroke-width="1.8" />新建中间 CA
        </button>
        <button
          type="button"
          class="btn btn-sm"
          :disabled="backend.isRemote"
          :title="backend.isRemote ? 'UCM 模式下请在 UCM 控制台管理签发模板' : undefined"
          @click="ui.openDialog({ kind: 'template' })"
        >
          <SlidersHorizontal :size="13" :stroke-width="1.8" />新建模板
        </button>
        <button
          type="button"
          class="btn btn-sm btn-primary"
          :disabled="issuableCAs.length === 0"
          :title="issuableCAs.length > 0 ? '使用可用的中间 CA 与模板签发证书' : '没有可用的中间 CA：需要活动状态、私钥可用且已授权模板'"
          @click="openIssue"
        >
          <Plus :size="13" :stroke-width="1.9" />签发证书
        </button>
      </div>
    </header>

    <nav class="subtabs" role="tablist" aria-label="CA 管理视图">
      <button
        type="button"
        role="tab"
        class="tab"
        :class="{ 'is-active': ui.caTab === 'authorities' }"
        :aria-selected="ui.caTab === 'authorities'"
        @click="ui.setCaTab('authorities')"
      >
        颁发机构 <span class="tab-count">{{ managedCount }}</span>
      </button>
      <button
        type="button"
        role="tab"
        class="tab"
        :class="{ 'is-active': ui.caTab === 'templates' }"
        :aria-selected="ui.caTab === 'templates'"
        @click="ui.setCaTab('templates')"
      >
        签发模板 <span class="tab-count">{{ pki.data.templates.length }}</span>
      </button>
      <button
        type="button"
        role="tab"
        class="tab"
        :class="{ 'is-active': ui.caTab === 'crl' }"
        :aria-selected="ui.caTab === 'crl'"
        @click="ui.setCaTab('crl')"
      >
        CRL 与 OCSP <span class="tab-count">{{ pki.data.cas.length }}</span>
      </button>
    </nav>

    <div v-if="ui.caTab === 'authorities'" class="ca-layout">
      <CaTree />
      <div class="ca-detail-pane">
        <CaDetail v-if="selectedCA" :key="selectedCA.id" :ca="selectedCA" />
        <EmptyState
          v-else
          :icon="Shield"
          title="尚未选择 CA"
          description="从左侧 CA 树选择一个证书颁发机构，或先创建一个根 CA。"
        >
          <button type="button" class="btn btn-sm btn-primary" @click="ui.openDialog({ kind: 'new-ca', caKind: 'root' })">
            <Shield :size="13" :stroke-width="1.8" />新建根 CA
          </button>
        </EmptyState>
      </div>
    </div>

    <div v-else class="page-body ca-board-scroll">
      <TemplateBoard v-if="ui.caTab === 'templates'" />
      <CrlBoard v-else />
    </div>
  </div>
</template>
