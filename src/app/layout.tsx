import type { Metadata } from "next";
import "@/styles/tokens.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Evidrivo",
  description: "Go beyond the answer. Explore student reasoning with faculty-controlled learning checkpoints and AI-assisted insights.",
  icons: { icon: "/icon.svg" },
};

// Deliberately no next/font/google here. `next/font/google` fetches font
// files from Google at build time -- fine on a developer machine with
// network access, but Task 21's Docker image is built from a sealed
// environment with none, and that fetch would fail the build outright.
// `--pl-font-sans` (src/styles/tokens.css) is already a plain system
// font stack with no network dependency, and every screen in the app
// already renders through it via `body` in globals.css -- so there is
// nothing for a webfont to add here.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
