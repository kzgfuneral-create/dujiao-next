<script setup lang="ts">
// 商品信息编辑器（C2/C3/C4 统一落点，契约 §2.4）。
//
// 数据结构：product_info 是「多语言 → 单语言内容」的对象，例如
// {
//   "zh-CN": {
//     "attributes": [{ "label": "运营商", "value": "英国 EE" }],
//     "packages":   [{ "sku_code": "GLOBE-22G-30D", "title": "22GB 套餐", "data": "22GB",
//                     "validity": "30天", "region": "英国", "note": "含语音" }],
//     "tariffs":    [{ "service": "接收短信", "charge": "免费", "note": "" }],
//     "keep_number": "每 90 天消费 1 英镑可保号",
//     "renewal":    { "title": "...", "url": "https://example.com", "body": "..." },
//     "notice":     "严禁用于黑灰产..."
//   }
// }
//
// 编辑方式与现有 instructions 字段一致：顶部语言 Tab 切换 currentLang，
// 只编辑当前语言的内容；未编辑过的语言保持原值，提交时整体带上。
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AdminProductSKU, ProductInfo, ProductInfoLocale } from '@/api/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

const props = defineProps<{
  modelValue: ProductInfo
  currentLang: string
  skus: AdminProductSKU[]
}>()

const emit = defineEmits<{
  'update:modelValue': [value: ProductInfo]
}>()

const { t } = useI18n()

const LOCALES = ['zh-CN', 'zh-TW', 'en-US'] as const

// 兼容后端返回的缺省字段：任何一层缺失都补成空结构，避免模板里到处判空。
const normalizeLocaleContent = (raw: unknown): ProductInfoLocale => {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>
  const attributes = Array.isArray(source.attributes)
    ? source.attributes.map((item: any) => ({
        label: String(item?.label ?? ''),
        value: String(item?.value ?? ''),
      }))
    : []
  const packages = Array.isArray(source.packages)
    ? source.packages.map((item: any) => ({
        sku_code: String(item?.sku_code ?? ''),
        title: String(item?.title ?? ''),
        data: String(item?.data ?? ''),
        validity: String(item?.validity ?? ''),
        region: String(item?.region ?? ''),
        note: String(item?.note ?? ''),
      }))
    : []
  const tariffs = Array.isArray(source.tariffs)
    ? source.tariffs.map((item: any) => ({
        service: String(item?.service ?? ''),
        charge: String(item?.charge ?? ''),
        note: String(item?.note ?? ''),
      }))
    : []
  const renewal = (source.renewal && typeof source.renewal === 'object' ? source.renewal : {}) as Record<string, any>
  return {
    attributes,
    packages,
    tariffs,
    keep_number: String(source.keep_number ?? ''),
    renewal: {
      title: String(renewal.title ?? ''),
      url: String(renewal.url ?? ''),
      body: String(renewal.body ?? ''),
    },
    notice: String(source.notice ?? ''),
  }
}

const normalizeProductInfo = (raw: unknown): ProductInfo => {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>
  const result: ProductInfo = {}
  LOCALES.forEach((code) => {
    result[code] = normalizeLocaleContent(source[code])
  })
  // 保留后端返回的其它语言键（防止非固定语言的拓展内容被丢弃）
  Object.keys(source).forEach((code) => {
    if (!LOCALES.includes(code as (typeof LOCALES)[number])) {
      result[code] = normalizeLocaleContent(source[code])
    }
  })
  return result
}

// 当前语言的编辑副本：直接操作它，写回时整体替换 modelValue。
const currentContent = computed<ProductInfoLocale>(() => {
  const info = props.modelValue || {}
  return normalizeLocaleContent(info[props.currentLang])
})

const updateCurrent = (mutate: (content: ProductInfoLocale) => void) => {
  const next = normalizeProductInfo(props.modelValue)
  const content = normalizeLocaleContent(next[props.currentLang])
  mutate(content)
  next[props.currentLang] = content
  emit('update:modelValue', next)
}

const addAttribute = () => {
  updateCurrent((content) => {
    content.attributes.push({ label: '', value: '' })
  })
}

const removeAttribute = (index: number) => {
  updateCurrent((content) => {
    content.attributes.splice(index, 1)
  })
}

const addPackage = () => {
  updateCurrent((content) => {
    content.packages.push({ sku_code: '', title: '', data: '', validity: '', region: '', note: '' })
  })
}

const removePackage = (index: number) => {
  updateCurrent((content) => {
    content.packages.splice(index, 1)
  })
}

const addTariff = () => {
  updateCurrent((content) => {
    content.tariffs.push({ service: '', charge: '', note: '' })
  })
}

const removeTariff = (index: number) => {
  updateCurrent((content) => {
    content.tariffs.splice(index, 1)
  })
}

const updateKeepNumber = (value: string) => {
  updateCurrent((content) => {
    content.keep_number = value
  })
}

const updateRenewal = (field: 'title' | 'url' | 'body', value: string) => {
  updateCurrent((content) => {
    content.renewal[field] = value
  })
}

const updateNotice = (value: string) => {
  updateCurrent((content) => {
    content.notice = value
  })
}

// SKU 下拉候选：当前商品的 SKU 编码。套餐卡片通过 sku_code 关联 SKU，
// 前台用该 SKU 的实时价格/库存渲染，所以这里只能选本商品已有的编码。
const skuOptions = computed(() => {
  const rows = Array.isArray(props.skus) ? props.skus : []
  return rows
    .map((item) => String(item?.sku_code || '').trim())
    .filter((code) => code !== '')
})
</script>

<template>
  <div class="col-span-1 md:col-span-2 rounded-xl border border-border bg-muted/20 p-4 space-y-6">
    <div>
      <h3 class="text-sm font-semibold text-foreground">{{ t('admin.products.form.productInfoTitle') }}</h3>
      <p class="text-xs text-muted-foreground mt-1">{{ t('admin.products.form.productInfoTip', { lang: props.currentLang }) }}</p>
    </div>

    <!-- 核心信息 -->
    <section class="space-y-3">
      <div class="flex items-center justify-between">
        <h4 class="text-xs font-semibold text-foreground">{{ t('admin.products.form.productInfoAttributesTitle') }}</h4>
        <Button type="button" size="sm" variant="outline" @click="addAttribute">
          {{ t('admin.products.form.productInfoAddAttribute') }}
        </Button>
      </div>
      <p class="text-xs text-muted-foreground">{{ t('admin.products.form.productInfoAttributesTip') }}</p>

      <div v-if="!currentContent.attributes.length" class="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
        {{ t('admin.products.form.productInfoAttributesEmpty') }}
      </div>

      <div v-for="(item, index) in currentContent.attributes" :key="`attr-${index}`" class="rounded-lg border border-border bg-background p-3 space-y-3">
        <div class="flex items-center justify-between">
          <div class="text-xs font-medium text-muted-foreground">{{ t('admin.products.form.productInfoAttributeTitle', { index: index + 1 }) }}</div>
          <Button type="button" size="sm" variant="destructive" @click="removeAttribute(index)">
            {{ t('admin.products.form.productInfoRemoveRow') }}
          </Button>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.products.form.productInfoAttributeLabel') }}</label>
            <Input
              :model-value="item.label"
              :placeholder="t('admin.products.form.productInfoAttributeLabelPlaceholder')"
              @update:model-value="(value: string | number) => updateCurrent((content) => { content.attributes[index]!.label = String(value) })"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.products.form.productInfoAttributeValue') }}</label>
            <Input
              :model-value="item.value"
              :placeholder="t('admin.products.form.productInfoAttributeValuePlaceholder')"
              @update:model-value="(value: string | number) => updateCurrent((content) => { content.attributes[index]!.value = String(value) })"
            />
          </div>
        </div>
      </div>
    </section>

    <!-- 套餐卡片 -->
    <section class="space-y-3">
      <div class="flex items-center justify-between">
        <h4 class="text-xs font-semibold text-foreground">{{ t('admin.products.form.productInfoPackagesTitle') }}</h4>
        <Button type="button" size="sm" variant="outline" @click="addPackage">
          {{ t('admin.products.form.productInfoAddPackage') }}
        </Button>
      </div>
      <p class="text-xs text-muted-foreground">{{ t('admin.products.form.productInfoPackagesTip') }}</p>

      <div v-if="!currentContent.packages.length" class="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
        {{ t('admin.products.form.productInfoPackagesEmpty') }}
      </div>

      <div v-for="(item, index) in currentContent.packages" :key="`pkg-${index}`" class="rounded-lg border border-border bg-background p-3 space-y-3">
        <div class="flex items-center justify-between">
          <div class="text-xs font-medium text-muted-foreground">{{ t('admin.products.form.productInfoPackageTitle', { index: index + 1 }) }}</div>
          <Button type="button" size="sm" variant="destructive" @click="removePackage(index)">
            {{ t('admin.products.form.productInfoRemoveRow') }}
          </Button>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.products.form.productInfoPackageSku') }}</label>
            <Select
              :model-value="item.sku_code || '__none__'"
              @update:model-value="(value) => updateCurrent((content) => { content.packages[index]!.sku_code = value === '__none__' ? '' : String(value) })"
            >
              <SelectTrigger class="h-9 w-full">
                <SelectValue :placeholder="t('admin.products.form.productInfoPackageSkuPlaceholder')" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">{{ t('admin.products.form.productInfoPackageSkuPlaceholder') }}</SelectItem>
                <SelectItem v-for="code in skuOptions" :key="code" :value="code">{{ code }}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.products.form.productInfoPackageTitleField') }}</label>
            <Input
              :model-value="item.title"
              :placeholder="t('admin.products.form.productInfoPackageTitlePlaceholder')"
              @update:model-value="(value: string | number) => updateCurrent((content) => { content.packages[index]!.title = String(value) })"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.products.form.productInfoPackageData') }}</label>
            <Input
              :model-value="item.data"
              :placeholder="t('admin.products.form.productInfoPackageDataPlaceholder')"
              @update:model-value="(value: string | number) => updateCurrent((content) => { content.packages[index]!.data = String(value) })"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.products.form.productInfoPackageValidity') }}</label>
            <Input
              :model-value="item.validity"
              :placeholder="t('admin.products.form.productInfoPackageValidityPlaceholder')"
              @update:model-value="(value: string | number) => updateCurrent((content) => { content.packages[index]!.validity = String(value) })"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.products.form.productInfoPackageRegion') }}</label>
            <Input
              :model-value="item.region"
              :placeholder="t('admin.products.form.productInfoPackageRegionPlaceholder')"
              @update:model-value="(value: string | number) => updateCurrent((content) => { content.packages[index]!.region = String(value) })"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.products.form.productInfoPackageNote') }}</label>
            <Input
              :model-value="item.note"
              :placeholder="t('admin.products.form.productInfoPackageNotePlaceholder')"
              @update:model-value="(value: string | number) => updateCurrent((content) => { content.packages[index]!.note = String(value) })"
            />
          </div>
        </div>
      </div>
    </section>

    <!-- 漫游资费 -->
    <section class="space-y-3">
      <div class="flex items-center justify-between">
        <h4 class="text-xs font-semibold text-foreground">{{ t('admin.products.form.productInfoTariffsTitle') }}</h4>
        <Button type="button" size="sm" variant="outline" @click="addTariff">
          {{ t('admin.products.form.productInfoAddTariff') }}
        </Button>
      </div>
      <p class="text-xs text-muted-foreground">{{ t('admin.products.form.productInfoTariffsTip') }}</p>

      <div v-if="!currentContent.tariffs.length" class="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
        {{ t('admin.products.form.productInfoTariffsEmpty') }}
      </div>

      <div v-for="(item, index) in currentContent.tariffs" :key="`tariff-${index}`" class="rounded-lg border border-border bg-background p-3 space-y-3">
        <div class="flex items-center justify-between">
          <div class="text-xs font-medium text-muted-foreground">{{ t('admin.products.form.productInfoTariffTitle', { index: index + 1 }) }}</div>
          <Button type="button" size="sm" variant="destructive" @click="removeTariff(index)">
            {{ t('admin.products.form.productInfoRemoveRow') }}
          </Button>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.products.form.productInfoTariffService') }}</label>
            <Input
              :model-value="item.service"
              :placeholder="t('admin.products.form.productInfoTariffServicePlaceholder')"
              @update:model-value="(value: string | number) => updateCurrent((content) => { content.tariffs[index]!.service = String(value) })"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.products.form.productInfoTariffCharge') }}</label>
            <Input
              :model-value="item.charge"
              :placeholder="t('admin.products.form.productInfoTariffChargePlaceholder')"
              @update:model-value="(value: string | number) => updateCurrent((content) => { content.tariffs[index]!.charge = String(value) })"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.products.form.productInfoTariffNote') }}</label>
            <Input
              :model-value="item.note"
              :placeholder="t('admin.products.form.productInfoTariffNotePlaceholder')"
              @update:model-value="(value: string | number) => updateCurrent((content) => { content.tariffs[index]!.note = String(value) })"
            />
          </div>
        </div>
      </div>
    </section>

    <!-- 保号规则 -->
    <section class="space-y-3">
      <h4 class="text-xs font-semibold text-foreground">{{ t('admin.products.form.productInfoKeepNumberTitle') }}</h4>
      <p class="text-xs text-muted-foreground">{{ t('admin.products.form.productInfoKeepNumberTip') }}</p>
      <Input
        :model-value="currentContent.keep_number"
        :placeholder="t('admin.products.form.productInfoKeepNumberPlaceholder')"
        @update:model-value="(value: string | number) => updateKeepNumber(String(value))"
      />
    </section>

    <!-- 续费引导 -->
    <section class="space-y-3">
      <h4 class="text-xs font-semibold text-foreground">{{ t('admin.products.form.productInfoRenewalTitle') }}</h4>
      <p class="text-xs text-muted-foreground">{{ t('admin.products.form.productInfoRenewalTip') }}</p>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.products.form.productInfoRenewalTitleField') }}</label>
          <Input
            :model-value="currentContent.renewal.title"
            :placeholder="t('admin.products.form.productInfoRenewalTitlePlaceholder')"
            @update:model-value="(value: string | number) => updateRenewal('title', String(value))"
          />
        </div>
        <div>
          <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.products.form.productInfoRenewalUrl') }}</label>
          <Input
            :model-value="currentContent.renewal.url"
            :placeholder="t('admin.products.form.productInfoRenewalUrlPlaceholder')"
            @update:model-value="(value: string | number) => updateRenewal('url', String(value))"
          />
        </div>
      </div>
      <div>
        <label class="block text-xs font-medium text-muted-foreground mb-1.5">{{ t('admin.products.form.productInfoRenewalBody') }}</label>
        <Textarea
          :model-value="currentContent.renewal.body"
          rows="3"
          :placeholder="t('admin.products.form.productInfoRenewalBodyPlaceholder')"
          @update:model-value="(value: string | number) => updateRenewal('body', String(value))"
        />
      </div>
    </section>

    <!-- 重要提醒 -->
    <section class="space-y-3">
      <h4 class="text-xs font-semibold text-foreground">{{ t('admin.products.form.productInfoNoticeTitle') }}</h4>
      <p class="text-xs text-muted-foreground">{{ t('admin.products.form.productInfoNoticeTip') }}</p>
      <Textarea
        :model-value="currentContent.notice"
        rows="3"
        :placeholder="t('admin.products.form.productInfoNoticePlaceholder')"
        @update:model-value="(value: string | number) => updateNotice(String(value))"
      />
    </section>
  </div>
</template>
