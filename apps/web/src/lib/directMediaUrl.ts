export type DirectMediaKind = 'image' | 'video' | 'audio';

export interface ParsedDirectMediaUrl {
  ok: true;
  url: string;
  kind: DirectMediaKind;
  transformed: boolean;
}

export interface InvalidDirectMediaUrl {
  ok: false;
  error: string;
}

const IMAGE_EXT_RE = /\.(jpe?g|png|gif|webp|avif|bmp|svg)(\?|#|$)/i;
const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v)(\?|#|$)/i;
const AUDIO_EXT_RE = /\.(mp3|wav|ogg|m4a|aac|flac|opus)(\?|#|$)/i;

function inferKindFromPath(url: string, fallback: DirectMediaKind): DirectMediaKind {
  if (VIDEO_EXT_RE.test(url)) return 'video';
  if (AUDIO_EXT_RE.test(url)) return 'audio';
  if (IMAGE_EXT_RE.test(url)) return 'image';
  return fallback;
}

export function hasDirectMediaExtension(url: string): boolean {
  return IMAGE_EXT_RE.test(url) || VIDEO_EXT_RE.test(url) || AUDIO_EXT_RE.test(url);
}

/**
 * Validates a user-supplied URL and attempts to normalize common share-page links
 * (Google Drive, Dropbox, Imgur, GIPHY, Pexels) into direct renderable media URLs.
 */
export function parseDirectMediaUrl(
  rawInput: string,
  expectedKind: DirectMediaKind = 'image',
): ParsedDirectMediaUrl | InvalidDirectMediaUrl {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: 'Enter a media URL.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Enter a valid https:// URL.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Only http:// and https:// URLs are supported.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  let directUrl = parsed.toString();
  let transformed = false;

  // Google Images redirect link with ?imgurl=... -> extract actual image URL
  if (host.includes('google.') && parsed.pathname.startsWith('/imgres')) {
    const imgUrl = parsed.searchParams.get('imgurl');
    if (imgUrl) {
      return parseDirectMediaUrl(imgUrl, expectedKind);
    }
  }

  // Google Drive share link: /file/d/<ID>/view or ?id=<ID>
  if (host === 'drive.google.com') {
    const fileMatch = parsed.pathname.match(/\/file\/d\/([^/]+)/);
    const id = fileMatch?.[1] ?? parsed.searchParams.get('id');
    if (id) {
      directUrl =
        expectedKind === 'image'
          ? `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w1920`
          : `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`;
      transformed = true;
    }
  }
  // Dropbox share link: change dl=0 to raw=1
  else if (host === 'dropbox.com') {
    const next = new URL(parsed.toString());
    next.searchParams.delete('dl');
    next.searchParams.set('raw', '1');
    directUrl = next.toString();
    transformed = true;
  }
  // Imgur page link: imgur.com/<ID> or imgur.com/gallery/<ID>
  else if (host === 'imgur.com') {
    const match =
      parsed.pathname.match(/^\/([A-Za-z0-9]{5,12})\/?$/) ??
      parsed.pathname.match(/^\/(?:gallery|a)\/([A-Za-z0-9]{5,12})\/?$/);
    if (match?.[1]) {
      directUrl = `https://i.imgur.com/${match[1]}.jpg`;
      transformed = true;
    }
  }
  // GIPHY page link: giphy.com/gifs/...-<ID>
  else if (host === 'giphy.com') {
    const match =
      parsed.pathname.match(/\/gifs\/(?:.*-)?([A-Za-z0-9]+)\/?$/) ??
      parsed.pathname.match(/\/media\/([A-Za-z0-9]+)/);
    if (match?.[1]) {
      directUrl = `https://media.giphy.com/media/${match[1]}/giphy.gif`;
      transformed = true;
    }
  }
  // Pexels photo page: pexels.com/photo/...-<ID>/
  else if (host === 'pexels.com') {
    const match = parsed.pathname.match(/\/photo\/(?:.*-)?(\d+)\/?$/);
    if (match?.[1]) {
      directUrl = `https://images.pexels.com/photos/${match[1]}/pexels-photo-${match[1]}.jpeg?auto=compress&cs=tinysrgb&w=1600`;
      transformed = true;
    }
  }

  const kind = inferKindFromPath(directUrl, expectedKind);
  if (expectedKind === 'audio' && !AUDIO_EXT_RE.test(directUrl) && !transformed) {
    return {
      ok: false,
      error:
        'Enter a direct audio file URL ending in .mp3, .wav, .ogg, .m4a, .aac, .flac, or .opus.',
    };
  }
  return {
    ok: true,
    url: directUrl,
    kind,
    transformed,
  };
}
