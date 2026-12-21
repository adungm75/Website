// Apply the saved preference before first paint, including the previous exam-only setting.
{
  let theme;
  try {
    theme = localStorage.getItem('theme') ?? localStorage.getItem('examTheme');
  } catch {
    // Storage may be blocked.
  }
  const dark =
    theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
}
