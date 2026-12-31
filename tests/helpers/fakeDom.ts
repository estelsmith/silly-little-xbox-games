import { vi } from "vitest";

type FakeListener = (event: Record<string, unknown>) => void;

class FakeEventTarget {
  readonly listeners = new Map<string, FakeListener[]>();

  addEventListener(type: string, listener: FakeListener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: FakeListener): void {
    const list = this.listeners.get(type);
    const index = list?.indexOf(listener) ?? -1;
    if (index >= 0) {
      list?.splice(index, 1);
    }
  }

  /** Calls this node's own listeners (no bubbling). Reports whether one prevented the default. */
  dispatch(type: string, extra: Record<string, unknown> = {}): { prevented: boolean } {
    let prevented = false;
    const event = {
      type,
      target: this,
      stopPropagation: () => {},
      preventDefault: () => {
        prevented = true;
      },
      ...extra,
    };
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener(event);
    }
    return { prevented };
  }
}

class FakeClassList {
  private readonly names = new Set<string>();

  setFromString(value: string): void {
    this.names.clear();
    this.add(...value.split(/\s+/).filter(Boolean));
  }

  toString(): string {
    return [...this.names].join(" ");
  }

  contains(name: string): boolean {
    return this.names.has(name);
  }

  add(...names: string[]): void {
    for (const name of names) {
      this.names.add(name);
    }
  }

  remove(...names: string[]): void {
    for (const name of names) {
      this.names.delete(name);
    }
  }

  toggle(name: string, force?: boolean): boolean {
    const next = force ?? !this.names.has(name);
    if (next) {
      this.names.add(name);
    } else {
      this.names.delete(name);
    }
    return next;
  }
}

export class FakeElement extends FakeEventTarget {
  readonly tagName: string;
  readonly ownerDocument: FakeDocument;
  readonly dataset: Record<string, string | undefined> = {};
  readonly style: Record<string, string> = {};
  readonly classList = new FakeClassList();
  readonly attributes = new Map<string, string>();
  readonly children: FakeElement[] = [];
  readonly scrollIntoView = vi.fn();
  readonly focus = vi.fn();
  readonly blur = vi.fn();
  requestPointerLock = vi.fn<() => unknown>();
  parentNode: FakeElement | null = null;
  clientWidth = 1280;
  clientHeight = 720;
  scrollTop = 0;
  scrollHeight = 0;
  width = 0;
  height = 0;
  id = "";
  type = "";
  value = "";
  min = "";
  max = "";
  step = "";
  checked = false;
  tabIndex = 0;
  src = "";
  alt = "";
  title = "";
  draggable = false;
  disabled = false;
  /** Number of `textContent` writes, for asserting that a HUD skips unchanged values. */
  textMutations = 0;
  /** Number of `setAttribute` calls. */
  attrMutations = 0;
  private text = "";

  constructor(tagName: string, ownerDocument: FakeDocument) {
    super();
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
  }

  get className(): string {
    return this.classList.toString();
  }

  set className(value: string) {
    this.classList.setFromString(value);
  }

  /** Text set directly on this element, without its children's. */
  get ownText(): string {
    return this.text;
  }

  get textContent(): string {
    return this.text + this.children.map((child) => child.textContent).join("");
  }

  set textContent(value: string) {
    this.replaceChildren();
    this.text = value;
    this.textMutations += 1;
  }

  setAttribute(name: string, value: string): void {
    this.attrMutations += 1;
    this.attributes.set(name, value);
    if (name === "class") {
      this.className = value;
    } else if (name.startsWith("data-")) {
      const key = name.slice(5).replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
      this.dataset[key] = value;
    }
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  appendChild<T extends FakeElement>(child: T): T {
    child.remove();
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  replaceChildren(...next: FakeElement[]): void {
    for (const child of this.children) {
      child.parentNode = null;
    }
    this.children.length = 0;
    this.text = "";
    for (const child of next) {
      this.appendChild(child);
    }
  }

  remove(): void {
    const index = this.parentNode?.children.indexOf(this) ?? -1;
    if (index >= 0) {
      this.parentNode?.children.splice(index, 1);
    }
    this.parentNode = null;
  }

  contains(node: FakeElement | null): boolean {
    return node !== null && this.findOne((element) => element === node) !== null;
  }

  getContext(): null {
    return null;
  }

  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight };
  }

  /** A full primary-button press: pointerdown, pointerup, then click. */
  clickPrimary(): void {
    this.dispatch("pointerdown", { button: 0 });
    this.dispatch("pointerup", { button: 0 });
    this.dispatch("click", { button: 0 });
  }

  /** This element and its descendants that match, in document order. */
  findAll(predicate: (element: FakeElement) => boolean): FakeElement[] {
    const found = predicate(this) ? [this as FakeElement] : [];
    for (const child of this.children) {
      found.push(...child.findAll(predicate));
    }
    return found;
  }

  findOne(predicate: (element: FakeElement) => boolean): FakeElement | null {
    return this.findAll(predicate)[0] ?? null;
  }

  /** Like `findOne`, but throws when nothing matches. */
  getOne(predicate: (element: FakeElement) => boolean): FakeElement {
    const found = this.findOne(predicate);
    if (!found) {
      throw new Error("No element in the fake DOM matched the predicate");
    }
    return found;
  }
}

export class FakeDocument extends FakeEventTarget {
  readonly head: FakeElement;
  readonly body: FakeElement;
  /** Elements created through `createElement` / `createElementNS`. */
  createElementCount = 0;
  pointerLockElement: unknown = null;
  hidden = false;
  readonly exitPointerLock = vi.fn(() => {
    this.pointerLockElement = null;
  });

  constructor() {
    super();
    this.head = new FakeElement("head", this);
    this.body = new FakeElement("body", this);
  }

  createElement(tagName: string): FakeElement {
    this.createElementCount += 1;
    return new FakeElement(tagName, this);
  }

  createElementNS(_namespace: string, tagName: string): FakeElement {
    return this.createElement(tagName);
  }

  createTextNode(text: string): FakeElement {
    const node = new FakeElement("#text", this);
    node.textContent = text;
    return node;
  }
}

export interface FakeDomHarness {
  readonly doc: FakeDocument;
  /** The game's mount container, typed for production code. */
  readonly container: HTMLElement;
  /** The same container, typed for assertions. */
  readonly rawContainer: FakeElement;
  /** Puts back whatever `document` was before. Call from `afterEach`. */
  restore(): void;
}

/** Installs a `FakeDocument` as the global `document` with a 1280x720 container in its body. */
export function installFakeDom(): FakeDomHarness {
  const original = Object.getOwnPropertyDescriptor(globalThis, "document");
  const doc = new FakeDocument();
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    writable: true,
    value: doc,
  });
  const rawContainer = doc.body.appendChild(doc.createElement("div"));
  return {
    doc,
    container: rawContainer as unknown as HTMLElement,
    rawContainer,
    restore() {
      if (original) {
        Object.defineProperty(globalThis, "document", original);
      } else {
        Reflect.deleteProperty(globalThis, "document");
      }
    },
  };
}
