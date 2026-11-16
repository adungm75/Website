import { usePageTitle } from '@/lib/use-page-title';
import type { ScreenDef } from '../screens';

/** A titled empty page for a screen that a later increment builds. */
export function PlaceholderPage({ screen }: { screen: ScreenDef }) {
  usePageTitle(screen.title);
  return (
    <section>
      {screen.code && (
        <p className="text-xs font-medium text-muted-foreground">Màn hình {screen.code}</p>
      )}
      <h1 className="text-xl font-semibold">{screen.title}</h1>
      <p className="mt-2 text-subtle">Màn hình này sẽ được hoàn thiện ở Bản {screen.increment}.</p>
    </section>
  );
}
