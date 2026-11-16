/**
 * Leaving the single-page app (to Google or Microsoft and back). Kept behind one object so
 * tests can watch it: jsdom cannot navigate.
 */
export const browser = {
  redirect(url: string): void {
    window.location.assign(url);
  },
};
