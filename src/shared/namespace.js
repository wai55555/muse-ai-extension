// Bootstraps the global `Muse` namespace shared by every extension context.

(function bootstrapMuseNamespace(globalScope) {
  'use strict';
  const existing = globalScope.Muse;
  if (existing && existing.__bootstrap) return;
  const Muse = existing || {};
  Object.defineProperty(Muse, '__bootstrap', { value: true, enumerable: false });
  globalScope.Muse = Muse;
})(typeof globalThis !== 'undefined' ? globalThis : this);
