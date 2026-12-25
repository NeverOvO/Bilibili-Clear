interface Verification {
  type?: unknown
  desc?: unknown
}

export interface CommentData {
  mid?: unknown
  member?: { mid?: unknown; official_verify?: Verification }
}

export const normalizeUid = (value: unknown) => {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? String(value) : ''
  }
  if (typeof value !== 'string') {
    return ''
  }
  const uid = value.trim()
  return /^[1-9][0-9]*$/.test(uid) ? uid : ''
}

export const verificationInfo = (data?: Verification) => {
  const type = data?.type
  const description = typeof data?.desc === 'string' ? data.desc.trim() : ''
  if (type === 0 || type === '0') {
    return { label: '个人认证', description }
  }
  if (type === 1 || type === '1') {
    return { label: '机构认证', description }
  }
  return undefined
}
