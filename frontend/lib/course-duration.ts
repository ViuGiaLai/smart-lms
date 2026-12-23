/** Course and lesson durations in the LMS API are seconds. */
export function courseDuration(value?: number | string) {
  if (typeof value === 'string' && value.trim() && !Number.isFinite(Number(value))) return value
  const seconds = Number(value)
  if (!Number.isFinite(seconds) || seconds <= 0) return 'Chưa đặt thời lượng'
  if (seconds < 60) return seconds + ' giây'
  const total = Math.ceil(seconds / 60)
  const hours = Math.floor(total / 60)
  const minutes = total % 60
  return [hours && hours + ' giờ', minutes && minutes + ' phút'].filter(Boolean).join(' ')
}

/** Keep seconds for timed attempts. Study totals display completed minutes. */
export function elapsedTime(seconds: number, exact = true) {
  const value = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  const hours = Math.floor(value / 3600)
  const minutes = Math.floor(value / 60) % 60
  const rest = value % 60
  if (value < 60) return exact ? value+' giây' : value ? 'Dưới 1 phút' : '0 phút'
  return [hours && hours+' giờ', minutes && minutes+' phút', exact && rest && rest+' giây'].filter(Boolean).join(' ')
}
