<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { adminAPI } from '@/api/admin'
import type { AdminOrder } from '@/api/types'
import IdCell from '@/components/IdCell.vue'
import { Button } from '@/components/ui/button'
import { Dialog, DialogScrollContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Card, CardContent } from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

const props = defineProps<{
  modelValue: boolean
  order: AdminOrder | null
  siteCurrency: string
  parentId?: number | null
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
  (e: 'success', parentId?: number | null): void
}>()

const { t } = useI18n()

const detailLoading = ref(false)
const detailError = ref('')
const selectedOrder = ref<AdminOrder | null>(null)

// 当前录入交付的目标子单。
// 后台订单列表会同时展示父单与子单，若不显式限定，可能把**其它订单**的子单
// （例如已取消的子单）带进发货表单。这里只允许选择当前订单下、仍可发货的子单。
const targetOrderId = ref<number | null>(null)

// 已取消 / 已关闭的订单状态：这些子单一律不能进入发货目标列表。
const NON_FULFILLABLE_STATUSES = ['canceled', 'cancelled', 'closed', 'refunded', 'failed']

const isFulfillableOrder = (order: AdminOrder | null): boolean => {
  if (!order) return false
  if (order.fulfillment) return false
  // 已取消的子单（例如 DJ20261225122910760805-01）不能发货。
  const status = String(order.status || '').toLowerCase()
  if (NON_FULFILLABLE_STATUSES.includes(status)) return false
  if (order.status !== 'paid' && order.status !== 'fulfilling') return false
  if (Array.isArray(order.items) && order.items.length > 0) {
    return order.items.every((item) => item.fulfillment_type === 'manual')
  }
  return false
}

// 当前订单（父单或直接子单）下可发货的子单列表。
//
// 后端已经把可发货子单单独放在 fulfillable_children 里，children 仍然保留
// 全部子订单（包括已取消的），这样订单详情里还能看到「这一单被取消了」，
// 只是它不会进到发货候选里。
const fulfillableChildren = computed<AdminOrder[]>(() => {
  const order = selectedOrder.value
  if (!order) return []
  // 已经是子单：只能给自己发货。
  if (order.parent_id != null) return isFulfillableOrder(order) ? [order] : []
  const children = Array.isArray(order.fulfillable_children) ? order.fulfillable_children : []
  // 只列出**当前订单**下仍可发货的子单：
  //   1) parent_id 必须指向当前订单（挡住别的订单的子单）；
  //   2) 状态必须仍可发货（挡住已取消的子单）。
  return children.filter((child) => {
    if (!child) return false
    if (child.parent_id != null && Number(child.parent_id) !== Number(order.id)) return false
    return isFulfillableOrder(child)
  })
})

// 表单里展示的目标订单：父单没有可发货子单时，用父单自身。
const targetOrder = computed<AdminOrder | null>(() => {
  const order = selectedOrder.value
  if (!order) return null
  const candidates = fulfillableChildren.value
  if (!candidates.length) return null
  const picked = candidates.find((c) => c.id === targetOrderId.value)
  return picked || candidates[0] || null
})

const fulfillmentSubmitting = ref(false)
const fulfillmentError = ref('')
const fulfillmentSuccess = ref('')
const fulfillmentForm = reactive({
  note: '',
  entries: [] as Array<{ key: string; value: string }>,
})

const createEmptyDeliveryEntry = () => ({ key: '', value: '' })

const addDeliveryEntry = () => {
  fulfillmentForm.entries.push(createEmptyDeliveryEntry())
}

const removeDeliveryEntry = (index: number) => {
  fulfillmentForm.entries.splice(index, 1)
}

// 交付字段名中文映射：carrier -> 快递公司，tracking_no -> 运单号。
const DELIVERY_FIELD_LABELS: Record<string, string> = {
  carrier: '快递公司',
  tracking_no: '运单号',
}

const deliveryFieldLabel = (key: string) => {
  const raw = String(key || '').trim()
  if (!raw) return t('admin.orders.fulfillmentDeliveryKeyPlaceholder')
  return DELIVERY_FIELD_LABELS[raw] || t('admin.orders.fulfillmentDeliveryKeyPlaceholder')
}

const buildDeliveryDataPayload = () => {
  const note = String(fulfillmentForm.note || '').trim()
  const entries = fulfillmentForm.entries
    .map((item) => ({
      key: String(item.key || '').trim(),
      value: String(item.value || '').trim(),
    }))
    .filter((item) => item.key || item.value)

  const payload: Record<string, unknown> = {}
  if (note) {
    payload.note = note
  }
  if (entries.length) {
    payload.entries = entries
  }
  return payload
}

const hasFulfillmentSubmitData = () => {
  const data = buildDeliveryDataPayload()
  return Object.keys(data).length > 0
}

const resetFulfillmentForm = () => {
  targetOrderId.value = null
  fulfillmentForm.note = ''
  fulfillmentForm.entries = [createEmptyDeliveryEntry()]
  fulfillmentError.value = ''
  fulfillmentSuccess.value = ''
}

const fetchOrderDetail = async (orderId: number) => {
  detailLoading.value = true
  detailError.value = ''
  selectedOrder.value = null
  try {
    const response = await adminAPI.getOrder(orderId)
    selectedOrder.value = response.data.data
  } catch (err: any) {
    detailError.value = err?.message || t('admin.orders.detailFetchFailed')
  } finally {
    detailLoading.value = false
  }
}

const submitFulfillment = async () => {
  const target = targetOrder.value
  if (!target) {
    fulfillmentError.value = t('admin.orders.fulfillmentNoFulfillableTarget')
    return
  }
  fulfillmentError.value = ''
  fulfillmentSuccess.value = ''
  if (!hasFulfillmentSubmitData()) {
    fulfillmentError.value = t('admin.orders.fulfillmentSubmitRequired')
    return
  }
  fulfillmentSubmitting.value = true
  try {
    await adminAPI.createFulfillment({
      order_id: Number(target.id),
      delivery_data: buildDeliveryDataPayload(),
    })
    fulfillmentSuccess.value = t('admin.orders.fulfillmentSuccess')
    emit('success', props.parentId)
  } catch (err: any) {
    fulfillmentError.value = err?.message || t('admin.orders.fulfillmentFailed')
  } finally {
    fulfillmentSubmitting.value = false
  }
}

const handleClose = () => {
  emit('update:modelValue', false)
  selectedOrder.value = null
  detailError.value = ''
  resetFulfillmentForm()
}

// Watch for the order prop to trigger detail fetch
watch(
  () => props.order,
  (newOrder) => {
    if (newOrder && props.modelValue) {
      resetFulfillmentForm()
      fetchOrderDetail(newOrder.id)
    }
  }
)

watch(
  () => props.modelValue,
  (open) => {
    if (open && props.order) {
      resetFulfillmentForm()
      fetchOrderDetail(props.order.id)
    }
    if (!open) {
      handleClose()
    }
  }
)
</script>

<template>
  <Dialog :open="modelValue" @update:open="(value) => { if (!value) handleClose() }">
    <DialogScrollContent class="w-[calc(100vw-1rem)] max-w-2xl p-4 sm:p-6">
      <DialogHeader>
        <DialogTitle>{{ t('admin.orders.fulfillmentModalTitle') }}</DialogTitle>
      </DialogHeader>
      <div class="space-y-4">
        <div v-if="detailLoading" class="h-24 rounded-lg border border-border bg-muted/40 animate-pulse"></div>
        <div v-else-if="detailError" class="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {{ detailError }}
        </div>
        <div v-else-if="selectedOrder" class="space-y-4">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Card class="rounded-lg border-border bg-background shadow-none">
              <CardContent class="p-3">
                <div class="text-xs text-muted-foreground">{{ t('admin.orders.table.id') }}</div>
                <div class="text-foreground font-mono mt-1">
                  <IdCell :value="selectedOrder.id" />
                </div>
              </CardContent>
            </Card>
            <Card class="rounded-lg border-border bg-background shadow-none">
              <CardContent class="p-3">
                <div class="text-xs text-muted-foreground">{{ t('admin.orders.detailOrderNo') }}</div>
                <div class="text-foreground mt-1 font-mono break-all">{{ selectedOrder.order_no }}</div>
                <div v-if="targetOrder && targetOrder.id !== selectedOrder.id" class="mt-2 rounded-md border border-border bg-muted/30 p-2">
                  <div class="text-xs text-muted-foreground">{{ t('admin.orders.fulfillmentTargetOrder') }}</div>
                  <div class="mt-0.5 text-xs font-medium text-foreground break-all">{{ targetOrder.order_no }}</div>
                </div>
              </CardContent>
            </Card>
          </div>

          <div v-if="!targetOrder" class="rounded-lg border border-border bg-muted/20 p-3 text-sm text-muted-foreground">
            {{ t('admin.orders.fulfillmentNoFulfillableTarget') }}
          </div>
          <form v-else class="space-y-4" @submit.prevent="submitFulfillment">
            <div>
              <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.orders.fulfillmentNote') }}</label>
              <Textarea
                v-model="fulfillmentForm.note"
                rows="3"
                :placeholder="t('admin.orders.fulfillmentNotePlaceholder')"
              />
            </div>

            <div v-if="fulfillableChildren.length > 1" class="rounded-lg border border-border bg-muted/20 p-3 space-y-2">
              <div class="text-xs font-medium text-muted-foreground">{{ t('admin.orders.fulfillmentTargetOrder') }}</div>
              <Select v-model="targetOrderId" :class="'w-full'">
                <SelectTrigger class="h-9 w-full">
                  <SelectValue :placeholder="t('admin.orders.fulfillmentTargetOrderPlaceholder')" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem v-for="child in fulfillableChildren" :key="child.id" :value="String(child.id)">
                    {{ child.order_no }}
                  </SelectItem>
                </SelectContent>
              </Select>
              <div class="text-xs text-muted-foreground">{{ t('admin.orders.fulfillmentTargetOrderHint') }}</div>
            </div>

            <div class="rounded-lg border border-border bg-muted/20 p-3 space-y-3">
              <div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div class="text-xs font-medium text-muted-foreground">{{ t('admin.orders.fulfillmentDeliveryData') }}</div>
                <Button class="w-full sm:w-auto" type="button" size="sm" variant="outline" @click="addDeliveryEntry">
                  {{ t('admin.orders.fulfillmentAddDeliveryField') }}
                </Button>
              </div>
              <div class="space-y-2">
                <div v-for="(entry, entryIndex) in fulfillmentForm.entries" :key="entryIndex" class="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-2">
                  <Input v-model="entry.key" :placeholder="deliveryFieldLabel(entry.key)" />
                  <Input v-model="entry.value" :placeholder="t('admin.orders.fulfillmentDeliveryValuePlaceholder')" />
                  <Button class="w-full md:w-auto" type="button" size="sm" variant="destructive" @click="removeDeliveryEntry(entryIndex)">
                    {{ t('admin.common.delete') }}
                  </Button>
                </div>
              </div>
            </div>

            <div v-if="fulfillmentError" class="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              {{ fulfillmentError }}
            </div>
            <div v-if="fulfillmentSuccess" class="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
              {{ fulfillmentSuccess }}
            </div>

            <div class="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <Button class="w-full sm:w-auto" type="button" variant="outline" size="sm" @click="resetFulfillmentForm">
                {{ t('admin.common.reset') }}
              </Button>
              <Button class="w-full sm:w-auto" type="submit" size="sm" :disabled="fulfillmentSubmitting">
                {{ fulfillmentSubmitting ? t('admin.orders.fulfillmentSubmitting') : t('admin.orders.fulfillmentSubmit') }}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </DialogScrollContent>
  </Dialog>
</template>
