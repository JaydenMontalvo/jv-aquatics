/** The shop name with a small two-leaf stem, drawn here rather than loaded as an image. */
export function Wordmark({ name }: { name: string }) {
  return (
    <span className="wordmark">
      <svg
        viewBox="0 0 20 20"
        width="20"
        height="20"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M10 18V9" />
        <path d="M10 12C6 12 3.5 9.5 3.5 5.5 7.5 5.5 10 8 10 12Z" />
        <path d="M10 9c0-3.2 2-5.6 6-6 .4 4-2 6.6-6 7" />
      </svg>
      <span>{name}</span>
    </span>
  )
}
