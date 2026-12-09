import { useCallback, useEffect, useRef, useState } from 'react';

export function useSchoolResource(load, enabled, failureMessage, interval = 7000) {
  const [state, setState] = useState(null);
  const active = useRef(null);

  const reload = useCallback(async () => {
    if (!enabled || active.current?.load !== load) return;
    const scope = active.current;
    scope.request?.abort();
    const request = new AbortController();
    scope.request = request;
    try {
      const value = await load(request.signal);
      if (!request.signal.aborted) setState({ load, value, error: '' });
    } catch {
      if (request.signal.aborted) return;
      setState(previous => ({ load, value: previous?.load === load ? previous.value : undefined, error: failureMessage }));
    } finally {
      if (scope.request === request) scope.request = null;
    }
  }, [load, enabled, failureMessage]);

  useEffect(() => {
    if (!enabled) return;
    const scope = { load, request: null };
    active.current = scope;
    let timer;
    async function poll() {
      if (!scope.request) await reload();
      if (active.current === scope && interval) timer = setTimeout(poll, interval);
    }
    void poll();
    return () => {
      clearTimeout(timer);
      scope.request?.abort();
      active.current = null;
    };
  }, [load, enabled, reload, interval]);

  const current = enabled && state?.load === load ? state : null;
  return { value: current?.value, error: current?.error || '', reload };
}
