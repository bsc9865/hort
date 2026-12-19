import { describe, expect, it } from 'vitest';
import { resolveGuideLink } from './GuideContent.js';

const here = { doc: 'user', lang: 'de' } as const;

describe('resolveGuideLink', () => {
  it('keeps links between the guides inside the app', () => {
    expect(resolveGuideLink('#3-das-cockpit', here, false)).toEqual({
      help: { doc: 'user', lang: 'de', section: '3-das-cockpit' },
    });
    expect(resolveGuideLink('user-guide.md#filter', here, false)).toEqual({
      help: { doc: 'user', lang: 'en', section: 'filter' },
    });
    expect(resolveGuideLink('admin-guide.de.md', here, true)).toEqual({
      help: { doc: 'admin', lang: 'de' },
    });
    expect(resolveGuideLink('#8-regeln-automatisch-aufr%C3%A4umen', here, false)).toEqual({
      help: { doc: 'user', lang: 'de', section: '8-regeln-automatisch-aufräumen' },
    });
  });

  it('opens other documents on GitHub, and the admin guide there for everyone else', () => {
    const opds = resolveGuideLink('opds.md', here, false);
    expect(opds && 'url' in opds ? opds.url : '').toMatch(
      /^https:\/\/github\.com\/bsc9865\/hort\/blob\/v\d+\.\d+\.\d+\/docs\/opds\.md$/,
    );
    const admin = resolveGuideLink('admin-guide.md', here, false);
    expect(admin && 'url' in admin ? admin.url : '').toContain('/docs/admin-guide.md');
  });

  it('passes web addresses through and refuses everything else', () => {
    expect(resolveGuideLink('https://floccus.org', here, false)).toEqual({
      url: 'https://floccus.org',
    });
    expect(resolveGuideLink('javascript:alert(1)', here, false)).toBeNull();
    expect(resolveGuideLink('../../etc/passwd', here, false)).toBeNull();
  });
});
