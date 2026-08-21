# Frontend Compile Fixes Summary

## Priority 1 — feed/page.tsx operator precedence (BLOCKER)
**Files:** `app/feed/page.tsx` lines 41, 57, 84

**Problem:** The `??` nullish coalescing operator has lower precedence than `<` comparison. Without parentheses, the expression `(res.dados ?? []).length < res.paginacao?.total_itens ?? 0` was evaluated as `((res.dados ?? []).length < res.paginacao?.total_itens) ?? 0`, which always returns a boolean (0 if false, 1 if true), never allowing `??` to act on `undefined`/`null`.

**Fix:** Added explicit parentheses around the right-hand side to force correct evaluation order:
- Line 41: `(res.dados ?? []).length < (res.paginacao?.total_itens ?? 0)`
- Line 57: `total < (res.paginacao?.total_itens ?? 0)`
- Line 84: `(res.dados ?? []).length < (res.paginacao?.total_itens ?? 0)`

Note: `app/page.tsx` already had the correct form and required no changes.

## Priority 2 — noticia/[id]/page.tsx null guards (BLOCKER)
**File:** `app/noticia/[id]/page.tsx` line 65-66

**Problem:** TypeScript could not infer `noticia` as non-null after the early `return` statements for loading/error states, resulting in ~20 "possibly null" errors when accessing properties like `noticia.titulo_original`, `noticia.resumo_pt`, etc.

**Fix:** Added `if (!noticia) return null;` immediately after the error check block and before the main render return. This allows TypeScript to properly narrow the type from `Noticia | null` to `Noticia` within the render block.

## Priority 3 — FeedCardProps export (BLOCKER)
**File:** `components/FeedCard.tsx` line 9

**Problem:** `app/page.tsx` imports `import type { FeedCardProps } from '@/components/FeedCard'`, but the interface was declared as `interface FeedCardProps` without `export`, causing a compile error.

**Fix:** Changed `interface FeedCardProps` to `export interface FeedCardProps`.

## Priority 3 — FeedCard.tsx passThrough prop (BLOCKER)
**File:** `components/FeedCard.tsx` line 17

**Problem:** `<Link href={`/noticia/${id}`} passThrough>` — `passThrough` is not a valid Next.js `Link` prop, causing a TypeScript/compile error.

**Fix:** Removed `passThrough` from the `<Link>` component: `<Link href={`/noticia/${id}`}>`.

## Files Modified
1. `app/feed/page.tsx` — 3 operator precedence fixes
2. `app/noticia/[id]/page.tsx` — null guard addition
3. `components/FeedCard.tsx` — export interface + remove passThrough prop

## Files Already Correct (no changes needed)
- `app/page.tsx` — operator precedence was already correct; `FeedCardProps` import now works thanks to the export fix in FeedCard.tsx.