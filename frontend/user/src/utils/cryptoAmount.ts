/**
 * 链上支付金额的精确展示工具。
 *
 * 背景：加密货币支付普遍要求到账金额与订单金额**精确相等**（BEpusdt classic 模式即如此）。
 * 若用户或钱包用浮点数换算 USDT 数量（例如 0.07 * 1e18），会得到 70000000000000008 而不是
 * 70000000000000000，差几个最小单位就会导致订单不匹配、迟迟不发货。
 *
 * 这里提供以「最小单位整数」表示的精确值，全部用字符串 + 整数运算，避免 JS 浮点误差。
 */

/** 常见稳定币的小数位数（最小单位精度）。 */
export const CRYPTO_DECIMALS: Record<string, number> = {
  usdt: 6,
  usdc: 6,
  busd: 6,
  dai: 18,
  bnb: 18,
  eth: 18,
  btc: 8,
  trx: 6,
  ton: 9,
}

/**
 * 链上最小单位名称。
 *
 * 注意 BEP20 与 TRC20 的 USDT 精度不同（BEP20 为 18，TRC20 为 6），
 * 因此精度必须由后端下发，不能只靠币种名猜测。
 */
export const CRYPTO_UNIT_LABELS: Record<string, string> = {
  tron: 'sun',
  trc20: 'sun',
  trx: 'sun',
  solana: 'lamport',
  sol: 'lamport',
  aptos: 'octas',
  apt: 'octas',
}

/** 从链/币种标识里猜出最小单位名称。 */
export function guessCryptoUnitLabel(chain: string): string {
  const normalized = String(chain || '').trim().toLowerCase()
  for (const [key, label] of Object.entries(CRYPTO_UNIT_LABELS)) {
    if (normalized.includes(key)) return label
  }
  return 'wei'
}

/**
 * 从链/币种标识里猜出小数位数。
 *
 * 仅在后端没有下发 chain_decimals 时作为兜底；已知错误时返回 0（不展示精确值）。
 * 注意 USDT 在 BSC 上是 18 位、在 Tron 上是 6 位，所以只有当标识里明确指向 Tron 时才返回 6。
 */
export function guessCryptoDecimals(tokenId: string, chain: string): number {
  const raw = `${tokenId || ''} ${chain || ''}`.toLowerCase()
  if (!raw) return 0
  if (raw.includes('tron') || raw.includes('trc20') || raw.includes('trx')) return 6
  if (raw.includes('bsc') || raw.includes('bep20') || raw.includes('bsc-')) return 18
  if (raw.includes('eth') || raw.includes('erc20')) return 18
  if (raw.includes('ton')) return 9
  if (raw.includes('solana') || raw.includes('sol')) return 9
  if (raw.includes('aptos') || raw.includes('apt')) return 8
  return 0
}

export interface ExactAmount {
  /** 最小单位整数，例如 '70000000000000000'。 */
  baseUnits: string
  /** 人类可读的小数形式，例如 '0.07'。 */
  decimal: string
  /** 币种最小单位名称，例如 'wei' / 'sun'。 */
  unitLabel: string
  /** 精度小数位数。 */
  decimals: number
}

/**
 * 把十进制字符串金额转换成最小单位整数字符串。
 *
 * 全程使用字符串与整数运算，不经过 IEEE754 浮点，因此 0.07 会稳定得到 '70000000'（6 位精度），
 * 而不是 0.07 * 1e6 = 70000000.00000001。
 */
export function toBaseUnits(amount: string, decimals: number): string | null {
  const raw = String(amount ?? '').trim()
  if (!raw || !/^\d+(\.\d+)?$/.test(raw)) return null
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 30) return null

  const [intPartRaw = '0', fracPartRaw = ''] = raw.split('.')
  const intPart = intPartRaw.replace(/^0+(?=\d)/, '')
  // 多余的小数位直接截断（不做四舍五入），避免展示值与实际应付不一致。
  const fracPart = fracPartRaw.slice(0, decimals).padEnd(decimals, '0')
  const combined = `${intPart}${fracPart}`.replace(/^0+(?=\d)/, '')
  return combined === '' ? '0' : combined
}

/** 把最小单位整数字符串还原成十进制字符串。 */
export function fromBaseUnits(baseUnits: string, decimals: number): string | null {
  const raw = String(baseUnits ?? '').trim()
  if (!/^\d+$/.test(raw)) return null
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 30) return null

  const padded = raw.padStart(decimals + 1, '0')
  const intPart = padded.slice(0, padded.length - decimals) || '0'
  const fracPart = decimals > 0 ? padded.slice(padded.length - decimals) : ''
  const trimmed = fracPart.replace(/0+$/, '')
  return trimmed ? `${intPart}.${trimmed}` : intPart
}

/**
 * 生成链上应付金额的精确展示信息。
 *
 * decimals 优先使用后端下发的 chain_decimals（权威值）；为 0 时才回退到按链/币种推断。
 * amount 形如 '0.07'。
 */
export function buildExactAmount(
  amount: string,
  tokenId: string,
  chain: string,
  serverDecimals?: number,
): ExactAmount | null {
  const decimals =
    typeof serverDecimals === 'number' && serverDecimals > 0
      ? serverDecimals
      : guessCryptoDecimals(tokenId, chain)
  if (!decimals) return null
  const baseUnits = toBaseUnits(amount, decimals)
  if (baseUnits === null) return null
  const decimal = fromBaseUnits(baseUnits, decimals)
  if (decimal === null) return null
  return {
    baseUnits,
    decimal,
    unitLabel: guessCryptoUnitLabel(chain),
    decimals,
  }
}
