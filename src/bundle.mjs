import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CONFIG } from './shared/default-config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const MODULE_ORDER = [
  'inject/core.js',
  'inject/ui/icons.js',
  'inject/modules/updateControl.js',
  'inject/modules/speed.js',
  'inject/modules/homeFilter.js',
  'inject/modules/elementCustom.js',
  'inject/ui/panel.js',
];

export function buildInjectBundle(currentConfig = DEFAULT_CONFIG, hostInfo = null) {
  const parts = MODULE_ORDER.map((rel) => {
    const abs = path.join(__dirname, rel);
    const code = fs.readFileSync(abs, 'utf8');
    return `// === ${rel} ===\n${code}`;
  });

  return `(function __BiliDesktopEnhancerBootstrap__() {
  if (window.__BDE_BOOTSTRAPPED__ && window.__BDE_DOC__ === document) {
    if (typeof window.__BDE_RECEIVE_HOST_CONFIG__ === 'function') {
      window.__BDE_RECEIVE_HOST_CONFIG__(${JSON.stringify(currentConfig)});
    }
    if (typeof window.__BDE_RECEIVE_HOST_INFO__ === 'function' && ${JSON.stringify(hostInfo)}) {
      window.__BDE_RECEIVE_HOST_INFO__(${JSON.stringify(hostInfo)});
    }
    return;
  }
  window.__BDE_BOOTSTRAPPED__ = true;
  window.__BDE_DOC__ = document;
  window.__BDE_DEFAULT_CONFIG__ = ${JSON.stringify(DEFAULT_CONFIG)};
  window.__BDE_INITIAL_CONFIG__ = ${JSON.stringify(currentConfig)};
  window.__BDE_HOST_INFO__ = ${JSON.stringify(hostInfo)};
${parts.join('\n\n')}
})();
`;
}

