/**
 * Custom hook IntersectionObserver que observa um elemento DOM e dispara um callback
 * quando o elemento entrar na viewport.
 * Utiliza useEffect para criar e limpar o observer.
 *
 * @param ref - ref do elemento DOM a ser observado
 * @param callback - função a ser chamada quando o elemento entrar na viewport
 * @param options - opções opcionais do IntersectionObserver (root, threshold, rootMargin)
 */
import { useEffect, useRef } from 'react';

export const useIntersectionObserver = (
  ref: React.RefObject<HTMLElement>,
  callback: (isIntersecting: boolean) => void,
  options: IntersectionObserverInit = {
    root: null,
    threshold: 0.1,
    rootMargin: '0px',
  }
) => {
  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          callback(entry.isIntersecting);
        });
      },
      options
    );

    observer.observe(element);

    return () => {
      observer.unobserve(element);
    };
  }, [ref, callback, options]);
};