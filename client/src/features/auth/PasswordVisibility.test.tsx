import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  ['/dang-nhap', 'current-password'],
  ['/dang-ky', 'new-password'],
])('reveals and masks the password on %s without submitting', async (path, autocomplete) => {
  mockApi();
  renderApp(path);
  const user = userEvent.setup();
  const password = await screen.findByLabelText('Mật khẩu');
  const submit = vi.fn();
  password.closest('form')!.addEventListener('submit', submit);

  expect(password).toHaveAttribute('type', 'password');
  await user.type(password, 'Example123');
  await user.click(screen.getByRole('button', { name: 'Hiện mật khẩu' }));
  expect(password).toHaveAttribute('type', 'text');
  expect(password).toHaveAttribute('autocomplete', autocomplete);
  expect(password).toHaveValue('Example123');

  await user.type(password, '!');
  await user.tab();
  expect(screen.getByRole('button', { name: 'Ẩn mật khẩu' })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(password).toHaveAttribute('type', 'password');
  expect(password).toHaveValue('Example123!');
  expect(submit).not.toHaveBeenCalled();
});
