import { useEffect, useRef } from 'react';
import { useMotionState } from './motion.js';

const home = { page: 'home' };
const key = 'schoolNavigation';

export function useSchoolNavigation() {
  const [route, setRoute] = useMotionState(home);
  const current = useRef(null);

  useEffect(() => {
    function restore(event) {
      const entry = event.state?.[key];
      if (!entry || entry.session !== current.current?.session) {
        const root = { ...current.current, route: home, parent: null };
        if (root.session) {
          history.replaceState({ ...history.state, [key]: root }, '');
          current.current = root;
        }
        setRoute(home);
        return;
      }
      current.current = entry;
      setRoute(entry.route);
    }
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [setRoute]);

  function write(entry, replace) {
    history[replace ? 'replaceState' : 'pushState']({ ...history.state, [key]: entry }, '');
    current.current = entry;
    setRoute(entry.route);
  }

  function reset() {
    write({ session: crypto.randomUUID(), route: home, parent: null }, true);
  }

  function open(next, { replace = false } = {}) {
    const entry = current.current;
    if (!entry) return;
    write({
      session: entry.session,
      route: next,
      parent: replace ? entry.parent : entry.route,
    }, replace);
  }

  function close(fallback) {
    const entry = current.current;
    if (entry?.parent) history.back();
    else open(fallback, { replace: true });
  }

  return { route, reset, open, close };
}
