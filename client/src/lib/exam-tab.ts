// A duplicated tab inherits sessionStorage. Only a reload reuses the current tab's key.
function identifyTab() {
  const key = 'quizz-exam-tab';
  const fresh = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
  try {
    const navigation = performance.getEntriesByType('navigation')[0] as
      PerformanceNavigationTiming | undefined;
    const id = (navigation?.type === 'reload' && sessionStorage.getItem(key)) || fresh;
    sessionStorage.setItem(key, id);
    return id;
  } catch {
    return fresh;
  }
}
export const examTab = identifyTab();
