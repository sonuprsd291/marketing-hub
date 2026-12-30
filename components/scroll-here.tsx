"use client";
import { useEffect } from "react";

/** A link to #id arrives before a slow page has drawn that section. Put this inside the section and it scrolls there once drawn. */
export function ScrollHere({ id }: { id: string }) {
  useEffect(() => { if (window.location.hash === `#${id}`) document.getElementById(id)?.scrollIntoView({ block: "start" }); }, [id]);
  return null;
}
