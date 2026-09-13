import crypto from "node:crypto";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

// Pre-signed URLs grant temporary, unauthenticated access to whatever object
// they point at — kept short since an export can contain patient data.
const PRESIGNED_URL_EXPIRY_SECONDS = 300;

/**
 * Scoped to this module rather than lib/env.ts's app-wide fail-fast checks:
 * lib/env.ts is transitively imported by nearly every server code path
 * (via lib/db.ts), so requiring AWS config there would break the whole app
 * for every deployment that doesn't use the S3 export feature. Validated
 * lazily, per-call, instead of once at module load — a `const` computed at
 * import time wouldn't narrow from `string | undefined` across the
 * functions below without an assertion, and re-reading `process.env` here
 * is cheap enough that there's no reason to cache it.
 */
function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`CRITICAL: ${name} is missing — required for S3 data export.`);
  }
  return value;
}

// No explicit credentials: the SDK's default provider chain resolves
// AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY from the environment locally and
// an attached IAM role in production (ECS/Lambda/EC2) without either being
// set at all — hardcoding credentials here would only make the IAM-role
// path impossible.
export const s3Client = new S3Client({ region: requireEnv("AWS_REGION") });

export interface UploadExportParams {
  clinicId: string;
  fileName: string;
  body: Buffer;
}

/**
 * Uploads a clinic data export as a private object. No ACL is set (the
 * bucket must stay private with public access blocked) and the object is
 * encrypted at rest — this payload can contain patient-identifiable data.
 * The key is namespaced by clinicId plus a random component so one
 * clinic's export path is never guessable from another's.
 */
export async function uploadExportToS3({ clinicId, fileName, body }: UploadExportParams): Promise<string> {
  const key = `exports/${clinicId}/${Date.now()}-${crypto.randomUUID()}-${fileName}`;

  await s3Client.send(
    new PutObjectCommand({
      Bucket: requireEnv("EXPORT_BUCKET"),
      Key: key,
      Body: body,
      ContentType: "application/json",
      ServerSideEncryption: "AES256",
    }),
  );

  return key;
}

/**
 * `ResponseContentDisposition` forces the browser to download rather than
 * navigate to/render the object — enforced via the signed response header,
 * so it holds regardless of how the link that opens this URL is built.
 */
export async function getPresignedDownloadUrl(key: string, downloadFileName: string): Promise<string> {
  const command = new GetObjectCommand({
    Bucket: requireEnv("EXPORT_BUCKET"),
    Key: key,
    ResponseContentDisposition: `attachment; filename="${downloadFileName}"`,
  });

  return getSignedUrl(s3Client, command, { expiresIn: PRESIGNED_URL_EXPIRY_SECONDS });
}
