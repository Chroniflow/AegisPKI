import type { Component } from 'vue';

export interface MenuItem {
  id?: string;
  label?: string;
  icon?: Component;
  description?: string;
  shortcut?: string;
  onSelect?: () => void;
  disabled?: boolean;
  danger?: boolean;
  checked?: boolean;
  separator?: boolean;
  section?: string;
}
