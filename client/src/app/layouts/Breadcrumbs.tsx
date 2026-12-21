import { ChevronRight } from 'lucide-react';
import { generatePath, Link, useMatches, useParams } from 'react-router';
import type { RouteHandle } from '../routes';
import { findParentScreen, type ScreenDef } from '../screens';

/** "Ca thi › Giám sát trực tiếp": where the current staff page sits. */
export function Breadcrumbs() {
  const matches = useMatches();
  const params = useParams();
  const screen = (matches.at(-1)?.handle as RouteHandle | undefined)?.screen;
  if (!screen) return null;

  const parents: ScreenDef[] = [];
  for (let parent = findParentScreen(screen); parent; parent = findParentScreen(parent)) {
    parents.unshift(parent);
  }

  return (
    <nav aria-label="Đường dẫn" className="hidden min-w-0 sm:block">
      <ol className="flex items-center gap-1">
        {parents.map((parent) => (
          <li key={parent.path} className="hidden items-center gap-1 lg:flex">
            <Link
              to={generatePath(parent.path, params)}
              className="rounded-sm text-subtle hover:text-foreground"
            >
              {parent.title}
            </Link>
            <ChevronRight aria-hidden="true" className="size-4 text-muted-foreground" />
          </li>
        ))}
        <li className="truncate font-medium">
          <span aria-current="page">{screen.title}</span>
        </li>
      </ol>
    </nav>
  );
}
