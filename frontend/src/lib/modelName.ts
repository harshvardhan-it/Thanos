/** Human-readable model names should not advertise the free-tier tag. */

const FREE_SUFFIX =
  /\s*(?:\(\s*(?:free|open)\s*\)|\[\s*(?:free|open)\s*\]|\s+[—–-]\s*(?:free|open)\s*)\s*$/i

export function stripFreeTierLabel(name: string | null | undefined): string {
  if (!name) return ''
  return name.replace(FREE_SUFFIX, '').trim()
}

export function modelDisplayName(
  name: string | null | undefined,
  fallback = 'THANOS',
): string {
  return stripFreeTierLabel(name) || fallback
}