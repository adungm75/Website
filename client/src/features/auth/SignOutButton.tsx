import { useMutation } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { browser } from '@/lib/browser';
import { authApi } from './auth-api';

/**
 * Ends the session, then loads the sign-in page afresh: a full page load empties everything
 * the app keeps in memory, so the next person on a shared computer starts clean.
 */
export function SignOutButton() {
  const signOut = useMutation({
    mutationFn: authApi.signOut,
    onSuccess: () => browser.redirect('/dang-nhap'),
  });
  return (
    <Button variant="outline" disabled={signOut.isPending} onClick={() => signOut.mutate()}>
      <LogOut aria-hidden="true" />
      Đăng xuất
    </Button>
  );
}
