(function initIcons() {
  const BDE = window.__BDE__;
  if (!BDE) return;

  function svg(paths, size = 16) {
    return `<svg viewBox="0 0 20 20" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  }

  BDE.icons = {
    sliders: (s = 16) =>
      svg('<line x1="3" y1="6" x2="17" y2="6"/><circle cx="7" cy="6" r="2" fill="currentColor" stroke="none"/><line x1="3" y1="14" x2="17" y2="14"/><circle cx="13" cy="14" r="2" fill="currentColor" stroke="none"/>', s),
    gauge: (s = 16) =>
      svg('<path d="M3.5 14a7.5 7.5 0 1 1 13 0"/><path d="M10 11.5l3.2-3.8"/><circle cx="10" cy="12" r="1.2" fill="currentColor" stroke="none"/>', s),
    fastForward: (s = 14) =>
      svg('<polygon points="3,5 10,10 3,15" fill="currentColor" stroke="none"/><polygon points="10,5 17,10 10,15" fill="currentColor" stroke="none"/>', s),
    filter: (s = 16) =>
      svg('<path d="M3 4.5h14l-5.2 6.2v4.3l-3.6-1.8v-2.5L3 4.5z"/>', s),
    layout: (s = 16) =>
      svg('<rect x="3" y="3.5" width="14" height="13" rx="2"/><line x1="8" y1="3.5" x2="8" y2="16.5"/><line x1="8" y1="10" x2="17" y2="10"/>', s),
    settings: (s = 16) =>
      svg('<circle cx="10" cy="10" r="2.7"/><path d="M10 2.8v1.8M10 15.4v1.8M2.8 10h1.8M15.4 10h1.8M4.9 4.9l1.3 1.3M13.8 13.8l1.3 1.3M15.1 4.9l-1.3 1.3M6.2 13.8l-1.3 1.3"/>', s),
    crosshair: (s = 15) =>
      svg('<circle cx="10" cy="10" r="5.5"/><line x1="10" y1="2" x2="10" y2="5"/><line x1="10" y1="15" x2="10" y2="18"/><line x1="2" y1="10" x2="5" y2="10"/><line x1="15" y1="10" x2="18" y2="10"/>', s),
    close: (s = 15) =>
      svg('<line x1="5" y1="5" x2="15" y2="15"/><line x1="15" y1="5" x2="5" y2="15"/>', s),
    plus: (s = 14) =>
      svg('<line x1="10" y1="4" x2="10" y2="16"/><line x1="4" y1="10" x2="16" y2="10"/>', s),
    trash: (s = 14) =>
      svg('<path d="M4.5 6h11M8 6V4.2h4V6M6 6l.7 10h6.6L14 6"/>', s),
    copy: (s = 15) =>
      svg('<rect x="7" y="7" width="9" height="9" rx="1.6"/><path d="M4.8 13H4a1.5 1.5 0 0 1-1.5-1.5V4A1.5 1.5 0 0 1 4 2.5h7.5A1.5 1.5 0 0 1 13 4v.8"/>', s),
    refresh: (s = 16) =>
      svg('<path d="M15.8 10a5.8 5.8 0 1 1-1.7-4.1"/><polyline points="15.8,3.6 15.8,7.2 12.2,7.2"/>', s),
    arrowRight: (s = 14) =>
      svg('<line x1="4" y1="10" x2="16" y2="10"/><polyline points="11.5,5.5 16,10 11.5,14.5"/>', s),
    spacebar: (s = 15) =>
      svg('<path d="M3 11.5v2a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2"/>', s),
    appWindow: (s = 16) =>
      svg('<rect x="3" y="4" width="14" height="12" rx="2.2"/><line x1="3" y1="8" x2="17" y2="8"/>', s),
    chevronDown: (s = 14) =>
      svg('<polyline points="5.5,7.5 10,12 14.5,7.5"/>', s),
    check: (s = 14) =>
      svg('<polyline points="4.5,10.5 8.2,14 15.5,6.5"/>', s),
  };
})();

