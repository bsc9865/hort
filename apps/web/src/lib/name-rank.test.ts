import { describe, expect, it } from 'vitest';
import { rankByName } from './name-rank.js';

const item = (title: string, url: string) => ({ title, url });

describe('rankByName', () => {
  it('puts names that start with the typed letters first, then titles, then addresses', () => {
    const found = [
      item('Wetter und Unwetter', 'https://www.wetter.com/'),
      item('Chefkoch', 'https://www.chefkoch.de/tagesrezept'),
      item('Nachrichten', 'https://www.tagesschau.de/'),
      item('Die Tagesschau', 'https://www.tagesschau.de/inland'),
      item('Feiertagestabelle', 'https://example.org/'),
    ];
    expect(rankByName(found, 'tages').map((bookmark) => bookmark.title)).toEqual([
      'Die Tagesschau',
      'Feiertagestabelle',
      'Nachrichten',
      // Neither name nor address: the search's own order.
      'Wetter und Unwetter',
      'Chefkoch',
    ]);
  });

  it('needs every typed word and keeps the order of the search otherwise', () => {
    const found = [
      item('Rezepte Italien', 'https://a.example/'),
      item('Italien', 'https://b.example/'),
    ];
    expect(rankByName(found, 'ital rez').map((bookmark) => bookmark.title)).toEqual([
      'Rezepte Italien',
      'Italien',
    ]);
    expect(rankByName(found, '  ')).toEqual(found);
  });
});
