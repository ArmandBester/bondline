interface BrandMarkProps {
  size?: number
  className?: string
}

export function BrandMark({ size = 28, className }: BrandMarkProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M16 2.8 27.5 9.4v13.2L16 29.2 4.5 22.6V9.4L16 2.8Z"
        fill="currentColor"
        fillOpacity="0.1"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M10.5 19.8V13l5.5-3.2 5.5 3.2v6.6L16 22.8l-5.5-3Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M16 9.8v6.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="16" cy="16.3" r="2.2" fill="currentColor" />
      <circle cx="27.5" cy="9.4" r="1.9" fill="#d97736" />
    </svg>
  )
}
