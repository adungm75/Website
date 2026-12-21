import { cn } from 'cn';
import { Link } from 'react-router';
import { useSchoolConfig } from '@/lib/school-config';

export function SystemName({ to = '/', className }: { to?: string; className?: string }) {
  const { systemName } = useSchoolConfig();
  return (
    <Link
      to={to}
      className={cn(
        'inline-flex shrink-0 items-center gap-2 rounded-sm text-base font-bold text-primary',
        className,
      )}
    >
      <img
        src="/quizz-192.png"
        className="size-10 rounded-lg mix-blend-multiply dark:mix-blend-normal"
        alt=""
      />
      {systemName}
    </Link>
  );
}
