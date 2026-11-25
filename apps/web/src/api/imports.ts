import type { ImportResult } from '@hort/shared';
import { api, unwrap } from './client.js';

export function importBookmarks(file: File, skipDuplicates: boolean): Promise<ImportResult> {
  return unwrap(
    api.POST('/imports', {
      // The generated type describes the binary part as a string; the serializer sends the File.
      body: { file: file as unknown as string, skipDuplicates: skipDuplicates ? 'true' : 'false' },
      bodySerializer: (body) => {
        const form = new FormData();
        form.set('file', file);
        form.set('skipDuplicates', body.skipDuplicates ?? 'true');
        return form;
      },
    }),
  );
}
