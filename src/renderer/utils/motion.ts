export const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** For scrollIntoView, which ignores the reduced-motion rule in index.css. */
export const scrollBehavior = (): ScrollBehavior => (prefersReducedMotion() ? 'auto' : 'smooth')
