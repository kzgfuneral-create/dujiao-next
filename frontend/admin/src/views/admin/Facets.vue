<script setup lang="ts">
// 筛选维度管理页（C1 后台端，契约 §4.3）。
//
// 左侧维度列表（可增删改），右侧当前维度下的取值列表（可增删改），
// 并展示每个取值下的商品数。
import { computed, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { adminAPI } from '@/api/admin'
import type { AdminFacet, AdminFacetValue, LocalizedText } from '@/api/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogScrollContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import TableSkeleton from '@/components/TableSkeleton.vue'
import MediaPicker from '@/components/admin/MediaPicker.vue'
import { getLocalizedText } from '@/utils/format'
import { getImageUrl } from '@/utils/image'
import { notifyError, notifySuccess } from '@/utils/notify'
import { confirmAction } from '@/utils/confirm'

const { t } = useI18n()
const loading = ref(false)
const valueLoading = ref(false)
const submitting = ref(false)
const facets = ref<AdminFacet[]>([])
const selectedFacetId = ref<number | null>(null)
const currentLang = ref('zh-CN')
// 取值列表来自当前维度；单独维护，便于编辑弹窗覆盖后回写
const facetValues = ref<AdminFacetValue[]>([])
// 各取值的商品数（静态计数）。优先用后台接口返回的 product_count，
// 缺失时回退到公开 facets 接口的计数（公开接口按 slug 返回）。
const productCounts = ref<Record<string, number>>({})

const countKey = (facetSlug: string, valueSlug: string) => `${facetSlug}:${valueSlug}`

const getValueProductCount = (value: AdminFacetValue) => {
  if (typeof value.product_count === 'number') return value.product_count
  const facet = selectedFacet.value
  const cached = facet ? productCounts.value[countKey(facet.slug, value.slug)] : undefined
  return typeof cached === 'number' ? cached : 0
}

// 公开 facets 接口带 product_count，用于补齐后台列表缺失的计数。
const fetchProductCounts = async () => {
  try {
    const res = await adminAPI.getPublicFacets()
    const list = Array.isArray(res.data?.data?.facets) ? res.data.data.facets : []
    const counts: Record<string, number> = {}
    list.forEach((facet: any) => {
      const facetSlug = String(facet?.slug || '')
      const values = Array.isArray(facet?.values) ? facet.values : []
      values.forEach((value: any) => {
        const valueSlug = String(value?.slug || '')
        if (!facetSlug || !valueSlug) return
        counts[countKey(facetSlug, valueSlug)] = Number(value?.product_count || 0)
      })
    })
    productCounts.value = counts
  } catch {
    productCounts.value = {}
  }
}

const showFacetModal = ref(false)
const showValueModal = ref(false)
const isEditingFacet = ref(false)
const isEditingValue = ref(false)

const languages = computed(() => [
  { code: 'zh-CN', name: t('admin.common.lang.zhCN') },
  { code: 'zh-TW', name: t('admin.common.lang.zhTW') },
  { code: 'en-US', name: t('admin.common.lang.enUS') },
])

const emptyLocaleText = (): LocalizedText => ({ 'zh-CN': '', 'zh-TW': '', 'en-US': '' })

const facetForm = reactive({
  id: 0,
  slug: '',
  name: emptyLocaleText(),
  icon: '',
  sort_order: 0,
})

const valueForm = reactive({
  id: 0,
  facet_id: 0,
  slug: '',
  name: emptyLocaleText(),
  sort_order: 0,
})

const selectedFacet = computed(() => facets.value.find((item) => item.id === selectedFacetId.value) || null)

const sortedFacets = computed(() => {
  return [...facets.value].sort((a, b) => {
    const sortDiff = Number(a.sort_order || 0) - Number(b.sort_order || 0)
    if (sortDiff !== 0) return sortDiff
    return a.id - b.id
  })
})

const getCurrentLangName = () => {
  return languages.value.find((item) => item.code === currentLang.value)?.name || t('admin.common.lang.zhCN')
}

const getFacetName = (facet: AdminFacet) => getLocalizedText(facet.name)

const getValueName = (value: AdminFacetValue) => getLocalizedText(value.name)

const fetchFacets = async () => {
  loading.value = true
  try {
    const res = await adminAPI.getFacets()
    const list = Array.isArray(res.data?.data) ? (res.data.data as AdminFacet[]) : []
    facets.value = list
    if (selectedFacetId.value && !list.some((item) => item.id === selectedFacetId.value)) {
      selectedFacetId.value = null
      facetValues.value = []
    }
    if (!selectedFacetId.value && list.length) {
      selectedFacetId.value = sortedFacets.value[0]!.id
    }
  } catch (err: any) {
    facets.value = []
    notifyError(t('admin.facets.errors.loadFailed', { message: err?.message || '' }))
  } finally {
    loading.value = false
  }
  if (selectedFacetId.value) {
    await fetchFacetValues(selectedFacetId.value)
  } else {
    facetValues.value = []
  }
}

const fetchFacetValues = async (facetId: number) => {
  valueLoading.value = true
  try {
    const res = await adminAPI.getFacetValues(facetId)
    const raw = res.data?.data
    const list = Array.isArray(raw) ? (raw as AdminFacetValue[]) : Array.isArray(raw?.values) ? (raw.values as AdminFacetValue[]) : []
    facetValues.value = list
  } catch (err: any) {
    // 单独取值接口不可用时，退回维度列表里内嵌的 values（契约 §3.4 说维度列表带取值）。
    const inline = facets.value.find((item) => item.id === facetId)?.values
    facetValues.value = Array.isArray(inline) ? inline : []
    if (!inline) {
      notifyError(t('admin.facets.errors.loadValuesFailed', { message: err?.message || '' }))
    }
  } finally {
    valueLoading.value = false
  }
}

const selectFacet = async (facetId: number) => {
  selectedFacetId.value = facetId
  await fetchFacetValues(facetId)
}

const openCreateFacetModal = () => {
  isEditingFacet.value = false
  currentLang.value = 'zh-CN'
  Object.assign(facetForm, {
    id: 0,
    slug: '',
    name: emptyLocaleText(),
    icon: '',
    sort_order: 0,
  })
  showFacetModal.value = true
}

const openEditFacetModal = (facet: AdminFacet) => {
  isEditingFacet.value = true
  currentLang.value = 'zh-CN'
  Object.assign(facetForm, {
    id: facet.id,
    slug: facet.slug,
    name: { ...emptyLocaleText(), ...(facet.name || {}) },
    icon: facet.icon || '',
    sort_order: Number(facet.sort_order || 0),
  })
  showFacetModal.value = true
}

const submitFacet = async () => {
  const slug = String(facetForm.slug || '').trim()
  if (!slug) {
    notifyError(t('admin.facets.errors.slugRequired'))
    return
  }
  submitting.value = true
  try {
    const payload = {
      slug,
      name: facetForm.name,
      icon: facetForm.icon,
      sort_order: Number(facetForm.sort_order || 0),
    }
    if (isEditingFacet.value) {
      await adminAPI.updateFacet(facetForm.id, payload)
      notifySuccess(t('admin.facets.messages.facetUpdated'))
    } else {
      await adminAPI.createFacet(payload)
      notifySuccess(t('admin.facets.messages.facetCreated'))
    }
    showFacetModal.value = false
    await fetchFacets()
  } catch (err: any) {
    notifyError(t('admin.facets.errors.operationFailed', { message: err?.message || '' }))
  } finally {
    submitting.value = false
  }
}

const deleteFacet = async (facet: AdminFacet) => {
  const confirmed = await confirmAction({
    description: t('admin.facets.confirmDeleteFacet', { name: getFacetName(facet) }),
    confirmText: t('admin.common.delete'),
    variant: 'destructive',
  })
  if (!confirmed) return
  try {
    await adminAPI.deleteFacet(facet.id)
    notifySuccess(t('admin.facets.messages.facetDeleted'))
    if (selectedFacetId.value === facet.id) {
      selectedFacetId.value = null
    }
    await fetchFacets()
  } catch (err: any) {
    notifyError(t('admin.facets.errors.deleteFailed', { message: err?.message || '' }))
  }
}

const openCreateValueModal = () => {
  if (!selectedFacet.value) {
    notifyError(t('admin.facets.errors.selectFacetFirst'))
    return
  }
  isEditingValue.value = false
  currentLang.value = 'zh-CN'
  Object.assign(valueForm, {
    id: 0,
    facet_id: selectedFacet.value.id,
    slug: '',
    name: emptyLocaleText(),
    sort_order: 0,
  })
  showValueModal.value = true
}

const openEditValueModal = (value: AdminFacetValue) => {
  isEditingValue.value = true
  currentLang.value = 'zh-CN'
  Object.assign(valueForm, {
    id: value.id,
    facet_id: value.facet_id || selectedFacetId.value || 0,
    slug: value.slug,
    name: { ...emptyLocaleText(), ...(value.name || {}) },
    sort_order: Number(value.sort_order || 0),
  })
  showValueModal.value = true
}

const submitValue = async () => {
  const slug = String(valueForm.slug || '').trim()
  if (!slug) {
    notifyError(t('admin.facets.errors.slugRequired'))
    return
  }
  if (!valueForm.facet_id) {
    notifyError(t('admin.facets.errors.selectFacetFirst'))
    return
  }
  submitting.value = true
  try {
    const payload = {
      facet_id: valueForm.facet_id,
      slug,
      name: valueForm.name,
      sort_order: Number(valueForm.sort_order || 0),
    }
    if (isEditingValue.value) {
      await adminAPI.updateFacetValue(valueForm.id, payload)
      notifySuccess(t('admin.facets.messages.valueUpdated'))
    } else {
      await adminAPI.createFacetValue(payload)
      notifySuccess(t('admin.facets.messages.valueCreated'))
    }
    showValueModal.value = false
    if (selectedFacetId.value) {
      await fetchFacetValues(selectedFacetId.value)
    }
    await fetchFacets()
  } catch (err: any) {
    notifyError(t('admin.facets.errors.operationFailed', { message: err?.message || '' }))
  } finally {
    submitting.value = false
  }
}

const deleteValue = async (value: AdminFacetValue) => {
  const confirmed = await confirmAction({
    description: t('admin.facets.confirmDeleteValue', { name: getValueName(value) }),
    confirmText: t('admin.common.delete'),
    variant: 'destructive',
  })
  if (!confirmed) return
  try {
    await adminAPI.deleteFacetValue(value.id)
    notifySuccess(t('admin.facets.messages.valueDeleted'))
    if (selectedFacetId.value) {
      await fetchFacetValues(selectedFacetId.value)
    }
    await fetchFacets()
  } catch (err: any) {
    notifyError(t('admin.facets.errors.deleteFailed', { message: err?.message || '' }))
  }
}

onMounted(() => {
  void fetchFacets()
  void fetchProductCounts()
})
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 class="text-2xl font-semibold">{{ t('admin.facets.title') }}</h1>
        <p class="mt-1 text-sm text-muted-foreground">{{ t('admin.facets.subtitle') }}</p>
      </div>
      <Button class="w-full sm:w-auto" @click="openCreateFacetModal">{{ t('admin.facets.create') }}</Button>
    </div>

    <div class="grid grid-cols-1 gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
      <!-- 左侧：维度列表 -->
      <div class="rounded-xl border border-border bg-card">
        <div class="border-b border-border px-4 py-3">
          <h2 class="text-sm font-semibold">{{ t('admin.facets.facetListTitle') }}</h2>
        </div>
        <div class="p-3">
          <div v-if="loading" class="py-2">
            <TableSkeleton :columns="2" :rows="4" />
          </div>
          <div v-else-if="!sortedFacets.length" class="rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground">
            {{ t('admin.facets.emptyFacets') }}
          </div>
          <ul v-else class="space-y-2">
            <li v-for="facet in sortedFacets" :key="facet.id">
              <div
                class="cursor-pointer rounded-lg border p-3 transition-colors"
                :class="selectedFacetId === facet.id ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40'"
                @click="selectFacet(facet.id)"
              >
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0">
                    <div class="flex items-center gap-2">
                      <img v-if="facet.icon" :src="getImageUrl(facet.icon)" class="h-5 w-5 shrink-0 rounded object-cover" :alt="getFacetName(facet)" />
                      <span class="truncate text-sm font-medium text-foreground">{{ getFacetName(facet) || facet.slug }}</span>
                    </div>
                    <div class="mt-1 font-mono text-xs text-muted-foreground">{{ facet.slug }}</div>
                  </div>
                  <span
                    class="inline-flex shrink-0 cursor-pointer rounded-full border px-2 py-0.5 text-[11px]"
                    :class="facet.is_active ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-border bg-muted/30 text-muted-foreground'"
                    :title="facet.is_active ? t('admin.facets.status.active') : t('admin.facets.status.inactive')"
                  >
                    {{ facet.is_active ? t('admin.facets.status.active') : t('admin.facets.status.inactive') }}
                  </span>
                </div>
                <div class="mt-2 flex items-center gap-2">
                  <Button size="sm" variant="outline" @click.stop="openEditFacetModal(facet)">{{ t('admin.facets.actions.edit') }}</Button>
                  <Button size="sm" variant="destructive" @click.stop="deleteFacet(facet)">{{ t('admin.facets.actions.delete') }}</Button>
                </div>
              </div>
            </li>
          </ul>
        </div>
      </div>

      <!-- 右侧：取值列表 -->
      <div class="rounded-xl border border-border bg-card overflow-hidden">
        <div class="flex flex-col gap-3 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 class="text-sm font-semibold">{{ t('admin.facets.valueListTitle') }}</h2>
            <p v-if="selectedFacet" class="mt-1 text-xs text-muted-foreground">
              {{ t('admin.facets.currentFacet', { name: getFacetName(selectedFacet) || selectedFacet.slug }) }}
            </p>
          </div>
          <Button size="sm" :disabled="!selectedFacet" @click="openCreateValueModal">{{ t('admin.facets.createValue') }}</Button>
        </div>

        <div class="overflow-x-auto">
          <Table class="min-w-[640px]">
            <TableHeader class="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
              <TableRow>
                <TableHead class="px-6 py-3">{{ t('admin.facets.table.id') }}</TableHead>
                <TableHead class="px-6 py-3">{{ t('admin.facets.table.name') }}</TableHead>
                <TableHead class="px-6 py-3">{{ t('admin.facets.table.slug') }}</TableHead>
                <TableHead class="px-6 py-3">{{ t('admin.facets.table.sort') }}</TableHead>
                <TableHead class="px-6 py-3">{{ t('admin.facets.table.productCount') }}</TableHead>
                <TableHead class="px-6 py-3">{{ t('admin.facets.table.status') }}</TableHead>
                <TableHead class="px-6 py-3 text-right">{{ t('admin.facets.table.action') }}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody class="divide-y divide-border">
              <TableRow v-if="valueLoading">
                <TableCell :colspan="7" class="p-0">
                  <TableSkeleton :columns="7" :rows="4" />
                </TableCell>
              </TableRow>
              <TableRow v-else-if="!selectedFacet">
                <TableCell colspan="7" class="px-6 py-8 text-center text-muted-foreground">{{ t('admin.facets.selectFacetTip') }}</TableCell>
              </TableRow>
              <TableRow v-else-if="!facetValues.length">
                <TableCell colspan="7" class="px-6 py-8 text-center text-muted-foreground">{{ t('admin.facets.emptyValues') }}</TableCell>
              </TableRow>
              <TableRow v-for="value in facetValues" :key="value.id" class="hover:bg-muted/30">
                <TableCell class="px-6 py-4">{{ value.id }}</TableCell>
                <TableCell class="min-w-[200px] px-6 py-4 font-medium text-foreground break-words">{{ getValueName(value) }}</TableCell>
                <TableCell class="min-w-[180px] px-6 py-4 font-mono text-muted-foreground break-all">{{ value.slug }}</TableCell>
                <TableCell class="px-6 py-4 font-mono text-muted-foreground">{{ value.sort_order }}</TableCell>
                <TableCell class="px-6 py-4 font-mono text-muted-foreground">{{ getValueProductCount(value) }}</TableCell>
                <TableCell class="px-6 py-4">
                  <span
                    class="inline-flex rounded-full border px-2.5 py-1 text-xs"
                    :class="value.is_active ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-border bg-muted/30 text-muted-foreground'"
                  >
                    {{ value.is_active ? t('admin.facets.status.active') : t('admin.facets.status.inactive') }}
                  </span>
                </TableCell>
                <TableCell class="px-6 py-4 text-right">
                  <div class="flex items-center justify-end gap-2">
                    <Button size="sm" variant="outline" @click="openEditValueModal(value)">{{ t('admin.facets.actions.edit') }}</Button>
                    <Button size="sm" variant="destructive" @click="deleteValue(value)">{{ t('admin.facets.actions.delete') }}</Button>
                  </div>
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </div>
    </div>

    <!-- 维度编辑弹窗 -->
    <Dialog v-model:open="showFacetModal" @update:open="(value) => { if (!value) showFacetModal = false }">
      <DialogScrollContent class="w-[calc(100vw-1rem)] max-w-lg p-4 sm:p-6" @interact-outside="(e) => e.preventDefault()">
        <DialogHeader>
          <DialogTitle>{{ isEditingFacet ? t('admin.facets.modal.editTitle') : t('admin.facets.modal.createTitle') }}</DialogTitle>
        </DialogHeader>
        <form class="space-y-6" @submit.prevent="submitFacet">
          <div class="border-b border-border">
            <div class="flex gap-2 overflow-x-auto pb-1 sm:gap-4">
              <button
                v-for="lang in languages"
                :key="lang.code"
                type="button"
                class="shrink-0 border-b-2 px-3 py-2 text-sm font-medium sm:px-4"
                :class="currentLang === lang.code ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'"
                @click="currentLang = lang.code"
              >
                {{ lang.name }}
              </button>
            </div>
          </div>

          <div>
            <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.facets.form.name', { lang: getCurrentLangName() }) }}</label>
            <Input v-model="facetForm.name[currentLang]" :placeholder="t('admin.facets.form.namePlaceholder')" />
          </div>

          <div>
            <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.facets.form.slug') }}</label>
            <Input v-model="facetForm.slug" :placeholder="t('admin.facets.form.slugPlaceholder')" />
            <p class="mt-1 text-xs text-muted-foreground">{{ t('admin.facets.form.slugTip') }}</p>
          </div>

          <div>
            <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.facets.form.icon') }}</label>
            <MediaPicker v-model="facetForm.icon" scene="category" />
          </div>

          <div>
            <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.facets.form.sortOrder') }}</label>
            <Input v-model.number="facetForm.sort_order" type="number" placeholder="0" />
            <p class="mt-1 text-xs text-muted-foreground">{{ t('admin.facets.form.sortTip') }}</p>
          </div>

          <div class="flex flex-col-reverse gap-3 border-t border-border pt-6 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" class="w-full sm:w-auto" @click="showFacetModal = false">{{ t('admin.common.cancel') }}</Button>
            <Button type="submit" class="w-full sm:w-auto" :disabled="submitting">
              {{ isEditingFacet ? t('admin.facets.actions.saveChanges') : t('admin.facets.actions.createNow') }}
            </Button>
          </div>
        </form>
      </DialogScrollContent>
    </Dialog>

    <!-- 取值编辑弹窗 -->
    <Dialog v-model:open="showValueModal" @update:open="(value) => { if (!value) showValueModal = false }">
      <DialogScrollContent class="w-[calc(100vw-1rem)] max-w-lg p-4 sm:p-6" @interact-outside="(e) => e.preventDefault()">
        <DialogHeader>
          <DialogTitle>{{ isEditingValue ? t('admin.facets.modal.editValueTitle') : t('admin.facets.modal.createValueTitle') }}</DialogTitle>
        </DialogHeader>
        <form class="space-y-6" @submit.prevent="submitValue">
          <div class="border-b border-border">
            <div class="flex gap-2 overflow-x-auto pb-1 sm:gap-4">
              <button
                v-for="lang in languages"
                :key="lang.code"
                type="button"
                class="shrink-0 border-b-2 px-3 py-2 text-sm font-medium sm:px-4"
                :class="currentLang === lang.code ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'"
                @click="currentLang = lang.code"
              >
                {{ lang.name }}
              </button>
            </div>
          </div>

          <div>
            <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.facets.form.name', { lang: getCurrentLangName() }) }}</label>
            <Input v-model="valueForm.name[currentLang]" :placeholder="t('admin.facets.form.valueNamePlaceholder')" />
          </div>

          <div>
            <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.facets.form.slug') }}</label>
            <Input v-model="valueForm.slug" :placeholder="t('admin.facets.form.valueSlugPlaceholder')" />
          </div>

          <div>
            <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.facets.form.facet') }}</label>
            <Select
              :model-value="String(valueForm.facet_id || 0)"
              @update:model-value="(value) => { valueForm.facet_id = Number(value || 0) || 0 }"
            >
              <SelectTrigger class="h-9 w-full">
                <SelectValue :placeholder="t('admin.facets.form.facetPlaceholder')" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem v-for="facet in sortedFacets" :key="facet.id" :value="String(facet.id)">
                  {{ getFacetName(facet) || facet.slug }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div>
            <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.facets.form.sortOrder') }}</label>
            <Input v-model.number="valueForm.sort_order" type="number" placeholder="0" />
            <p class="mt-1 text-xs text-muted-foreground">{{ t('admin.facets.form.sortTip') }}</p>
          </div>

          <div class="flex flex-col-reverse gap-3 border-t border-border pt-6 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" class="w-full sm:w-auto" @click="showValueModal = false">{{ t('admin.common.cancel') }}</Button>
            <Button type="submit" class="w-full sm:w-auto" :disabled="submitting">
              {{ isEditingValue ? t('admin.facets.actions.saveChanges') : t('admin.facets.actions.createNow') }}
            </Button>
          </div>
        </form>
      </DialogScrollContent>
    </Dialog>
  </div>
</template>
