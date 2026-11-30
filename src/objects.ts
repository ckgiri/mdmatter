/**
 * Sets a key on a plain object without ever touching a prototype.
 * `obj["__proto__"] = value` would replace the object's prototype, so that key
 * is defined as an ordinary own property instead. Keys such as "constructor"
 * and "prototype" are plain own properties already.
 */
export function setKey(obj: Record<string, unknown>, key: string, value: unknown): void {
  if (key === "__proto__") {
    Object.defineProperty(obj, key, { value, writable: true, enumerable: true, configurable: true });
  } else {
    obj[key] = value;
  }
}

/** True for objects made by `{}` or `Object.create(null)`. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === null || proto === Object.prototype;
}

/** Own enumerable keys of an object, including a "__proto__" own property. */
export function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}
