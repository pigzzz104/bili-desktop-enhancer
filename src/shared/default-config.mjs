export const DEFAULT_CONFIG = {
  version: 3,
  ui: {
    dockSettingsEntry: true,
    dockSidebarEntry: false,
    dockPlayerEntry: true,
    showFloatingFab: false,
    hotkey: 'Meta+Shift+B',
    activeTab: 'speed',
  },
  speed: {
    enabled: true,
    currentRate: 1.0,
    homePreviewRate: 1.0,
    rememberRate: true,
    minRate: 1.0,
    maxRate: 16.0,
    step: 0.1,
    preservesPitch: true,
    presets: [1, 1.25, 1.5, 2, 2.5, 3, 4, 6, 8, 12, 16],
    enableStepHotkeys: true,
    stepAmount: 0.25,
    arrowRight: {
      enabled: true,
      rate: 3.0,
      holdDelayMs: 250,
    },
    spaceHold: {
      enabled: true,
      rate: 4.0,
      holdDelayMs: 280,
    },
    showHud: true,
  },
  homeFilter: {
    enabled: true,
    autoFillSlots: true,
    removeAds: true,
    removeLive: false,
    removeBangumi: false,
    removeGame: true,
    removeBanner: false,
    removeVertical: false,
    removeChargingOnly: false,
    minDurationSec: 0,
    maxDurationSec: 0,
    minViews: 0,
    blockedKeywords: [],
    blockedAuthors: [],
    showFilterBadge: true,
  },
  elements: {
    enabled: true,
    presets: {
      sidebar_featured: false,
      sidebar_dynamic: false,
      sidebar_game: true,
      sidebar_upload: false,
      sidebar_msg_dot: false,
      fixed_bilipet: true,
      fixed_service: true,
      fixed_buttons_all: false,
      home_ad_cards: true,
      player_danmaku_bar: false,
      player_endpage: false,
      player_header: false,
      player_toolbar: false,
      player_vip_badge: true,
      player_comments: false,
      player_recommend: false,
    },
    customHide: [],
    builtInWidgets: {
      playerSpeedPill: true,
      playerCopyBvid: true,
      homeQuickRefresh: false,
    },
    customAdd: [],
    customCss: '',
  },
  updater: {
    mode: 'no_check',
  },
};

export function deepMerge(base, override) {
  if (!override || typeof override !== 'object') return structuredClone(base);
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const [k, v] of Object.entries(override)) {
    if (
      v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      base &&
      typeof base[k] === 'object' &&
      !Array.isArray(base[k])
    ) {
      out[k] = deepMerge(base[k], v);
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

