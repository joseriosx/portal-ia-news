---
status: completed
agent: frontend
priority: critical
---

# Frontend Critical Compile Fixes

## Priority 1 — feed/page.tsx operator precedence (linhas 41, 57, 84)
- **Problem:** `??` has lower precedence than `<`, causing `(res.dados ?? []).length < res.paginacao?.total_itens ?? 0` to evaluate as `boolean ?? 0`, always returning boolean instead of properly handling null/undefined.
- **Fix:** Added parentheses: `(res.paginacao?.total_itens ?? 0)` around the right side of each comparison.
- **Lines fixed:** 41, 57, 84 in `app/feed/page.tsx`

## Priority 2 — noticia/[id]/page.tsx null guards
- **Problem:** TS not inferring `noticia` as non-null after early returns of loading/erro states, causing ~20 "possibly null" errors.
- **Fix:** Added `if (!noticia) return null;` after error checks and before main render return (line 66).
- **File:** `app/noticia/[id]/page.tsx`

## Priority 3 — FeedCardProps export (linha 11)
- **Problem:** `import type { FeedCardProps } from '@/components/FeedCard'` failing because interface wasn't exported.
- **Fix:** Changed `interface FeedCardProps` to `export interface FeedCardProps` in `components/FeedCard.tsx`.

## Priority 3 — FeedCard.tsx passThrough prop (linha 17)
- **Problem:** `<Link passThrough>` — `passThrough` is not a valid Next.js Link prop.
- **Fix:** Removed `passThrough` from `<Link>`.

## Already Correct (no changes needed)
- `app/page.tsx` — operator precedence was already correct; `FeedCardProps` import now works thanks to the export fix.

## Files Modified
1. `app/feed/page.tsx` — 3 operator precedence fixes
2. `app/noticia/[id]/page.tsx` — null guard addition
3. `components/FeedCard.tsx` — export interface + remove passThrough prop

**Status:** Ready for `next build` and QA validation.