import { useState, useEffect } from 'react';
const supported = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function';
export function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => supported() && window.matchMedia(query).matches);
  useEffect(() => {
    if (!supported()) return undefined;
    const media = window.matchMedia(query);
    const listener = (e) => setMatches(e.matches);
    if (media.addEventListener) media.addEventListener('change', listener);
    else media.addListener?.(listener);
    return () => {
      if (media.removeEventListener) media.removeEventListener('change', listener);
      else media.removeListener?.(listener);
    };
  }, [query]);
  return matches;
}
