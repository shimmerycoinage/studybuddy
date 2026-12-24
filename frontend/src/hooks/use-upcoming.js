import { useEffect, useState } from 'react';
import { getUpcomingMeetings } from '../api/groups-api.js';

export function useUpcoming(groups) {
  const [version, setVersion] = useState(0);
  const [schedule, setSchedule] = useState({ items: [], loading: true });
  const reload = () => setVersion(n => n + 1);

  useEffect(() => {
    if (!groups?.length) {
      setSchedule({ items: [], loading: !groups });
      return;
    }
    let controller;
    async function refresh() {
      if (document.hidden) return;
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      try {
        const data = await getUpcomingMeetings(signal);
        const ids = new Set(groups.map(group => group.id));
        const items = data.filter(item => ids.has(item.group_id) && Date.parse(item.starts_at) > Date.now())
          .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
        if (!signal.aborted) setSchedule({ items });
      } catch {
        if (!signal.aborted) setSchedule({ items: [], failed: true });
      }
    }
    refresh();
    const timer = setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller?.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [groups, version]);

  return { ...schedule, reload };
}
