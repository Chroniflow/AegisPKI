<script setup lang="ts">
import type { Component } from 'vue'

defineProps<{ icon?: Component; title: string; description?: string; compact?: boolean }>()
</script>

<template>
  <div class="empty-state" :class="{ 'is-compact': compact }">
    <div v-if="icon" class="empty-icon">
      <component :is="icon" :size="20" :stroke-width="1.5" />
    </div>
    <div class="empty-title">{{ title }}</div>
    <p v-if="description" class="empty-desc">{{ description }}</p>
    <slot />
  </div>
</template>
