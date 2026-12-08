// Google's official "Get it on Google Play" badge (client/public/marketing/google-play-badge.png, unmodified apart from
// trimming the empty margin). Renders nothing until the Play link is set in the console, so it appears only at launch.
export default function PlayBadge({ href, height = 48, onClick, className = '' }) {
  if (!href || !/^https:\/\/play\.google\.com\//.test(href)) return null;
  return (
    <a className={`play-badge ${className}`} href={href} target="_blank" rel="noreferrer noopener" onClick={onClick} aria-label="Get it on Google Play">
      <img src="/marketing/google-play-badge.png" alt="Get it on Google Play" height={height} width={Math.round((height * 564) / 168)} loading="lazy" decoding="async" />
    </a>
  );
}
