// SVG icon paths and element builder.
export const paths = {
  book: "M4 4h6a3 3 0 0 1 3 3v14a4 4 0 0 0-4-2H4z M20 4h-4a3 3 0 0 0-3 3v14a4 4 0 0 1 4-2h3z",
  home: "M3 10 12 3l9 7v11h-6v-7H9v7H3z",
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  clock: "M12 8v5l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0",
  cards: "M7 3h14v15H7z M3 7v14h14",
  quiz: "M8 3h12v18H4V3h4 M8 3V1h8v4H8z M8 10h8 M8 15h5",
  chart: "M4 3v17h17 M8 15v-4 M13 15V7 M18 15V4",
  plug: "M8 3v5 M16 3v5 M6 8h12v3a6 6 0 0 1-12 0z M12 17v5",
  settings:
    "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M9 2h6l1 4 4 1 2 5-3 3v4l-5 3-3-3H7l-5-5 3-3V7z",
  plus: "M12 5v14 M5 12h14",
  close: "M6 6l12 12 M18 6 6 18",
  arrow: "M5 12h14 M14 6l6 6-6 6",
  chevron: "M9 5l7 7-7 7",
  file: "M5 2h9l5 5v15H5z M14 2v6h5 M8 12h8 M8 16h6",
  upload: "M12 16V3 M7 8l5-5 5 5 M4 16v5h16v-5",
  spark: "M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z",
  map: "M12 3v7 M5 14v6 M19 14v6 M12 10H5v4 M12 10h7v4 M9 2h6v4H9z M2 19h6v4H2z M16 19h6v4h-6z",
  table: "M3 3h18v18H3z M3 9h18 M9 3v18 M3 15h18",
  note: "M5 3h14v14l-5 5H5z M14 22v-5h5 M8 8h8 M8 12h6",
  trash: "M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7",
  edit: "M4 17 17 4l3 3L7 20l-4 1z M14 7l3 3",
  download: "M12 3v13 M7 11l5 5 5-5 M4 17v4h16v-4",
  check: "M4 12l5 5L20 6",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 1v3 M12 20v3 M1 12h3 M20 12h3 M4 4l2 2 M18 18l2 2 M4 20l2-2 M18 6l2-2",
  logout: "M9 3H3v18h6 M10 12h12 M17 7l5 5-5 5",
  search: "M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14 M15 15l6 6",
  copy: "M8 8h13v13H8z M16 8V3H3v13h5",
  slides: "M3 4h18v13H3z M12 17v5 M7 22h10 M7 8h10 M7 12h6",
  more: "M12 5.5h.01 M12 12h.01 M12 18.5h.01",
  panelLeft: "M4 4h16v16H4z M9.5 4v16",
  panelRight: "M4 4h16v16H4z M14.5 4v16",
  audio: "M4 10v4 M8 7v10 M12 4v16 M16 8v8 M20 10.5v3",
  play: "M8 5.5v13l10.5-6.5z",
  pause: "M8 5h3v14H8z M14 5h3v14h-3z",
  send: "M12 19V5 M6 11l6-6 6 6",
  sliders: "M4 7h9 M17 7h3 M15 5v4 M4 17h3 M11 17h9 M9 15v4",
  list: "M9 6h11 M9 12h11 M9 18h11 M4.5 6h.01 M4.5 12h.01 M4.5 18h.01",
  smile:
    "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M8 14a5 5 0 0 0 8 0 M9 9h.01 M15 9h.01",
  pin: "M9 3h6l-1 6 4 4H6l4-4z M12 13v8",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7 M20 4v7h-7",
  bolt: "M13 2 4 14h7l-1 8 9-12h-7z",
  wand: "M4 20 15 9 M14 4v3 M18 6l-2 2 M20 10h-3 M11 6H8 M15 9l-1-1",
  users:
    "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M2 21v-1a6 6 0 0 1 12 0v1 M16 3.5a4 4 0 0 1 0 7 M22 21v-1a6 6 0 0 0-4-5.6",
  share:
    "M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6 M6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6 M18 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6 M8.6 13.5l6.8 4 M15.4 6.5l-6.8 4",
  heart:
    "M12 20s-8-5-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15 12 20 12 20z",
  globe:
    "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M2 12h20 M12 2a15 15 0 0 1 0 20 M12 2a15 15 0 0 0 0 20",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6",
  graph:
    "M6 8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5 M18.5 10a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5 M11 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5 M8.4 6.4l7.6.8 M7 8.3l3 7.9 M17.2 9.7l-4.8 6.9",
  minus: "M5 12h14",
  fit: "M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5",
  thumbUp:
    "M7 11v9H4v-9z M7 11l4-7a2 2 0 0 1 2 2v4h5a2 2 0 0 1 2 2.3l-1 6A2 2 0 0 1 17 20H7",
  thumbDown:
    "M7 13V4H4v9z M7 13l4 7a2 2 0 0 0 2-2v-4h5a2 2 0 0 0 2-2.3l-1-6A2 2 0 0 0 17 4H7",
  folder:
    "M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z",
  tag: "M3 4h8l10 10-7 7L4 11z M7.5 8h.01",
  shuffle: "M16 3h5v5 M4 20 21 3 M21 16v5h-5 M15 15l6 6 M4 4l5 5",
  flag: "M5 21V4 M5 4h13l-2.5 4.5L18 13H5",
  help: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M9.6 9.2a2.5 2.5 0 1 1 3.6 2.2c-.8.5-1.2 1-1.2 1.9 M12 17h.01",
  gear: "M9 2h6l.5 3 1.5.9 2.5-.8 3 5.2-1.9 1.7v1.8l1.9 1.7-3 5.2-2.5-.8-1.5.9L15 23H9l-.5-2.7-1.5-.9-2.5.8-3-5.2 1.9-1.7v-1.8L1.5 10.3l3-5.2 2.5.8 1.5-.9z M12 9a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7",
  keyboard: "M3 6h18v12H3z M7 10h.01 M11 10h.01 M15 10h.01 M8 14h8",
};
export function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(svg.namespaceURI, "path");
  p.setAttribute("d", paths[name] || paths.book);
  svg.append(p);
  return svg;
}
