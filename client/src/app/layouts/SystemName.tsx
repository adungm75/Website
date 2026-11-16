import { cn } from 'cn';
import { Link } from 'react-router';
import { useSchoolConfig } from '@/lib/school-config';

/** The product has no logo (decision 15): its name is shown as text in the primary colour. */
export function SystemName({ to = '/', className }: { to?: string; className?: string }) {
  const { systemName } = useSchoolConfig();
  return (
    <Link to={to} className={cn('rounded-sm text-base font-bold text-primary', className)}>
      {systemName}
    </Link>
  );
}
