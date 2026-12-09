import { randomUUID } from "node:crypto";
import { Storage } from "@google-cloud/storage";

// Replit App Storage authenticates through the local sidecar, not service-account keys.
const sidecar = "http://127.0.0.1:1106";
const storage = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: `${sidecar}/token`,
    type: "external_account",
    credential_source: {
      url: `${sidecar}/credential`,
      format: { type: "json", subject_token_field_name: "access_token" },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

function privateDir() {
  const path = process.env.PRIVATE_OBJECT_DIR;
  if (!path) throw new Error("PRIVATE_OBJECT_DIR is not configured");
  const [bucket, ...prefix] = path.replace(/^\/|\/$/g, "").split("/");
  if (!bucket) throw new Error("Invalid PRIVATE_OBJECT_DIR");
  return { bucket, prefix: prefix.join("/") };
}

export function photoFile(path: string) {
  const { bucket, prefix } = privateDir();
  return storage.bucket(bucket).file(`${prefix ? `${prefix}/` : ""}${path.slice("/objects/".length)}`);
}

export function validPhotoPath(cardId: string, path: string) {
  return new RegExp(`^/objects/stock-photos/${cardId}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`).test(path);
}

export async function requestPhotoUpload(cardId: string) {
  const objectPath = `/objects/stock-photos/${cardId}/${randomUUID()}`;
  const { bucket, prefix } = privateDir();
  const response = await fetch(`${sidecar}/object-storage/signed-object-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bucket_name: bucket,
      object_name: `${prefix ? `${prefix}/` : ""}${objectPath.slice("/objects/".length)}`,
      method: "PUT",
      expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`App Storage signing failed: ${response.status}`);
  const { signed_url } = await response.json() as { signed_url: string };
  return { uploadURL: signed_url, objectPath };
}

export async function verifyPhoto(path: string) {
  const file = photoFile(path);
  const [metadata] = await file.getMetadata();
  const size = Number(metadata.size);
  if (!Number.isFinite(size) || size < 1 || size > 5 * 1024 * 1024 ||
    !["image/jpeg", "image/png"].includes(metadata.contentType ?? "")) {
    throw new Error("Fotoğraf JPG/PNG biçiminde ve en fazla 5 MB olmalıdır.");
  }
  const [bytes] = await file.download({ start: 0, end: 7 });
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if ((metadata.contentType === "image/jpeg" && !jpeg) || (metadata.contentType === "image/png" && !png)) {
    throw new Error("Fotoğraf içeriği seçilen dosya biçimiyle eşleşmiyor.");
  }
  return file;
}