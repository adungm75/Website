// The end-to-end tests write data, so they run their own API and web server on their own
// ports against their own database; a development instance on 3000/5173 is left alone.
export const WEB_PORT = 5174;
export const API_PORT = 3100;
export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const API_URL = `http://127.0.0.1:${API_PORT}`;
export const DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? 'mysql://app:app@localhost:3306/thi_trac_nghiem_e2e';
