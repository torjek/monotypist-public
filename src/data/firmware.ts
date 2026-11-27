// The ready-made firmware files. The firmware repository's release workflow (zmk_2025,
// .github/workflows/release.yml) attaches them to every release under these names, so the links to
// "latest" always give the newest release. They work once the first release exists (a "v*" tag).
export const releaseBase = 'https://github.com/torjek/zmk_2025/releases/latest/download/';

export const firmware = [
  { name: 'English', file: 'monotypist-left-en.uf2' },
  { name: 'Danish/Norwegian', file: 'monotypist-left-da.uf2' },
  { name: 'Hungarian', file: 'monotypist-left-hu.uf2' },
];

export const settingsReset = { name: 'Settings reset', file: 'settings-reset.uf2' };
