// The ready-made firmware files. The firmware repository's release workflow (zmk_2025,
// .github/workflows/release.yml) attaches them to every release under these names, so the links to
// "latest" always give the newest release. They work once the first release exists (a "v*" tag).
// One file serves every language: it starts in English, and the layout editor (/editor/) writes the
// owner's language onto the keyboard.
export const releaseBase = 'https://github.com/torjek/zmk_2025/releases/latest/download/';

export const firmware = { name: 'MonoTypist', file: 'monotypist-left.uf2' };

export const settingsReset = { name: 'Settings reset', file: 'settings-reset.uf2' };
