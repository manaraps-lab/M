interface BrandMarkProps {
  className?: string;
}

export function BrandMark({ className = 'w-9 h-9' }: BrandMarkProps) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="40" height="40" rx="8" fill="#0B192C" />
      <rect x="0.75" y="0.75" width="38.5" height="38.5" rx="7.25" stroke="#C59B38" strokeOpacity="0.45" strokeWidth="1.5" />
      {/* Lighthouse Beacon Rays */}
      <path d="M12 13L7 10.5M12 16L6 16M28 13L33 10.5M28 16L34 16" stroke="#C59B38" strokeWidth="1.75" strokeLinecap="round" />
      {/* Beacon Lantern */}
      <path d="M16.5 14.5H23.5L22.5 19.5H17.5L16.5 14.5Z" fill="#C59B38" />
      <path d="M20 9.5L23.5 14.5H16.5L20 9.5Z" fill="#E5C56D" />
      {/* Tower Body */}
      <path d="M17.2 19.5H22.8L25 31H15L17.2 19.5Z" stroke="#F8FAFC" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M16.4 24.5H23.6M15.6 28H24.4" stroke="#C59B38" strokeWidth="1.2" />
      {/* Base */}
      <path d="M12.5 31H27.5" stroke="#F8FAFC" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
