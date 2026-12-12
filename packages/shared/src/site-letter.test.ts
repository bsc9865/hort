import { describe, expect, it } from 'vitest';
import { siteLetter } from './site-letter.js';

describe('siteLetter', () => {
  it('takes the name of the site, not a subdomain', () => {
    expect(siteLetter('https://dict.leo.org/x')).toBe('L');
    expect(siteLetter('https://de.wikipedia.org/')).toBe('W');
    expect(siteLetter('https://www.bbc.co.uk/news')).toBe('B');
    expect(siteLetter('https://github.com/')).toBe('G');
    expect(siteLetter('http://localhost:3000/')).toBe('L');
  });

  it('takes the title for an IP address, which has no name', () => {
    expect(siteLetter('http://192.168.1.5/', 'Synology NAS')).toBe('S');
    expect(siteLetter('http://[::1]:8123/', '„home assistant“')).toBe('H');
    expect(siteLetter('http://10.0.0.1/')).toBe('#');
    expect(siteLetter('http://10.0.0.1/', '')).toBe('#');
  });
});
