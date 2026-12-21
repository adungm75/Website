import { Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { Button } from './ui/button';

export function ThemeToggle({ className }: { className?: string }) {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const label = dark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối';
  const Icon = dark ? Sun : Moon;

  function toggle() {
    const enabled = document.documentElement.classList.toggle('dark');
    setDark(enabled);
    try {
      localStorage.setItem('theme', enabled ? 'dark' : 'light');
    } catch {
      // Keep the selection for this visit even when storage is blocked.
    }
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={className}
      aria-label={label}
      title={label}
      onClick={toggle}
    >
      <Icon aria-hidden="true" className="size-5" />
    </Button>
  );
}
