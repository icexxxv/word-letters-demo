const shapes = {
  'book-open': '<path d="M12 7v14M3 18V4c3.7-.6 6.7.3 9 3 2.3-2.7 5.3-3.6 9-3v14c-3.7-.6-6.7.3-9 3-2.3-2.7-5.3-3.6-9-3Z"/>',
  library: '<path d="M4 5v14M8 5v14m4-14v14m3-13 4 12m2-11h-4"/>',
  bookmark: '<path d="M6 5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16l-6-4-6 4z"/>',
  chart: '<path d="M4 4v16h16M8 16v-3m4 3V8m4 8v-5m4 5V6"/>',
  settings: '<path d="m9 4 1-2h4l1 2 2 1 2-.2 2 3-1 2v3l1 2-2 3-2-.2-2 1-1 2h-4l-1-2-2-1-2 .2-2-3 1-2v-3l-1-2 2-3 2 .2z"/><circle cx="12" cy="11.8" r="3"/>',
  'chevron-left': '<path d="m15 18-6-6 6-6"/>', 'chevron-right': '<path d="m9 18 6-6-6-6"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  'arrow-left': '<path d="M19 12H5m7 7-7-7 7-7"/>', 'arrow-right': '<path d="M5 12h14m-7-7 7 7-7 7"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  volume: '<path d="m11 5-6 4H3v6h2l6 4zM15 9a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/>',
  star: '<path d="m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>', x: '<path d="m6 6 12 12M18 6 6 18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
  play: '<path d="m8 5 12 7-12 7z"/>', pause: '<path d="M9 5v14m6-14v14"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.8"/><path d="m15 15 5 5"/>', filter: '<path d="M3 5h18l-7 8v5l-4 2v-7z"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
  'circle-help': '<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4m0 3h.01"/>',
  keyboard: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M10 10h.01M14 10h.01M17 10h.01M8 14h8"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/>',
  refresh: '<path d="M20 8a8 8 0 0 0-14-2L3 9m0-5v5h5m-4 7a8 8 0 0 0 14 2l3-3m0 5v-5h-5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4m8-4v4M3 10h18"/>',
  smartphone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M12 18h.01"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  sparkles: '<path d="m10 3 2.1 6.9L19 12l-6.9 2.1L10 21l-2.1-6.9L1 12l6.9-2.1zM19 3v6m-3-3h6m-3 13v4m-2-2h4"/>',
  feather: '<path d="M20 4c-6-3-14 2-14 9v5m14-14c3 6-2 14-9 14H6L3 21M7 17l7-7"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  'cloud': '<path d="M7 18a4 4 0 1 1 .6-7.9 5 5 0 0 1 9.6 1.2A3.5 3.5 0 1 1 17 18z"/>',
  user: '<circle cx="12" cy="8" r="3"/><path d="M5 20v-1a7 7 0 0 1 14 0v1"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>'
};

export function icon(name, size = 20) {
  const body = Object.hasOwn(shapes, name) ? shapes[name] : shapes.info;
  const dimension = Number.isFinite(Number(size)) ? Number(size) : 20;
  return `<svg class="icon" aria-hidden="true" width="${dimension}" height="${dimension}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}
