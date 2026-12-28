// Limits of a devlog note on vishota.com. The site is the source of truth (GET /api/devlog/limits prints
// the same numbers from its shared/limits); these values are the fallback when the site is unreachable.
// Keep them in step with the site when the owner changes the limits.

export interface Limits {
  /** version: optional, characters */
  version_max: number
  /** text: hard limit, characters (counted as characters, not bytes) */
  body_max: number
  /** text: the style norm — longer is allowed, but the note should be shorter */
  body_soft_max: number
  /** live notes per project per UTC calendar day for this tool; a retracted note frees its slot */
  per_day: number
}

export const DEFAULT_LIMITS: Limits = { version_max: 30, body_max: 1000, body_soft_max: 500, per_day: 3 }
