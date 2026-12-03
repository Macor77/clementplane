import { useEffect, useState } from 'react';
import { availabilityErrorMessage } from '../../services/availabilityConnection';
import { getMyTrainerAvailability } from '../../services/trainerAvailabilityService';

export default function useCalendarAvailability(startDay, endDay, userId) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const key = `${userId}:${startDay}:${endDay}:${attempt}`;
  useEffect(() => {
    if (!userId) return;
    let active = true;
    getMyTrainerAvailability({ startDay, endDay }).then(rows => {
      if (!active) return;
      const days = new Map(rows.filter(row => row.status === 'dispo' || row.status === 'indispo')
        .map(row => [row.day, row.status]));
      setResult({ key, days });
    }).catch(error => {
      if (active) setResult({ key, error: availabilityErrorMessage(error) });
    });
    return () => { active = false; };
  }, [startDay, endDay, userId, key]);

  return {
    days: result?.key === key ? result.days : undefined,
    error: result?.key === key ? result.error : undefined,
    retry: () => setAttempt(current => current + 1),
  };
}
