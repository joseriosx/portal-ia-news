/**
 * IntersectionObserver.tsx — Portal de Notícias IA
 * Hook personalizado para Infinite Scroll usando IntersectionObserver.
 * Observa o último elemento da lista e dispara loadMore quando entra na viewport.
 */

import { useEffect, useRef, useState } from 'react'

type UseInfiniteScrollOptions = {
  threshold?: number
  rootMargin?: string
  onLoadMore: () => Promise<void> | void
  hasMore: boolean
  isLoading: boolean
}

export function useInfiniteScroll({
  threshold = 0.1,
  rootMargin = '0px 0px 100px 0px',
  onLoadMore,
  hasMore,
  isLoading,
}: UseInfiniteScrollOptions) {
  const observerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!observerRef.current) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasMore && !isLoading) {
          onLoadMore()
        }
      },
      {
        threshold,
        rootMargin,
      }
    )

    const element = observerRef.current
    observer.observe(element)

    return () => {
      observer.unobserve(element)
    }
  }, [hasMore, isLoading, threshold, rootMargin, onLoadMore])

  return observerRef
}

export default useInfiniteScroll