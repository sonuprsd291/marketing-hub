"use client";
import { useState } from "react";
import { clientHue } from "@/lib/tones";
import { clientInitials } from "@/lib/workspace-nav";

/** A client's website icon. Shows nothing until it has loaded, so the initials behind it stay when a site has no icon. */
export function ClientIcon({ id, website }: { id: string; website?: string | null }) {
  const [loaded, setLoaded] = useState<string | null>(null);
  if (!website) return null;
  // The website is part of the address, so a changed website never shows the old, remembered icon.
  const src = `/api/client-icon/${id}?v=${encodeURIComponent(website)}`;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" decoding="async" fetchPriority="low" hidden={loaded !== src} className="client-icon" ref={(el) => { if (el?.complete && el.naturalWidth) setLoaded(src); }} onLoad={() => setLoaded(src)} />;
}

export function ClientAvatar({ id, name, website }: { id: string; name: string; website?: string | null }) {
  return <span aria-hidden="true" className="workspace-avatar has-hue" style={{ "--avatar-h": clientHue(name) } as React.CSSProperties}>{clientInitials(name)}<ClientIcon id={id} website={website} /></span>;
}
