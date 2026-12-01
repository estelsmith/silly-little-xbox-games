export interface FullscreenTarget {
  requestFullscreen?: () => Promise<void>;
}

export interface FullscreenDocument {
  readonly fullscreenElement: Element | null;
  readonly documentElement: FullscreenTarget;
}

export async function requestAppFullscreen(
  doc: FullscreenDocument | null = typeof document !== "undefined" ? document : null,
): Promise<boolean> {
  if (!doc) {
    return false;
  }

  if (doc.fullscreenElement !== null) {
    return true;
  }

  const requestFn = doc.documentElement.requestFullscreen;
  if (typeof requestFn !== "function") {
    return false;
  }

  try {
    await requestFn.call(doc.documentElement);
    return true;
  } catch {
    return false;
  }
}
