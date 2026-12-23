// Simple line icons for the eight abilities, drawn in the ability's colour.
const PATHS = {
  plasmaOrb: (
    <>
      <circle cx="12" cy="12" r="4.5" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="8" />
      <path d="M2.5 12h2M19.5 12h2M12 2.5v2M12 19.5v2" />
    </>
  ),
  shockwave: (
    <>
      <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" />
      <path d="M7.5 7.5a6.4 6.4 0 0 0 0 9M16.5 7.5a6.4 6.4 0 0 1 0 9" />
      <path d="M4.3 4.3a10.9 10.9 0 0 0 0 15.4M19.7 4.3a10.9 10.9 0 0 1 0 15.4" />
    </>
  ),
  magneticPulse: (
    <>
      <path d="M6 4v8a6 6 0 0 0 12 0V4" />
      <path d="M6 4h3.6v8a2.4 2.4 0 0 0 4.8 0V4H18" />
      <path d="M6 8h3.6M14.4 8H18" />
    </>
  ),
  gravityFlip: (
    <>
      <path d="M12 21V6" />
      <path d="M6.5 11.5 12 6l5.5 5.5" />
      <path d="M4 3h16" />
      <path d="M8 21h8" />
    </>
  ),
  nitroRam: (
    <>
      <path d="M3 6l6 6-6 6" />
      <path d="M10 6l6 6-6 6" />
      <path d="M17 7.5v9" />
      <path d="M20.5 8.5v7" />
    </>
  ),
  electricTrail: (
    <path d="M13.5 2 5 13.5h6L9.5 22 19 9.8h-6.2L13.5 2z" fill="currentColor" fillOpacity="0.25" />
  ),
  phaseShift: (
    <>
      <rect x="4" y="7" width="12" height="10" rx="2" strokeDasharray="2.6 2.2" />
      <rect x="8" y="5" width="12" height="10" rx="2" />
    </>
  ),
  energyShield: (
    <>
      <path d="M12 2.5 20 5.5v6c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10v-6l8-3z" fill="currentColor" fillOpacity="0.2" />
      <path d="M8.5 12l2.5 2.5 4.5-5" />
    </>
  ),
};

export default function AbilityIcon({ id, color, size = 26 }) {
  return (
    <svg
      className="ability-icon"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      style={{ color }}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[id]}
    </svg>
  );
}
