<script setup lang="ts">
import { computed, reactive, type Component } from 'vue'
import {
  Ban,
  Building2,
  ChevronDown,
  CircleX,
  Clock,
  FileText,
  GitBranch,
  Globe,
  HardDrive,
  KeyRound,
  Keyboard,
  Layers,
  LockKeyhole,
  Moon,
  Network,
  RefreshCw,
  ScrollText,
  Server,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Unlink,
} from 'lucide-vue-next'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import { matchesSelection, SELECTION_ALL } from '@/lib/pki'
import type { ViewKey } from '@/types'

interface NavEntry {
  id: string
  label: string
  icon: Component
}

interface NavGroup {
  id: string
  title: string
  items: NavEntry[]
}

const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()

const demoGroups: NavGroup[] = [
  {
    id: 'default',
    title: '默认钥匙串',
    items: [
      { id: 'keychain:login', label: '登录', icon: KeyRound },
      { id: 'keychain:local', label: '本地', icon: HardDrive },
    ],
  },
  {
    id: 'system',
    title: '系统钥匙串',
    items: [
      { id: 'keychain:system', label: '系统', icon: LockKeyhole },
      { id: 'keychain:system-root', label: '系统根证书', icon: ShieldCheck },
    ],
  },
  {
    id: 'authorities',
    title: '证书颁发机构',
    items: [
      { id: 'ca:root', label: '根 CA', icon: Shield },
      { id: 'ca:intermediate', label: '中间 CA', icon: GitBranch },
      { id: 'ca:public', label: '公共 CA', icon: Globe },
      { id: 'ca:internal', label: '内部 CA', icon: Building2 },
    ],
  },
  {
    id: 'smart',
    title: '智能列表',
    items: [
      { id: 'smart:expiring', label: '即将到期', icon: Clock },
      { id: 'smart:expired', label: '已过期', icon: CircleX },
      { id: 'smart:untrusted', label: '不受信任', icon: ShieldAlert },
      { id: 'smart:revoked', label: '已吊销', icon: Ban },
      { id: 'smart:missing-key', label: '缺少私钥', icon: Unlink },
    ],
  },
]

const remoteGroups: NavGroup[] = [
  {
    id: 'ucm',
    title: 'UCM 证书',
    items: [
      { id: 'keychain:login', label: '终端证书', icon: FileText },
      { id: 'keychain:system', label: '中间 CA', icon: GitBranch },
      { id: 'keychain:system-root', label: '根 CA', icon: Shield },
    ],
  },
  demoGroups.find((group) => group.id === 'smart')!,
]

const groups = computed<NavGroup[]>(() => (backend.isRemote ? remoteGroups : demoGroups))

const management: { view: ViewKey; label: string; icon: Component }[] = [
  { view: 'ca', label: 'CA 管理', icon: Network },
  { view: 'keys', label: '密钥库', icon: KeyRound },
  { view: 'audit', label: '审计日志', icon: ScrollText },
  { view: 'automation', label: '自动续期', icon: RefreshCw },
  { view: 'backend', label: '后端连接', icon: Server },
]

const expanded = reactive<Record<string, boolean>>({
  default: true,
  system: true,
  authorities: true,
  smart: true,
  ucm: true,
  management: true,
})

const counts = computed<Record<string, number>>(() => {
  const now = Date.now()
  const result: Record<string, number> = { all: pki.data.certificates.length }
  for (const group of groups.value) {
    for (const item of group.items) {
      result[item.id] = pki.data.certificates.filter((cert) => matchesSelection(cert, item.id, now)).length
    }
  }
  return result
})

function groupTotal(group: NavGroup): number {
  return group.items.reduce((total, item) => total + (counts.value[item.id] ?? 0), 0)
}

function isCertActive(id: string): boolean {
  return ui.view === 'certificates' && ui.sidebarSelection === id
}

function isModuleActive(view: ViewKey): boolean {
  return ui.view === view
}

function toggleGroup(id: string): void {
  expanded[id] = !expanded[id]
}
</script>

<template>
  <aside class="sidebar" aria-label="证书库导航">
    <div class="brand">
      <div class="brand-mark">
        <ShieldCheck :size="17" :stroke-width="1.8" />
      </div>
      <div class="brand-text">
        <div class="brand-title">Aegis<span>PKI</span></div>
        <div class="brand-subtitle">证书与密钥工作台</div>
      </div>
    </div>

    <button
      type="button"
      class="env-strip"
      :class="{ 'is-remote': backend.isRemote }"
      :title="backend.isRemote ? `已连接 ${backend.label}，点击管理后端连接` : '本地模拟环境，点击配置 UCM 后端'"
      @click="ui.navigate('backend')"
    >
      <span class="env-dot" />
      <span class="env-name">{{ backend.label }}</span>
      <span class="env-id">{{ backend.isRemote ? `UCM ${backend.backendVersion || ''}`.trim() : 'LAB-01' }}</span>
    </button>

    <nav class="sidebar-scroll" aria-label="钥匙串与智能列表">
      <div class="nav-top">
        <button
          type="button"
          class="nav-item"
          :class="{ 'is-active': isCertActive(SELECTION_ALL) }"
          :aria-current="isCertActive(SELECTION_ALL) ? 'page' : undefined"
          @click="ui.selectSidebar(SELECTION_ALL)"
        >
          <Layers class="nav-item-icon" :size="14" :stroke-width="1.8" />
          <span class="nav-item-label">所有证书</span>
          <span class="nav-count">{{ counts.all }}</span>
        </button>
      </div>

      <section
        v-for="group in groups"
        :key="group.id"
        class="nav-group"
        :class="{ 'is-collapsed': !expanded[group.id] }"
      >
        <button
          type="button"
          class="nav-group-head"
          :aria-expanded="expanded[group.id]"
          @click="toggleGroup(group.id)"
        >
          <ChevronDown class="nav-group-chevron" :size="12" :stroke-width="1.8" />
          <span class="nav-group-label">{{ group.title }}</span>
          <span class="nav-group-total">{{ groupTotal(group) }}</span>
        </button>
        <div v-show="expanded[group.id]" class="nav-items nav-items--nested">
          <button
            v-for="item in group.items"
            :key="item.id"
            type="button"
            class="nav-item"
            :class="{ 'is-active': isCertActive(item.id) }"
            :aria-current="isCertActive(item.id) ? 'page' : undefined"
            @click="ui.selectSidebar(item.id)"
            @contextmenu.prevent="ui.selectSidebar(item.id)"
          >
            <component :is="item.icon" class="nav-item-icon" :size="14" :stroke-width="1.8" />
            <span class="nav-item-label">{{ item.label }}</span>
            <span class="nav-count">{{ counts[item.id] ?? 0 }}</span>
          </button>
        </div>
      </section>

      <section class="nav-group" :class="{ 'is-collapsed': !expanded.management }">
        <button
          type="button"
          class="nav-group-head"
          :aria-expanded="expanded.management"
          @click="toggleGroup('management')"
        >
          <ChevronDown class="nav-group-chevron" :size="12" :stroke-width="1.8" />
          <span class="nav-group-label">管理</span>
        </button>
        <div v-show="expanded.management" class="nav-items nav-items--nested">
          <button
            v-for="item in management"
            :key="item.view"
            type="button"
            class="nav-item"
            :class="{ 'is-active': isModuleActive(item.view) }"
            :aria-current="isModuleActive(item.view) ? 'page' : undefined"
            @click="ui.navigate(item.view)"
          >
            <component :is="item.icon" class="nav-item-icon" :size="14" :stroke-width="1.8" />
            <span class="nav-item-label">{{ item.label }}</span>
          </button>
        </div>
      </section>
    </nav>

    <div class="sidebar-footer">
      <div class="storage-readout">
        <ShieldCheck v-if="backend.isRemote" :size="12" :stroke-width="1.8" />
        <LockKeyhole v-else :size="12" :stroke-width="1.8" />
        <span>{{ backend.isRemote ? '证书与密钥由 UCM 托管' : '数据仅保存在此浏览器' }}</span>
      </div>
      <div class="sidebar-tools">
        <button
          type="button"
          class="icon-btn"
          :title="ui.theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'"
          :aria-label="ui.theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'"
          @click="ui.toggleTheme()"
        >
          <Sun v-if="ui.theme === 'dark'" :size="14" :stroke-width="1.8" />
          <Moon v-else :size="14" :stroke-width="1.8" />
        </button>
        <button type="button" class="icon-btn" title="快捷键" aria-label="快捷键" @click="ui.openDialog({ kind: 'shortcuts' })">
          <Keyboard :size="14" :stroke-width="1.8" />
        </button>
        <button type="button" class="icon-btn" title="偏好设置" aria-label="偏好设置" @click="ui.openDialog({ kind: 'preferences' })">
          <Settings :size="14" :stroke-width="1.8" />
        </button>
        <span class="sidebar-tools-note">{{ backend.isRemote ? 'v0.2 · UCM' : 'v0.2 · DEMO' }}</span>
      </div>
    </div>
  </aside>
</template>
