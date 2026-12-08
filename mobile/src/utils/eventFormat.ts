export function formatTimeRemaining(targetIso: string, prefix = 'Ends in'): string {
  const diffMs = new Date(targetIso).getTime() - Date.now();
  if (Number.isNaN(diffMs)) return '';
  if (diffMs <= 0) return 'Ended';

  const totalMinutes = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;

  if (days > 0) return `${prefix} ${days}d ${hours}h`;
  if (hours > 0) return `${prefix} ${hours}h ${mins}m`;
  return `${prefix} ${Math.max(1, mins)}m`;
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return 'N/A';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'N/A';
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return 'N/A';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'N/A';
  return `${d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })} · ${d.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

export function getChallengeTypeLabel(challengeType?: string): string {
  switch (challengeType) {
    case 'DAILY_RUNNING':
      return 'Daily Streak Target';
    case 'WEEKLY_CHALLENGE':
      return 'Weekly Challenge';
    case 'MONTHLY_CHALLENGE':
      return 'Monthly Challenge';
    case 'COMMUNITY_TARGET':
      return 'Community Goal';
    case 'DISTANCE_TARGET':
    default:
      return 'Distance Target';
  }
}

export function getParticipantStatusMeta(status?: string): {
  label: string;
  color: string;
  bg: string;
} {
  switch (status) {
    case 'completed':
      return {
        label: 'Completed',
        color: '#22C55E',
        bg: 'rgba(34, 197, 94, 0.16)',
      };
    case 'in_progress':
      return {
        label: 'In Progress',
        color: '#27E8FF',
        bg: 'rgba(39, 232, 255, 0.14)',
      };
    case 'expired':
      return {
        label: 'Expired',
        color: '#FF547E',
        bg: 'rgba(255, 84, 126, 0.16)',
      };
    case 'joined':
    default:
      return {
        label: 'Joined',
        color: '#FFD447',
        bg: 'rgba(255, 212, 71, 0.14)',
      };
  }
}
