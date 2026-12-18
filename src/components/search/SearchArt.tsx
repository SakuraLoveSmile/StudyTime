import styles from './SearchArt.module.css';

/** Decorative book-and-lens illustration used by search facets and feedback panels. */
export function SearchArt() {
  return <svg className={styles.art} data-testid="ps-art" viewBox="0 0 280 104" aria-hidden="true" fill="none">
    <defs>
      <linearGradient id="ps-art-light" x1="0" y1="0" x2="0" y2="1">
        <stop className={styles.skyGlow} data-art="sky-glow" stopColor="currentColor" stopOpacity=".15" />
        <stop offset=".7" data-art="sky-fade" stopColor="var(--sx-panel)" stopOpacity=".57" />
      </linearGradient>
    </defs>
    <path fill="url(#ps-art-light)" d="M0 0H280V104H0z" />
    <circle className={styles.moonRim} data-art="moon-rim" cx="208" cy="39" r="20" fill="var(--sx-hl)" opacity=".64" />
    <circle className={styles.moonCenter} data-art="moon-center" cx="208" cy="39" r="15" fill="var(--sx-panel)" opacity=".5" />
    <path className={styles.ridge1} data-art="ridge-1" d="M0 63 Q47 20 97 48 T175 56 T280 34 V104H0Z" fill="currentColor" opacity=".14" />
    <path className={styles.ridge2} data-art="ridge-2" d="M0 71 Q52 41 103 64 C155 88 190 30 240 53 L280 65 V104H0Z" fill="currentColor" opacity=".25" />
    <path className={styles.ridge3} data-art="ridge-3" d="M0 70 Q44 56 118 79 T280 62 V104H0Z" fill="currentColor" opacity=".42" />
    <path className={styles.ridge4} data-art="ridge-4" d="M0 80 Q54 69 143 88 T280 77 V104H0Z" fill="currentColor" opacity=".55" />
    <g stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
      <path d="m36 35 4-1 3 3 4-6 5-1m8-7 3 1 2 2 3-3 4-1" opacity=".65" />
      <path fill="var(--sx-panel)" d="M60 81 67 43Q84 35 118 47Q144 34 164 43L174 81Q149 83 118 91Q85 80 60 81Z" />
      <path fill="var(--sx-panel)" d="m61 77 9-39q21-4 48 8 27-12 44-8l9 39q-30-1-53 10-24-12-57-10Z" />
      <path d="M118 46V87M80 49q12-1 28 5m-31 3q15-2 30 5m-32 3q14-1 29 5m23-16q11-5 23-5m-24 13q14-5 26-5" opacity=".55" />
      <circle cx="152" cy="49" r="20" fill="var(--sx-accent-soft)" fillOpacity=".74" strokeWidth="3.5" />
      <path d="m166 64 19 18" strokeWidth="6" />
      <path d="M141 47q2-8 10-9" strokeWidth="2" />
    </g>
  </svg>;
}
