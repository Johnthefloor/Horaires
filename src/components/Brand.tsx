/** Logo Brigade : trois membres d'équipe, celui du centre en avant. */
export function BrandMark({ size = 30 }: { size?: number }) {
  return (
    <svg className="brand-logo" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#0f5e57" />
      <circle cx="18" cy="30" r="7" fill="#cfeae4" />
      <circle cx="46" cy="30" r="7" fill="#cfeae4" />
      <circle cx="32" cy="26" r="9" fill="#f4c04e" />
      <path d="M8 50c2-8 8-11 10-11s8 3 10 11M36 50c2-8 8-11 10-11s8 3 10 11" stroke="#cfeae4" strokeWidth="4" fill="none" strokeLinecap="round" />
      <path d="M20 52c2-10 9-14 12-14s10 4 12 14" stroke="#f4c04e" strokeWidth="5" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export const APP_NAME = "Brigade";

export function Brand({ size }: { size?: number }) {
  return (
    <>
      <BrandMark size={size} />
      {APP_NAME}
    </>
  );
}
