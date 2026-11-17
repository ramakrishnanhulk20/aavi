// Tests must pass deps.fetch. Any call to the real fetch is a bug in the test.
globalThis.fetch = (() => {
  throw new Error("live network call in test");
}) as typeof fetch;
