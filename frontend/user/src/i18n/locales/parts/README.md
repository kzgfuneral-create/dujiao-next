# i18n 分片合并说明（lane 并行用）

## 为什么需要分片

本次整改有多条并行 lane，每条都要往三语 locale 里加文案。直接改
`frontend/user/src/i18n/locales/{zh-CN,zh-TW,en-US}.json` 会产生冲突。

## 约定

每条 lane 把自己的新增文案写成一个**分片文件**：

```
frontend/user/src/i18n/locales/parts/<lane>.zh-CN.json
frontend/user/src/i18n/locales/parts/<lane>.zh-TW.json
frontend/user/src/i18n/locales/parts/<lane>.en-US.json
```

分片是**扁平或嵌套的片段**，结构与主 locale 文件一致（顶层 key 与主文件同名，
内部按主文件的嵌套深度对齐）。例如 lane 要加 `checkout.guestLookupHint`：

```json
{
  "checkout": {
    "guestLookupHint": "游客查单请使用订单号与手机号后四位"
  }
}
```

## 合并

合并由**主助手**在所有 lane 交付后统一执行一次：

```bash
cd frontend/user
node scripts/merge-locale-parts.mjs
```

脚本行为：
- 读 `locales/parts/*.zh-CN.json` 等，按文件名排序依次深度合并进主 locale 文件。
- 冲突检测：若某个 key 在主文件里已存在且值不同 → **报错退出**，不静默覆盖。
- 合并完成后删除已合并的分片文件。
- 主 locale 文件保持原有的 key 顺序（不重排），只追加新 key。

## 硬性要求

- **不要**直接修改 `locales/{zh-CN,zh-TW,en-US}.json` 主文件。
- 分片文件名用 lane 名，形如 `checkout.zh-CN.json`。
- 三语必须齐全：zh-CN / zh-TW / en-US 缺一不可（合并脚本会检查）。
- 分片里的 key 不要与主文件现有 key 重复；确实要改已有文案，请把该 key 放进分片并在交付说明里明确标注「覆盖既有文案」，由主助手人工确认后处理。
