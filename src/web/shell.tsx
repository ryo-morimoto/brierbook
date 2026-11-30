import { Link } from "@void/react";
import { useEffect } from "react";
import type { ReactNode } from "react";

import { authClient } from "./auth-client";

import "./style.css";

const signOut = async () => {
  await authClient.signOut();
  window.location.assign("/sign-in");
};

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
          <Link href="/account">account</Link>
          <button
            type="button"
            className="link"
            onClick={() => {
              signOut().catch(() => {
                // Stay on the page; the next request shows whether the session ended.
              });
            }}
          >
            sign out
          </button>
        </nav>
      </header>
      <main>{children}</main>
    </>
  );
};

export const percent = (p: number | null): string =>
  p === null ? "—" : `${Math.round(p * 100)}%`;
