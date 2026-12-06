/**
 * Bespoke thin-stroke geometric SVG icon library (1.65px uniform stroke, zero emojis).
 */
export const ICONS = {
  play: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><polygon points="6.5,4.2 16,10 6.5,15.8" fill="currentColor" fill-opacity="0.22"/></svg>`,
  pause: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><line x1="7" y1="4.5" x2="7" y2="15.5"/><line x1="13" y1="4.5" x2="13" y2="15.5"/></svg>`,
  reset: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M4.2 10a5.8 5.8 0 1 0 1.7-4.1L4.2 7.6"/><polyline points="4.2 3.8 4.2 7.6 8 7.6"/></svg>`,

  // Maneuver regimes
  autoCycle: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15.8 7.2A6.2 6.2 0 0 0 5.4 5.6"/><polyline points="16.2 3.8 16 7.3 12.5 7.1"/><path d="M4.2 12.8a6.2 6.2 0 0 0 10.4 1.6"/><polyline points="3.8 16.2 4 12.7 7.5 12.9"/></svg>`,
  weaving: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round"><path d="M3 13.5c2.2-7 4.8-7 7 0s4.8 7 7 0"/></svg>`,
  islandSkirt: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 13.5L10 6.8l3.5 6.7H6.5z" fill="currentColor" fill-opacity="0.16"/><path d="M3 15.8c4-1.2 10-1.2 14 0"/><path d="M4.2 8.2a6.8 6.8 0 0 1 11.6 0" stroke-dasharray="2.2 2.2"/></svg>`,
  burstTurn: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15.5V9.5a4.2 4.2 0 0 1 8.4 0v1.2"/><polyline points="10.2 8.6 12.4 11 14.8 8.6"/><path d="M15.5 4.2l-1.5 2.4h2.6l-1.4 2.4"/></svg>`,

  // Challenges
  commDenial: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 7.8a8 8 0 0 1 11 0"/><path d="M7.2 10.7a4.2 4.2 0 0 1 5.6 0"/><circle cx="10" cy="14.2" r="1.2" fill="currentColor"/><line x1="3.5" y1="3.5" x2="16.5" y2="16.5"/></svg>`,
  topoSwitch: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="4.5" cy="5.5" r="1.8"/><circle cx="15.5" cy="5.5" r="1.8"/><circle cx="10" cy="15" r="1.8"/><line x1="6.3" y1="5.5" x2="13.7" y2="5.5" stroke-dasharray="2 2"/><line x1="5.4" y1="7.1" x2="9.1" y2="13.4"/><line x1="14.6" y1="7.1" x2="10.9" y2="13.4"/></svg>`,
  impulseNoise: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><polyline points="2.5 11.5 5.8 11.5 7.4 4.2 9.6 15.8 11.5 8.5 13.3 12.8 14.8 11.5 17.5 11.5"/></svg>`,

  // Camera presets
  camOverview: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="6.8"/><ellipse cx="10" cy="10" rx="3.1" ry="6.8"/><line x1="3.4" y1="10" x2="16.6" y2="10"/></svg>`,
  camChase: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="5.5"/><circle cx="10" cy="10" r="1.6" fill="currentColor"/><line x1="10" y1="2.2" x2="10" y2="5"/><line x1="10" y1="15" x2="10" y2="17.8"/><line x1="2.2" y1="10" x2="5" y2="10"/><line x1="15" y1="10" x2="17.8" y2="10"/></svg>`,
  camAerial: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="5.2" cy="5.2" r="2.2"/><circle cx="14.8" cy="5.2" r="2.2"/><circle cx="5.2" cy="14.8" r="2.2"/><circle cx="14.8" cy="14.8" r="2.2"/><line x1="6.8" y1="6.8" x2="13.2" y2="13.2"/><line x1="13.2" y1="6.8" x2="6.8" y2="13.2"/></svg>`,
  camChannel: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 13.2c2.5-1.5 5-1.5 7.5 0s5 1.5 7.5 0"/><path d="M3.2 16.2c2.3-1.2 4.5-1.2 6.8 0s4.5 1.2 6.8 0"/><path d="M6.2 10.6L10 4.5l3.8 6.1"/></svg>`,

  // Layers
  layerLinks: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="4.8" cy="10" r="2"/><circle cx="15.2" cy="5.5" r="2"/><circle cx="15.2" cy="14.5" r="2"/><line x1="6.7" y1="9.2" x2="13.3" y2="6.3"/><line x1="6.7" y1="10.8" x2="13.3" y2="13.7"/></svg>`,
  layerGhost: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4.2 14.5L10 4.5l5.8 10H4.2z" stroke-dasharray="2.4 2"/><circle cx="10" cy="11.2" r="1.4" fill="currentColor"/></svg>`,
  layerEllipse: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><ellipse cx="10" cy="10" rx="7" ry="4.4" transform="rotate(-20 10 10)"/><circle cx="10" cy="10" r="1.5" fill="currentColor"/></svg>`,

  // Utility
  exportCsv: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3.5v8.8"/><polyline points="6.6 9.2 10 12.6 13.4 9.2"/><path d="M4 14.2v1.6a1.2 1.2 0 0 0 1.2 1.2h9.6a1.2 1.2 0 0 0 1.2-1.2v-1.6"/></svg>`,
  expand: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><polyline points="12.5 3.5 16.5 3.5 16.5 7.5"/><line x1="11.5" y1="8.5" x2="16.5" y2="3.5"/><polyline points="7.5 16.5 3.5 16.5 3.5 12.5"/><line x1="8.5" y1="11.5" x2="3.5" y2="16.5"/></svg>`,
  downloadImg: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3.5" width="14" height="13" rx="2"/><circle cx="7.5" cy="8" r="1.2" fill="currentColor"/><path d="M4.2 14.5l3.6-3.8 2.6 2.6 2.2-2.2 3.2 3.4"/></svg>`,
  panelToggle: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><rect x="2.8" y="3.5" width="14.4" height="13" rx="2"/><line x1="12.2" y1="3.5" x2="12.2" y2="16.5"/></svg>`,
  fullscreenEnter: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><polyline points="3.5 7.5 3.5 3.5 7.5 3.5"/><polyline points="12.5 3.5 16.5 3.5 16.5 7.5"/><polyline points="16.5 12.5 16.5 16.5 12.5 16.5"/><polyline points="7.5 16.5 3.5 16.5 3.5 12.5"/></svg>`,
  fullscreenExit: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><polyline points="7.5 3.5 7.5 7.5 3.5 7.5"/><polyline points="16.5 7.5 12.5 7.5 12.5 3.5"/><polyline points="12.5 16.5 12.5 12.5 16.5 12.5"/><polyline points="3.5 12.5 7.5 12.5 7.5 16.5"/></svg>`,
  powerExit: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><line x1="10" y1="3.2" x2="10" y2="9.6"/><path d="M6.1 5.7a6.2 6.2 0 1 0 7.8 0"/></svg>`,
  closeX: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><line x1="5" y1="5" x2="15" y2="15"/><line x1="15" y1="5" x2="5" y2="15"/></svg>`,
  chevronDown: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><polyline points="5.5 7.8 10 12.3 14.5 7.8"/></svg>`,
};
