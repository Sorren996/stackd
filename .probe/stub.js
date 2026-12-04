const chain = () => {
  const p = Promise.resolve({ data: null });
  return p;
};
export const base44 = {
  entities: new Proxy({}, { get: () => new Proxy({}, { get: () => () => chain() }) }),
  functions: { invoke: () => chain() },
  auth: { me: () => Promise.resolve({ id: "u1" }) },
  analytics: { track: () => {} },
};
export default base44;