<script setup lang="ts">
import { Check } from 'lucide-vue-next'
import type { MenuItem } from '@/lib/menu'

defineProps<{ items: MenuItem[] }>()
const emit = defineEmits<{ select: [item: MenuItem] }>()

function choose(item: MenuItem): void {
  if (item.disabled) return
  item.onSelect?.()
  emit('select', item)
}
</script>

<template>
  <div class="menu-list" role="none">
    <template v-for="(item, index) in items" :key="item.id ?? `menu-${index}`">
      <div v-if="item.separator" class="menu-separator" role="separator" />
      <div v-else-if="item.section" class="menu-section-label">{{ item.section }}</div>
      <button
        v-else
        type="button"
        class="menu-item"
        :class="{ 'is-danger': item.danger, 'is-disabled': item.disabled }"
        role="menuitem"
        :disabled="item.disabled"
        :title="item.description"
        @click="choose(item)"
      >
        <span class="menu-item-icon">
          <component :is="item.checked ? Check : item.icon" v-if="item.checked || item.icon" :size="14" :stroke-width="1.8" />
        </span>
        <span class="menu-item-body">
          <span class="menu-item-label">{{ item.label }}</span>
          <span v-if="item.description" class="menu-item-desc">{{ item.description }}</span>
        </span>
        <span v-if="item.shortcut" class="menu-item-shortcut">{{ item.shortcut }}</span>
      </button>
    </template>
  </div>
</template>
