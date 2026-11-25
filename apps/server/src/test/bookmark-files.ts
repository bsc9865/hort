/** Synthetic Netscape bookmark files for import tests. */
export const SAMPLE_EXPORT = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<DL><p>
    <DT><H3>Work</H3>
    <DL><p>
        <DT><H3>Tools</H3>
        <DL><p>
            <DT><A HREF="https://tools.example/" ADD_DATE="1600000000" TAGS="dev, Daily Use" NOTES="My note">Tools</A>
            <DT><A HREF="https://shared.example/page?utm_source=x" ADD_DATE="1600000100" TAGS="shared">Shared</A>
        </DL><p>
        <DT><H3>Empty group</H3>
        <DL><p>
        </DL><p>
    </DL><p>
    <DT><H3>Private</H3>
    <DL><p>
        <DT><A HREF="https://shared.example/page" ADD_DATE="1500000000" TAGS="DEV">Shared again</A>
        <DT><A HREF="https://icon.example/" ICON="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==">With icon</A>
        <DT><A HREF="javascript:void(0)">Bookmarklet</A>
    </DL><p>
</DL><p>`;

/** `count` bookmarks spread over 20 folders × 10 groups, with tags. */
export function largeExport(count: number): string {
  const parts = ['<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<DL><p>'];
  const perGroup = Math.ceil(count / 200);
  let n = 0;
  for (let f = 0; f < 20 && n < count; f++) {
    parts.push(`<DT><H3>Folder ${String(f)}</H3><DL><p>`);
    for (let g = 0; g < 10 && n < count; g++) {
      parts.push(`<DT><H3>Group ${String(g)}</H3><DL><p>`);
      for (let i = 0; i < perGroup && n < count; i++, n++) {
        parts.push(
          `<DT><A HREF="https://site${String(n)}.example/path/${String(n)}" ADD_DATE="${String(1500000000 + n)}" TAGS="tag${String(n % 50)}, topic ${String(n % 7)}">Bookmark ${String(n)}</A>`,
        );
      }
      parts.push('</DL><p>');
    }
    parts.push('</DL><p>');
  }
  parts.push('</DL><p>');
  return parts.join('\n');
}
