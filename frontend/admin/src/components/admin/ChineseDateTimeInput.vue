<script setup lang="ts">
import { ref, watch } from 'vue'
import { CalendarIcon } from 'lucide-vue-next'
import { cn } from '@/lib/utils'

/**
 * 后台日期筛选输入框。
 *
 * 原生 <input type="datetime-local"> 的显示格式由**浏览器语言**决定，
 * 英文浏览器下会显示 mm/dd/yyyy（哪怕界面是简体中文），日期段还容易被误读。
 * 这里改成「YYYY-MM-DD HH:mm」的中文日期格式纯文本输入 + 原生日期选择器：
 *   - 文本框显示中文日期格式，浏览器语言不影响；
 *   - 旁边的日历按钮仍然使用浏览器原生日期控件来选取日期时间；
 *   - 对外仍然输出 datetime-local 需要的 `YYYY-MM-DDTHH:mm` 字符串，
 *     调用方（toRFC3339 等）无需改动。
 */
const props = withDefaults(
  defineProps<{
    modelValue?: string
    placeholder?: string
    class?: string
    ariaLabel?: string
  }>(),
  { modelValue: '', placeholder: '', class: '', ariaLabel: '' },
)

const emit = defineEmits<{ (e: 'update:modelValue', payload: string): void }>()

// 内部保存 datetime-local 格式（YYYY-MM-DDTHH:mm），供原生选择器使用
const internal = ref('')
// 文本框里显示的中文日期格式
const display = ref('')

const pad = (n: number) => String(n).padStart(2, '0')

const toDisplay = (raw: string) => {
  if (!raw) return ''
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/)
  if (!m) return raw
  return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}`
}

const toInternal = (raw: string) => {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  // 2026-12-27 13:45 -> 2026-12-27T13:45
  const m = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2}))?/)
  if (!m) return ''
  const [, y, mo, d, h, mi] = m
  return `${y}-${pad(Number(mo))}-${pad(Number(d))}T${pad(Number(h ?? 0))}:${pad(Number(mi ?? 0))}`
}

watch(
  () => props.modelValue,
  (val) => {
    internal.value = val || ''
    display.value = toDisplay(val || '')
  },
  { immediate: true },
)

const onTextInput = (e: Event) => {
  const target = e.target as HTMLInputElement
  display.value = target.value
  const next = toInternal(target.value)
  // 文本不完整时不向下发��（避免中途清空筛选），但保留用户输入
  if (next) {
    internal.value = next
    emit('update:modelValue', next)
  } else if (!target.value.trim()) {
    internal.value = ''
    emit('update:modelValue', '')
  }
}

const onNativeChange = (e: Event) => {
  const target = e.target as HTMLInputElement
  const next = target.value || ''
  internal.value = next
  display.value = toDisplay(next)
  emit('update:modelValue', next)
}
</script>

<template>
  <div class="relative inline-flex items-center">
    <input
      :value="display"
      type="text"
      inputmode="numeric"
      :placeholder="placeholder"
      :aria-label="ariaLabel"
      :class="cn(
        'block h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-transparent px-3 py-1 pr-9 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        props.class,
      )"
      @input="onTextInput"
    />
    <CalendarIcon
      class="pointer-events-none absolute right-2.5 h-4 w-4 text-muted-foreground"
      aria-hidden="true"
    />
    <!-- 原生日期时间选择器：绝对定位覆盖在图标上，点击即可调出浏览器原生控件。 -->
    <input
      :value="internal"
      type="datetime-local"
      class="absolute inset-y-0 right-0 h-full w-9 cursor-pointer opacity-0"
      :aria-label="ariaLabel"
      @change="onNativeChange"
    />
  </div>
</template>
