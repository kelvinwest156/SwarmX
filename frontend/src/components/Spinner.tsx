import React from "react";

interface SpinnerProps {
  className?: string;
}

/**
 * Lightweight circular spinner that inherits current text color.
 */
export default function Spinner({ className = "w-3.5 h-3.5" }: SpinnerProps) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 rounded-full border-2 border-current border-t-transparent animate-spin ${className}`}
    />
  );
}
