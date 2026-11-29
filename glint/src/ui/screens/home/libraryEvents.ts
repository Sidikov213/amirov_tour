/**
 * Same-tab "the project list changed" signal for writes the library cannot see coming, such as a
 * recording that finishes saving in the background after the user has already left the recorder.
 */
const EVENT = 'glint:library-changed';

export function notifyLibraryChanged(): void {
  window.dispatchEvent(new Event(EVENT));
}

export function onLibraryChanged(cb: () => void): () => void {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}
