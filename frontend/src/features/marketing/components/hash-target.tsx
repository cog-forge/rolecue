"use client";

import { useEffect } from "react";

// Lands on the anchor in the address. The page streams in behind the route's loading screen, so the browser
// can look for the anchor before the text is on screen and give up. Replacing the address with itself makes
// it look again, which also applies the :target style.
export function HashTarget() {
  useEffect(() => {
    const { hash, href } = window.location;
    const target = hash && document.getElementById(hash.slice(1));
    // It already landed there; the reader may be scrolling by now.
    if (!target || (target.matches(":target") && window.scrollY > 0)) return;
    // The router keeps its own state on the history entry, and this navigation clears it.
    const { state } = window.history;
    window.location.replace(href);
    window.history.replaceState(state, "");
  }, []);
  return null;
}
