export function CompanionNameTag({ name }: { name: string }) {
  return (
    <span className="cmp-nametag" aria-hidden="true">
      <span className="cmp-nametag__name" dir="auto">{name}</span>
      <svg className="cmp-nametag__arrow" viewBox="0 0 60 44" fill="none">
        <path d="M54 7C33 6 16 19 6 40M3 31l3 9 10-3" stroke="currentColor" strokeWidth="2.2"
          strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
