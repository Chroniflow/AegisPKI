<script setup lang="ts">
import type { MenuItem } from '@/lib/menu'
import MenuList from './MenuList.vue'

defineProps<{ items: MenuItem[]; align?: 'left' | 'right'; width?: number }>()
const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <div
    class="popover dropdown-menu"
    :class="align === 'right' ? 'is-right' : 'is-left'"
    :style="width ? { width: `${width}px` } : undefined"
    role="menu"
  >
    <MenuList :items="items" @select="emit('close')" />
  </div>
</template>
