/** Popup size of the save page opened by the bookmarklet. */
const POPUP_FEATURES = 'width=560,height=760';

/**
 * The bookmarklet: opens /save of this Hort instance with the current page's address and title
 * in a popup, or in the same tab when popups are blocked. No percent signs or other characters
 * that browsers decode in javascript: URLs.
 */
export function bookmarkletCode(origin: string): string {
  const target = JSON.stringify(`${origin}/save`);
  return (
    `javascript:(()=>{const u=${target}+'?url='+encodeURIComponent(location.href)` +
    `+'&title='+encodeURIComponent(document.title);` +
    `if(!window.open(u,'hort-save','${POPUP_FEATURES}'))location.href=u})()`
  );
}
