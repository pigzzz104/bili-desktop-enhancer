export function buildMainUpdaterPatchScript(mode = 'no_check') {
  return `(function __bdeApplyMainUpdaterPolicy__(nextMode) {
  try {
    const valid = ['no_check', 'check_only', 'download_no_install', 'default'];
    const policy = valid.includes(nextMode) ? nextMode : 'no_check';
    globalThis.__BDE_UPDATE_MODE__ = policy;

    const req =
      (typeof require === 'function' && require) ||
      (process.mainModule && process.mainModule.require && process.mainModule.require.bind(process.mainModule)) ||
      null;

    if (!req) return { ok: false, reason: 'no_require', mode: policy };

    const hooked = [];
    let electron = null;
    try { electron = req('electron'); } catch {}

    const updaters = [];
    if (electron && electron.autoUpdater) {
      updaters.push({ name: 'electron.autoUpdater', inst: electron.autoUpdater });
    }
    try {
      const eu = req('electron-updater');
      if (eu && eu.autoUpdater) updaters.push({ name: 'electron-updater', inst: eu.autoUpdater });
    } catch {}
    if (req.cache) {
      for (const [k, mod] of Object.entries(req.cache)) {
        if (!mod || !mod.exports) continue;
        if (/electron-updater|auto-updater/i.test(k) && mod.exports.autoUpdater) {
          if (!updaters.some((u) => u.inst === mod.exports.autoUpdater)) {
            updaters.push({ name: 'cache:updater', inst: mod.exports.autoUpdater });
          }
        }
      }
    }

    for (const { name, inst } of updaters) {
      if (!inst || typeof inst !== 'object') continue;
      if (!inst.__bdeOrig) {
        inst.__bdeOrig = {
          checkForUpdates: typeof inst.checkForUpdates === 'function' ? inst.checkForUpdates.bind(inst) : null,
          checkForUpdatesAndNotify: typeof inst.checkForUpdatesAndNotify === 'function' ? inst.checkForUpdatesAndNotify.bind(inst) : null,
          downloadUpdate: typeof inst.downloadUpdate === 'function' ? inst.downloadUpdate.bind(inst) : null,
          quitAndInstall: typeof inst.quitAndInstall === 'function' ? inst.quitAndInstall.bind(inst) : null,
          autoDownload: 'autoDownload' in inst ? inst.autoDownload : undefined,
          autoInstallOnAppQuit: 'autoInstallOnAppQuit' in inst ? inst.autoInstallOnAppQuit : undefined,
        };

        if (inst.__bdeOrig.checkForUpdates) {
          inst.checkForUpdates = function (...args) {
            if (globalThis.__BDE_UPDATE_MODE__ === 'no_check') {
              return Promise.resolve(null);
            }
            return inst.__bdeOrig.checkForUpdates(...args);
          };
        }
        if (inst.__bdeOrig.checkForUpdatesAndNotify) {
          inst.checkForUpdatesAndNotify = function (...args) {
            if (globalThis.__BDE_UPDATE_MODE__ === 'no_check') {
              return Promise.resolve(null);
            }
            return inst.__bdeOrig.checkForUpdatesAndNotify(...args);
          };
        }
        if (inst.__bdeOrig.downloadUpdate) {
          inst.downloadUpdate = function (...args) {
            const m = globalThis.__BDE_UPDATE_MODE__;
            if (m === 'no_check' || m === 'check_only') {
              return Promise.resolve([]);
            }
            return inst.__bdeOrig.downloadUpdate(...args);
          };
        }
        if (inst.__bdeOrig.quitAndInstall) {
          inst.quitAndInstall = function (...args) {
            const m = globalThis.__BDE_UPDATE_MODE__;
            if (m === 'no_check' || m === 'check_only' || m === 'download_no_install') {
              return undefined;
            }
            return inst.__bdeOrig.quitAndInstall(...args);
          };
        }
      }

      if ('autoDownload' in inst) {
        if (policy === 'no_check' || policy === 'check_only') inst.autoDownload = false;
        else if (policy === 'download_no_install') inst.autoDownload = true;
        else if (inst.__bdeOrig.autoDownload !== undefined) inst.autoDownload = inst.__bdeOrig.autoDownload;
      }
      if ('autoInstallOnAppQuit' in inst) {
        if (policy === 'no_check' || policy === 'check_only' || policy === 'download_no_install') {
          inst.autoInstallOnAppQuit = false;
        } else if (inst.__bdeOrig.autoInstallOnAppQuit !== undefined) {
          inst.autoInstallOnAppQuit = inst.__bdeOrig.autoInstallOnAppQuit;
        }
      }
      hooked.push(name);
    }

    if (electron && electron.session && electron.session.defaultSession && !globalThis.__BDE_WEBREQ_HOOKED__) {
      globalThis.__BDE_WEBREQ_HOOKED__ = true;
      const filter = {
        urls: [
          '*://api.bilibili.com/x/elec-frontend/update/*',
          '*://app.bilibili.com/x/v2/version*',
          '*://*.hdslb.com/*bilibili*latest*.yml*',
          '*://*.hdslb.com/*bilibili*update*',
          '*://*.hdslb.com/*electron*patch*',
        ],
      };
      electron.session.defaultSession.webRequest.onBeforeRequest(filter, (details, callback) => {
        const m = globalThis.__BDE_UPDATE_MODE__ || 'default';
        const url = String(details.url || '').toLowerCase();
        if (m === 'default') return callback({ cancel: false });
        if (m === 'no_check') return callback({ cancel: true });
        if (m === 'check_only') {
          const isPayload = /\\.(dmg|zip|exe|msi|nupkg|blockmap|asar|patch|7z|tar\\.gz)(\\?|$)/i.test(url) || /download|patch/i.test(url);
          return callback({ cancel: isPayload });
        }
        return callback({ cancel: false });
      });
      hooked.push('session.webRequest');
    }

    return { ok: true, mode: policy, hooked };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
})(${JSON.stringify(mode)});`;
}

