import { useEffect, useRef } from 'react';

/** The ruler beside the page in a window with room. It moves along when the page scrolls. */
export function Ruler() {
  const ruler = useRef(null);
  useEffect(() => {
    let frame = 0;
    const look = () => {
      frame = 0;
      const room = document.documentElement.scrollHeight - innerHeight;
      ruler.current?.style.setProperty('--y', `${-scrollY}px`);
      ruler.current?.style.setProperty('--p', room > 0 ? Math.min(1, scrollY / room) : 0);
    };
    const soon = () => { frame ||= requestAnimationFrame(look); };
    const size = new ResizeObserver(soon);
    size.observe(document.getElementById('main'));
    look();
    addEventListener('scroll', soon, { passive: true });
    addEventListener('resize', soon);
    return () => { cancelAnimationFrame(frame); size.disconnect(); removeEventListener('scroll', soon); removeEventListener('resize', soon); };
  }, []);
  return <div ref={ruler} aria-hidden="true" className="ruler"><i /></div>;
}
