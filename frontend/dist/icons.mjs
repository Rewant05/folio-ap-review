const paths={
 grid:'<rect x="3" y="3" width="7" height="7" rx="1.7"/><rect x="14" y="3" width="7" height="7" rx="1.7"/><rect x="3" y="14" width="7" height="7" rx="1.7"/><rect x="14" y="14" width="7" height="7" rx="1.7"/>',
 clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',layers:'<path d="m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
 book:'<path d="M4 5h6a3 3 0 0 1 3 3v12a4 4 0 0 0-4-3H4zM13 8a3 3 0 0 1 3-3h4v12h-4a3 3 0 0 0-3 3"/>',
 file:'<path d="M5 3h9l5 5v13H5zM14 3v6h5M8 13h8M8 16h5"/>',
 upload:'<path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"/>',
 arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>',upRight:'<path d="M6 18 18 6M8 6h10v10"/>',chev:'<path d="m9 5 7 7-7 7"/>',down:'<path d="m6 9 6 6 6-6"/>',
 play:'<path d="m7 4 12 8-12 8z"/>',pulse:'<path d="M2 12h5l3-8 4 16 3-8h5"/>',tick:'<path d="m5 12 4 4L19 6"/>',check:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
 alert:'<path d="m12 3 10 17H2zM12 9v4m0 3v.2"/>',copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',branch:'<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="6" r="2"/><path d="M6 7v10m0-4c7 0 12-1 12-5"/>',
 scan:'<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5m-2-3h20"/>',download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
 x:'<path d="m6 6 12 12M18 6 6 18"/>',database:'<ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5v12c0 4 16 4 16 0v-12M4 12c0 4 16 4 16 0"/>',
 lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',back:'<path d="M20 12H4m6 6-6-6 6-6"/>',
 search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',menu:'<path d="M3 6h18M3 12h18M3 18h18"/>',
 box:'<path d="m3 7 9-4 9 4v10l-9 4-9-4zM3 7l9 5 9-5M12 12v9"/>',link:'<path d="m9 15 6-6m-2-2 2-2a4 4 0 0 1 6 6l-2 2M11 17l-2 2a4 4 0 0 1-6-6l2-2"/>',
 table:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 10v10"/>',shield:'<path d="m12 3 8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6zM8 12l3 3 5-6"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v5m10-5v5M3 11h18"/>',folder:'<path d="M3 6h7l2 3h9v11H3z"/>'
};export const ic=(key,size=18)=>'<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+(paths[key]||paths.file)+'</svg>';
