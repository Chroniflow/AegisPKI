<script setup lang="ts">
import { computed } from 'vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import {
  EFFECTIVE_TRUST_META,
  getEffectiveTrust,
  getKeychainOptions,
  getTypeOptions,
  keychainDisplayLabel,
} from '@/lib/pki'
import type { EffectiveTrust, KeychainName } from '@/types'

const emit = defineEmits<{ close: [] }>()
const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()

const trustOptions = (Object.keys(EFFECTIVE_TRUST_META) as EffectiveTrust[]).map((value) => ({
  value,
  ...EFFECTIVE_TRUST_META[value],
}))

const typeOptions = computed(() => getTypeOptions(pki.data.certificates))
const keychainOptions = computed(() => getKeychainOptions(pki.data.certificates))

const filterCount = computed(
  () => ui.filters.trust.length + ui.filters.types.length + ui.filters.keychains.length,
)

function trustCount(value: EffectiveTrust): number {
  const now = Date.now()
  return pki.data.certificates.filter((cert) => getEffectiveTrust(cert, now) === value).length
}

function typeCount(value: string): number {
  return pki.data.certificates.filter((cert) => cert.type === value).length
}

function keychainCount(value: KeychainName): number {
  return pki.data.certificates.filter((cert) => cert.keychain === value).length
}

function toggleTrust(value: EffectiveTrust): void {
  const current = ui.filters.trust
  const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
  ui.setFilters({ ...ui.filters, trust: next })
}

function toggleType(value: string): void {
  const current = ui.filters.types
  const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
  ui.setFilters({ ...ui.filters, types: next })
}

function toggleKeychain(value: KeychainName): void {
  const current = ui.filters.keychains
  const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
  ui.setFilters({ ...ui.filters, keychains: next })
}
</script>

<template>
  <div class="popover filter-popover" role="dialog" aria-label="筛选证书">
    <div class="filter-section">
      <div class="filter-section-head">信任状态</div>
      <div class="filter-options">
        <label v-for="option in trustOptions" :key="option.value" class="filter-option">
          <input
            type="checkbox"
            :checked="ui.filters.trust.includes(option.value)"
            @change="toggleTrust(option.value)"
          />
          <span class="status-dot" :class="`tone-${option.tone}`" />
          <span>{{ option.label }}</span>
          <span class="filter-option-count">{{ trustCount(option.value) }}</span>
        </label>
      </div>
    </div>

    <div class="filter-section">
      <div class="filter-section-head">证书类型</div>
      <div class="filter-options">
        <label v-for="type in typeOptions" :key="type" class="filter-option">
          <input type="checkbox" :checked="ui.filters.types.includes(type)" @change="toggleType(type)" />
          <span>{{ type }}</span>
          <span class="filter-option-count">{{ typeCount(type) }}</span>
        </label>
      </div>
    </div>

    <div class="filter-section">
      <div class="filter-section-head">{{ backend.isRemote ? 'UCM 分类' : '钥匙串' }}</div>
      <div class="filter-options">
        <label v-for="keychain in keychainOptions" :key="keychain" class="filter-option">
          <input
            type="checkbox"
            :checked="ui.filters.keychains.includes(keychain)"
            @change="toggleKeychain(keychain)"
          />
          <span>{{ keychainDisplayLabel(keychain, backend.isRemote) }}</span>
          <span class="filter-option-count">{{ keychainCount(keychain) }}</span>
        </label>
      </div>
    </div>

    <div class="filter-footer">
      <button type="button" class="popover-reset" :disabled="filterCount === 0" @click="ui.clearFilters()">
        清除筛选{{ filterCount > 0 ? `（${filterCount}）` : '' }}
      </button>
      <button type="button" class="btn btn-sm" @click="emit('close')">完成</button>
    </div>
  </div>
</template>
