import { useMutation } from '@tanstack/react-query';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { browser } from '@/lib/browser';
import { usePublicConfig } from '@/lib/school-config';
import { authApi } from './auth-api';
import { PROVIDER_NAMES, type ExternalProvider } from './external';

/**
 * Buttons for the external sign-in methods that are switched on, in the order the server
 * gives them (Google first at a high school). Renders nothing when there are none.
 */
export function ExternalSignIn({ callbackURL }: { callbackURL: string }) {
  const { data: config } = usePublicConfig();
  const start = useMutation({
    mutationFn: (provider: ExternalProvider) =>
      authApi.startExternal(provider, callbackURL, 'sign-in'),
    onSuccess: ({ url }) => browser.redirect(url),
  });

  const providers = (config?.signInMethods ?? []).filter(
    (method): method is ExternalProvider => method === 'google' || method === 'microsoft',
  );
  if (providers.length === 0) return null;

  return (
    <div className="flex flex-col gap-3">
      {providers.map((provider) => (
        <Button
          key={provider}
          type="button"
          variant="outline"
          disabled={start.isPending}
          onClick={() => start.mutate(provider)}
        >
          Đăng nhập bằng {PROVIDER_NAMES[provider]}
        </Button>
      ))}
      {start.isError && <Alert tone="danger">{start.error.message}</Alert>}
      <p className="flex items-center gap-3 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
        hoặc
      </p>
    </div>
  );
}
