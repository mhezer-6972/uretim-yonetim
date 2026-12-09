import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  companyLogoObjectPath,
  hasCompanyLogoSignature,
  isCompanyLogoContentType,
  isCompanyLogoObjectPathForOwner,
} from "../src/lib/companyBrandingStorage";

describe("company branding logo storage rules", () => {
  it("creates private object paths scoped to the owner's hashed identity", () => {
    const path = companyLogoObjectPath("owner-a", "af29c648-a790-4e97-bdcf-2213b3f817ea");
    assert.equal(
      path,
      "/objects/company-branding/95256875151043abdcafdd26fd390c65/af29c648-a790-4e97-bdcf-2213b3f817ea",
    );
    assert.equal(isCompanyLogoObjectPathForOwner("owner-a", path), true);
    assert.equal(isCompanyLogoObjectPathForOwner("owner-b", path), false);
    assert.equal(isCompanyLogoObjectPathForOwner("owner-a", `${path}/other`), false);
  });

  it("accepts only the supported image formats and matching file signatures", () => {
    assert.equal(isCompanyLogoContentType("image/png"), true);
    assert.equal(isCompanyLogoContentType("image/svg+xml"), false);
    assert.equal(hasCompanyLogoSignature(
      Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      "image/png",
    ), true);
    assert.equal(hasCompanyLogoSignature(
      Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00, 0x00, 0x00]),
      "image/png",
    ), false);
    assert.equal(hasCompanyLogoSignature(
      Uint8Array.from([0xff, 0xd8, 0xff, 0x00]),
      "image/jpeg",
    ), true);
    assert.equal(hasCompanyLogoSignature(
      Uint8Array.from([
        0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00,
        0x57, 0x45, 0x42, 0x50,
      ]),
      "image/webp",
    ), true);
  });
});