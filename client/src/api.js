import { supabase } from "./supabase";

export const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:3001";

// fetch() rejects with a bare TypeError when there's no connection at all.
export class OfflineError extends Error {
  constructor() {
    super("Can't reach Cram. Check your connection and try again.");
    this.name = "OfflineError";
  }
}

export async function authFetch(path, options = {}) {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...(options.headers || {}),
      },
    });
  } catch {
    throw new OfflineError();
  }
  if (res.status === 204) return null;
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`);
  return body;
}

// Every successful read is saved on the device. Pages show the saved copy
// at once and swap in fresh data when it arrives, so a slow or sleeping API
// never leaves a blank screen; with no signal at all, the saved copy is it.
const CACHE_PREFIX = "cram.cache:";
// Whose saved copies these are. A different account signing in on the same
// browser (a shared or library computer) must never see the last person's.
const CACHE_OWNER_KEY = "cram.cacheOwner";

export function claimCache(userId) {
  try {
    if (localStorage.getItem(CACHE_OWNER_KEY) !== userId) {
      clearCache();
      localStorage.setItem(CACHE_OWNER_KEY, userId);
    }
  } catch {
    // Storage blocked: nothing was saved, so nothing can leak.
  }
}

export function readCache(path) {
  try {
    return JSON.parse(localStorage.getItem(CACHE_PREFIX + path));
  } catch {
    return null;
  }
}

export function writeCache(path, data) {
  try {
    localStorage.setItem(CACHE_PREFIX + path, JSON.stringify(data));
  } catch {
    // Storage full or blocked; the live data is still fine to use.
  }
}

export async function cachedGet(path) {
  try {
    const data = await authFetch(path);
    writeCache(path, data);
    return { data, offline: false };
  } catch (e) {
    if (!(e instanceof OfflineError)) throw e;
    const saved = readCache(path);
    if (saved === null) throw e;
    return { data: saved, offline: true };
  }
}

// Saved copies belong to whoever was logged in, so they go on any sign-out,
// including one Supabase does itself when a session expires.
export function clearCache() {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith(CACHE_PREFIX) || k === CACHE_OWNER_KEY)
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    // nothing to clear
  }
}

const MAX_IMAGE_BYTES = 5_000_000;

// Sends a card image straight from the browser to Supabase Storage. The API only
// hands out a one-shot upload token, so the file itself never travels through it.
export async function uploadCardImage(deckId, file) {
  // The storage bucket refuses anything bigger, so say so before uploading.
  if (file.size > MAX_IMAGE_BYTES) throw new Error("Images must be under 5 MB.");
  const { path, token, publicUrl } = await authFetch(
    `/api/decks/${deckId}/uploads`,
    { method: "POST", body: JSON.stringify({ contentType: file.type }) }
  );

  const { error } = await supabase.storage
    .from("card-images")
    .uploadToSignedUrl(path, token, file, { contentType: file.type });
  if (error) throw new Error(error.message);

  return publicUrl;
}

// A newly picked image carries a File that has to reach storage before the card
// can reference it; one the user left alone is already a public URL.
export async function resolveImage(deckId, image) {
  if (!image) return null;
  return image.file ? uploadCardImage(deckId, image.file) : image.url;
}

export function imageChanged(image, savedUrl) {
  if (!image) return !!savedUrl;
  return !!image.file || image.url !== savedUrl;
}

// Holds a share token across the login round trip (and the email confirmation,
// which may open in a new tab) when a logged-out visitor asks to save a shared deck.
export const PENDING_SHARE_KEY = "cram.pendingShare";

// The public share preview needs no login, so it skips authFetch.
export async function fetchSharedDeck(token) {
  let res;
  try {
    res = await fetch(`${API_BASE}/api/shared/${encodeURIComponent(token)}`);
  } catch {
    throw new OfflineError();
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`);
  return body;
}
