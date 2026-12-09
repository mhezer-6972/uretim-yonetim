import { createHash, randomUUID } from "node:crypto";
import { Storage, type File } from "@google-cloud/storage";

const REPLIT_SIDECAR_ENDPOINT = "http://127.0.0.1:1106";
const storage = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: `${REPLIT_SIDECAR_ENDPOINT}/token`,
    type: "external_account",
    credential_source: {
      url: `${REPLIT_SIDECAR_ENDPOINT}/credential`,
      format: {
        type: "json",
        subject_token_field_name: "access_token",
      },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

export const MAX_COMPANY_LOGO_SIZE = 3 * 1024 * 1024;
export const COMPANY_LOGO_CONTENT_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

export type CompanyLogoContentType = (typeof COMPANY_LOGO_CONTENT_TYPES)[number];

function ownerStorageKey(ownerId: string): string {
  return createHash("sha256").update(ownerId).digest("hex").slice(0, 32);
}

export function companyLogoObjectPath(ownerId: string, fileId = randomUUID()): string {
  return `/objects/company-branding/${ownerStorageKey(ownerId)}/${fileId}`;
}

export function isCompanyLogoObjectPathForOwner(
  ownerId: string,
  objectPath: string,
): boolean {
  const prefix = `/objects/company-branding/${ownerStorageKey(ownerId)}/`;
  if (!objectPath.startsWith(prefix)) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    .test(objectPath.slice(prefix.length));
}

export function isCompanyLogoContentType(value: unknown): value is CompanyLogoContentType {
  return COMPANY_LOGO_CONTENT_TYPES.includes(value as CompanyLogoContentType);
}

export function hasCompanyLogoSignature(
  bytes: Uint8Array,
  contentType: CompanyLogoContentType,
): boolean {
  if (contentType === "image/png") {
    return bytes.length >= 8
      && bytes[0] === 0x89
      && bytes[1] === 0x50
      && bytes[2] === 0x4e
      && bytes[3] === 0x47
      && bytes[4] === 0x0d
      && bytes[5] === 0x0a
      && bytes[6] === 0x1a
      && bytes[7] === 0x0a;
  }
  if (contentType === "image/jpeg") {
    return bytes.length >= 3
      && bytes[0] === 0xff
      && bytes[1] === 0xd8
      && bytes[2] === 0xff;
  }
  return bytes.length >= 12
    && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF"
    && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
}

function privateObjectDirectory(): { bucketName: string; prefix: string } {
  const configured = process.env.PRIVATE_OBJECT_DIR?.trim();
  if (!configured) {
    throw new Error("PRIVATE_OBJECT_DIR is not configured for company logo storage.");
  }
  const parts = configured.split("/").filter(Boolean);
  if (!parts[0]) {
    throw new Error("PRIVATE_OBJECT_DIR does not contain a storage bucket.");
  }
  return { bucketName: parts[0], prefix: parts.slice(1).join("/") };
}

function getOwnerLogoFile(ownerId: string, objectPath: string): File {
  if (!isCompanyLogoObjectPathForOwner(ownerId, objectPath)) {
    throw new Error("The logo object path does not belong to this company.");
  }
  const { bucketName, prefix } = privateObjectDirectory();
  const relativeObjectPath = objectPath.slice("/objects/".length);
  const objectName = [prefix, relativeObjectPath].filter(Boolean).join("/");
  return storage.bucket(bucketName).file(objectName);
}

async function signObjectUrl({
  bucketName,
  objectName,
  method,
  ttlSeconds,
}: {
  bucketName: string;
  objectName: string;
  method: "PUT";
  ttlSeconds: number;
}): Promise<string> {
  const response = await fetch(
    `${REPLIT_SIDECAR_ENDPOINT}/object-storage/signed-object-url`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bucket_name: bucketName,
        object_name: objectName,
        method,
        expires_at: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
      }),
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (!response.ok) {
    throw new Error(`Failed to create a signed logo upload URL (${response.status}).`);
  }
  const result = await response.json() as { signed_url?: unknown };
  if (typeof result.signed_url !== "string") {
    throw new Error("The storage service returned an invalid signed upload URL.");
  }
  return result.signed_url;
}

export async function createCompanyLogoUpload(
  ownerId: string,
): Promise<{ uploadURL: string; objectPath: string }> {
  const objectPath = companyLogoObjectPath(ownerId);
  const { bucketName, prefix } = privateObjectDirectory();
  const objectName = [
    prefix,
    objectPath.slice("/objects/".length),
  ].filter(Boolean).join("/");
  const uploadURL = await signObjectUrl({
    bucketName,
    objectName,
    method: "PUT",
    ttlSeconds: 300,
  });
  return { uploadURL, objectPath };
}

export async function getVerifiedCompanyLogo(
  ownerId: string,
  objectPath: string,
): Promise<{ file: File; contentType: CompanyLogoContentType; size: number } | null> {
  const file = getOwnerLogoFile(ownerId, objectPath);
  const [exists] = await file.exists();
  if (!exists) return null;

  const [metadata] = await file.getMetadata();
  const contentType = metadata.contentType;
  const size = Number(metadata.size);
  if (
    !isCompanyLogoContentType(contentType)
    || !Number.isFinite(size)
    || size < 1
    || size > MAX_COMPANY_LOGO_SIZE
  ) {
    return null;
  }

  const [header] = await file.download({ start: 0, end: 11 });
  if (!hasCompanyLogoSignature(header, contentType)) return null;
  return { file, contentType, size };
}

export async function deleteCompanyLogoObject(
  ownerId: string,
  objectPath: string,
): Promise<void> {
  const file = getOwnerLogoFile(ownerId, objectPath);
  await file.delete({ ignoreNotFound: true });
}