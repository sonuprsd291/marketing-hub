/** A small up or down triangle with rounded corners, for moves in position. Takes its colour from the text around it. */
export function MoveArrow({ dir, className = "" }: { dir: "up" | "down"; className?: string }) {
  return <svg className={`move-arrow ${className}`} width="9" height="8" viewBox="0 0 10 9" aria-hidden="true">
    <path d={dir === "up" ? "M5 1.6 8.5 7.4H1.5Z" : "M5 7.4 8.5 1.6H1.5Z"} fill="currentColor" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
  </svg>;
}
