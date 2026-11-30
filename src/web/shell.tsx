import { Link } from "@void/react";
import { useEffect } from "react";
import type { ReactNode } from "react";

import "./style.css";

// Shared frame for every page: header, main, and the service worker for the PWA.
export const Shell = ({ children }: { children: ReactNode }) => {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Offline support is optional; the app works without it.
      });
    }
  }, []);
  return (
    <>
      <header className="bar">
        <Link href="/" className="brand">
          brierbook
        </Link>
        <nav>
          <Link href="/calibration">calibration</Link>
        </nav>
      </header>
      <main>{children}</main>
    </>
  );
};

export const percent = (p: number | null): string =>
  p === null ? "—" : `${Math.round(p * 100)}%`;
