import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";

/**
 * The doctor's full-screen shell: no app header or nav — the review stack
 * is the whole screen, sized for an iPad carried around the clinic. Auth
 * is still enforced by `proxy.ts` (`/doctor` is a protected prefix) and by
 * the page itself (doctors and admins only). "Add to Home Screen" opens it
 * like an app, without browser chrome.
 */
export const metadata: Metadata = {
  title: "Patient Review",
  appleWebApp: { capable: true, title: "Review", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
  // Page zoom stays allowed (readability); the X-ray viewer captures its
  // own pinch gestures (`touch-action: none`) so they zoom the image.
};

export default function DoctorLayout({ children }: { children: ReactNode }) {
  return children;
}
