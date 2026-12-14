// Calls that need Supabase's service-role key: storage uploads and deletes,
// and removing a user's login. Kept in one place so the tests can stand in
// for them. supabase-js is loaded on first use, so requests that never touch
// storage don't pay for the import on a cold start.
const BUCKET = "card-images";

let client = null;
function supabase() {
  if (!client) client = require("./supabase").supabase;
  return client;
}

async function createUploadUrl(path) {
  const storage = supabase().storage.from(BUCKET);
  const { data, error } = await storage.createSignedUploadUrl(path);
  if (error) throw error;
  const { data: pub } = storage.getPublicUrl(path);
  return { path: data.path, token: data.token, publicUrl: pub.publicUrl };
}

async function removeCardImages(paths) {
  if (paths.length === 0) return;
  const { error } = await supabase().storage.from(BUCKET).remove(paths);
  if (error) throw error;
}

async function deleteAuthUser(userId) {
  const { error } = await supabase().auth.admin.deleteUser(userId);
  if (error) throw error;
}

module.exports = { createUploadUrl, removeCardImages, deleteAuthUser };
