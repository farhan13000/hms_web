import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import { resetAuthStore } from './auth';
import { restoreApi } from './api-mock';
import i18n from '@/i18n';

// findBy* / waitFor wait up to 3 s (default 1 s): with all test files running in parallel, a busy machine can
// take longer than 1 s to render a page whose data comes from the mocked API.
configure({ asyncUtilTimeout: 3000 });

// jsdom lacks a few browser APIs that Radix UI and the sidebar use.
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
Element.prototype.scrollIntoView ??= () => {};

beforeEach(async () => {
  localStorage.clear();
  resetAuthStore();
  await i18n.changeLanguage('en');
});

afterEach(() => {
  cleanup();
  restoreApi();
});
