import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

// Self-hosted (OFL) instead of Google Fonts: the panel runs behind an SSH
// tunnel and its CSP allows nothing off-origin. One latin file with the
// weight and width axes (90 KB); Spanish accents are in the latin subset.
const FONT_FILES = {
  "archivo.woff2":
    "@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2",
} as const;

export type PanelFontName = keyof typeof FONT_FILES;

const require = createRequire(import.meta.url);
const cache = new Map<PanelFontName, Buffer>();

export function isPanelFont(name: string): name is PanelFontName {
  return Object.hasOwn(FONT_FILES, name);
}

export function panelFont(name: PanelFontName): Buffer {
  let data = cache.get(name);
  if (data === undefined) {
    data = readFileSync(require.resolve(FONT_FILES[name]));
    cache.set(name, data);
  }
  return data;
}

export const FONT_FACE_CSS = `
@font-face{font-family:'Archivo';src:url(/fonts/archivo.woff2) format('woff2');font-weight:100 900;font-stretch:62% 125%;font-display:swap}
`;
