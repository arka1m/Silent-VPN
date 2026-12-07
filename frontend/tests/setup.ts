import '@testing-library/jest-dom/vitest';

// Stub window.scrollTo for jsdom route transitions
Object.defineProperty(window, 'scrollTo', {
  value: () => {},
  writable: true,
});
