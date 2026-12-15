"use client";

// Wat dit doet: laadt de app alleen in de browser. De schermen gebruiken het scherm, de opslag van de browser en de
// camera of scanner; op de server is daar niets van.
import dynamic from "next/dynamic";

const App = dynamic(() => import("@/werkruimte/app"), {
  ssr: false,
  loading: () => <div className="laadscherm" role="status">MANET laden…</div>,
});

export function Start() {
  return <App />;
}
