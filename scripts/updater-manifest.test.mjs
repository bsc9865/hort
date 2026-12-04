import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildManifest, signedFiles } from './updater-manifest.mjs';

const files = [
  { name: 'Hort.app.tar.gz', signature: 'mac-sig\n' },
  { name: 'Hort_1.2.0_x64-setup.exe', signature: 'nsis-sig' },
  { name: 'Hort_1.2.0_x64_en-US.msi', signature: 'msi-sig' },
  { name: 'Hort_1.2.0_amd64.AppImage', signature: 'appimage-sig' },
  { name: 'Hort_1.2.0_amd64.deb', signature: 'deb-sig' },
];
const input = {
  files,
  version: '1.2.0',
  notes: '### Added\n\n- Things\n',
  pubDate: '2026-12-05T10:00:00.000Z',
};

describe('buildManifest', () => {
  it('maps every package to the updater targets that use it', () => {
    const manifest = buildManifest(input);
    expect(manifest.version).toBe('1.2.0');
    expect(manifest.notes).toBe('### Added\n\n- Things');
    expect(manifest.pub_date).toBe('2026-12-05T10:00:00.000Z');
    const url = (name) => `https://github.com/bsc9865/hort/releases/download/v1.2.0/${name}`;
    expect(manifest.platforms['darwin-aarch64']).toEqual({
      signature: 'mac-sig',
      url: url('Hort.app.tar.gz'),
    });
    expect(manifest.platforms['darwin-x86_64']).toEqual(manifest.platforms['darwin-aarch64']);
    expect(manifest.platforms['windows-x86_64'].url).toBe(url('Hort_1.2.0_x64-setup.exe'));
    expect(manifest.platforms['windows-x86_64-msi'].signature).toBe('msi-sig');
    expect(manifest.platforms['linux-x86_64'].url).toBe(url('Hort_1.2.0_amd64.AppImage'));
    expect(manifest.platforms['linux-x86_64-deb'].signature).toBe('deb-sig');
  });

  it('refuses a release that leaves a platform without updates', () => {
    expect(() =>
      buildManifest({ ...input, files: files.filter((f) => !f.name.endsWith('.exe')) }),
    ).toThrow('No signed package for windows-x86_64');
  });

  it('refuses two packages for the same target', () => {
    expect(() =>
      buildManifest({ ...input, files: [...files, { name: 'Other.AppImage', signature: 'x' }] }),
    ).toThrow('Two packages for linux-x86_64');
  });
});

describe('signedFiles', () => {
  it('finds the packages that have a signature, in subfolders too', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hort-manifest-'));
    mkdirSync(join(dir, 'nsis'));
    writeFileSync(join(dir, 'nsis', 'Hort_1.2.0_x64-setup.exe'), 'exe');
    writeFileSync(join(dir, 'nsis', 'Hort_1.2.0_x64-setup.exe.sig'), 'sig');
    writeFileSync(join(dir, 'Hort_1.2.0_universal.dmg'), 'dmg');
    expect(signedFiles(dir)).toEqual([{ name: 'Hort_1.2.0_x64-setup.exe', signature: 'sig' }]);
  });
});
