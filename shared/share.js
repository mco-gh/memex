// Sharing an article: its title and link only, never your tags or note.

/**
 * Opens the device's share menu, or copies the link where there isn't one. Call it from a
 * click: browsers allow neither otherwise.
 * Resolves to 'shared', 'cancelled', 'copied' or 'failed'.
 */
export async function shareLink({ title, url }) {
  if (navigator.share) {
    try {
      await navigator.share(title && title !== url ? { title, url } : { url });
      return 'shared';
    } catch (e) {
      // You closed the menu, or it's still open from an earlier click.
      if (e.name === 'AbortError' || e.name === 'InvalidStateError') return 'cancelled';
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'failed';
  }
}
