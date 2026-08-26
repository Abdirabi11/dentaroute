import fs from "node:fs";
import path from "node:path";

/**
 * Resolves an image path relative to `public/` to an absolute filesystem
 * path react-pdf can read directly (Node-only local image support), or
 * `null` if the file doesn't exist yet. The marketing sections reference
 * assets the clinic hasn't necessarily uploaded, so every caller must
 * tolerate `null` and skip that image rather than crash the render.
 */
export function publicImagePath(relativePath: string): string | null {
  const fullPath = path.join(process.cwd(), "public", relativePath);
  return fs.existsSync(fullPath) ? fullPath : null;
}
