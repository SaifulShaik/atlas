/** The workspace this page was made for. It stays the same until the page loads again, whatever the server opens meanwhile. */
export const WORKSPACE = (typeof document === 'undefined' ? null : document.querySelector<HTMLMetaElement>('meta[name="atlas-workspace"]')?.content) ?? '';

/** For addresses that cannot carry a header, such as pictures. */
export const ofWorkspace = (address: string): string => (WORKSPACE ? `${address}${address.includes('?') ? '&' : '?'}workspace=${WORKSPACE}` : address);
