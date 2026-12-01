import { cityNames, regionCodes, regionNameOverrides, provinceNames } from './locationData.js'
import type { Locale } from './settings.js'

export { regionCodes } from './locationData.js'

export const provinces = Object.entries(provinceNames).map(([code, name]) => ({
  code,
  name,
  cities: Object.entries(cityNames)
    .filter(([city]) => city.startsWith(code.slice(0, 2)))
    .map(([code, name]) => ({ code, name })),
}))

export type UserLocation = {
  region: string
  province?: string
  city?: string
}

const regions = new Set(regionCodes)
const regionNames = {
  'zh-CN': new Intl.DisplayNames(['zh-CN'], { type: 'region' }),
  'zh-TW': new Intl.DisplayNames(['zh-Hant'], { type: 'region' }),
  'ja-JP': new Intl.DisplayNames(['ja'], { type: 'region' }),
  'en-US': new Intl.DisplayNames(['en-US'], { type: 'region' }),
} satisfies Record<Locale, Intl.DisplayNames>

/** 港澳台的写法只有简中和英文需要修正，其余语言交给 Intl 的本地化名称 */
const overrideOf = (locale: Locale): Record<string, string> =>
  locale === 'zh-CN' || locale === 'en-US' ? regionNameOverrides[locale] : {}

export const getRegionName = (code: string, locale: Locale): string =>
  regions.has(code)
    ? (overrideOf(locale)[code] ?? regionNames[locale].of(code) ?? code)
    : ''

export const normalizeLocation = (value: unknown): UserLocation | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }
  const location = value as Record<string, unknown>
  const { region, province, city } = location
  if (typeof region !== 'string' || !regions.has(region)) {
    return null
  }
  if (region !== 'CN') {
    return { region }
  }
  if (province === undefined) {
    return city === undefined ? { region } : null
  }
  const selectedProvince = provinces.find((item) => item.code === province)
  if (!selectedProvince) {
    return null
  }
  if (city === undefined) {
    return { region, province: selectedProvince.code }
  }
  const selectedCity = selectedProvince.cities.find((item) => item.code === city)
  return selectedCity ? { region, province: selectedProvince.code, city: selectedCity.code } : null
}

/**
 * 把用户选择的位置转成给模型看的简短描述（如「中国 / 广东 / 深圳」）。
 * 只在用户显式开启位置上传时使用。
 */
export const describeLocation = (
  location: UserLocation,
  locale: Locale
): string => {
  if (location.region === 'CN' && locale === 'zh-CN') {
    const province = provinces.find((item) => item.code === location.province)
    const city = province?.cities.find((item) => item.code === location.city)
    return ['中国', province?.name, city?.name].filter(Boolean).join(' / ')
  }
  const region = getRegionName(location.region, locale) || location.region
  if (location.region !== 'CN') {
    return region
  }
  const province = provinces.find((item) => item.code === location.province)
  const city = province?.cities.find((item) => item.code === location.city)
  return [region, province?.name, city?.name].filter(Boolean).join(' / ')
}
