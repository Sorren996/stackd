const el = new Proxy(
  { dataset: {}, style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false } },
  { get: (t, k) => (k in t ? t[k] : () => null) }
);
globalThis.window = globalThis;
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
globalThis.document = {
  documentElement: el, body: el, head: el, visibilityState: "visible",
  addEventListener: () => {}, removeEventListener: () => {},
  getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
  createElement: () => el, createTextNode: () => ({}),
};
try {
  Object.defineProperty(globalThis, "navigator", { value: { onLine: true, userAgent: "node" }, configurable: true });
} catch { /* node supplies one */ }
globalThis.location = { search: "", href: "http://localhost/", pathname: "/", origin: "http://localhost", hash: "" };
globalThis.sessionStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
globalThis.history = { replaceState: () => {}, pushState: () => {}, state: null };
globalThis.matchMedia = () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} });
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.dispatchEvent = () => true;
globalThis.innerWidth = 390;
globalThis.innerHeight = 800;
globalThis.devicePixelRatio = 2;
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "" });
globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
globalThis.cancelAnimationFrame = () => {};
globalThis.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
globalThis.HTMLElement = class {};
globalThis.Element = class {};
globalThis.SVGElement = class {};
globalThis.SVGPathElement = class {};
globalThis.Node = class {};
globalThis.Document = class {};