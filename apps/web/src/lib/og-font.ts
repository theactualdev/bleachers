const CSS_URL = 'https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700';

async function load(): Promise<ArrayBuffer | null> {
  try {
    // Asked without `text=` subsetting on purpose, so no team names or scores go to Google.
    const css = await (await fetch(CSS_URL, { cache: 'force-cache' })).text();
    const url = css.match(/src: url\((.+?)\) format\('(?:opentype|truetype)'\)/)?.[1];
    if (!url) return null;
    const res = await fetch(url, { cache: 'force-cache' });
    return res.ok ? await res.arrayBuffer() : null;
  } catch {
    return null;
  }
}

let font: Promise<ArrayBuffer | null> | undefined;

/**
 * Barlow Condensed Bold, the app's display face, for drawing link-preview images. The app gets it
 * from next/font as WOFF2, which the image renderer can't read, so this fetches the TTF once per
 * server. Null if Google Fonts can't be reached: the image then falls back to the renderer's own
 * font, and a later call tries again.
 */
export function displayFont(): Promise<ArrayBuffer | null> {
  font ??= load().then((data) => {
    if (!data) font = undefined;
    return data;
  });
  return font;
}
