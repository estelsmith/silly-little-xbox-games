import { vi } from "vitest";

export function installCanvasMock(): () => void {
  const originalDocument = globalThis.document;
  const noop = (): void => {};
  const fakeCtx = new Proxy<Record<string, unknown>>(
    {},
    {
      get: (_target, prop) => {
        if (prop === "measureText") {
          return () => ({
            width: 100,
            actualBoundingBoxAscent: 12,
            actualBoundingBoxDescent: 4,
          });
        }
        return noop;
      },
    },
  );
  const fakeCanvas = (): HTMLCanvasElement =>
    ({
      width: 0,
      height: 0,
      style: {},
      dataset: {},
      setAttribute: vi.fn(),
      getAttribute: vi.fn(),
      getContext: () => fakeCtx,
    }) as unknown as HTMLCanvasElement;

  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { createElement: () => fakeCanvas() },
  });

  return () => {
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: originalDocument,
    });
  };
}
