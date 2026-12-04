const encoder = new TextEncoder();
const decoder = new TextDecoder();

function to64(buffer) {
  return btoa(Array.from(new Uint8Array(buffer), (byte) => String.fromCharCode(byte)).join(""));
}

function from64(text) {
  return Uint8Array.from(atob(text), (character) => character.charCodeAt(0));
}

async function derive(pin, salt) {
  const seed = await crypto.subtle.importKey("raw", encoder.encode(pin), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({
    name: "PBKDF2", salt: from64(salt), iterations: 600_000, hash: "SHA-256",
  }, seed, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function seal(key, context, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({
    name: "AES-GCM", iv, additionalData: encoder.encode(context),
  }, key, encoder.encode(value));
  return { iv: to64(iv), data: to64(data) };
}

async function open(key, context, item) {
  const data = await crypto.subtle.decrypt({
    name: "AES-GCM", iv: from64(item.iv), additionalData: encoder.encode(context),
  }, key, from64(item.data));
  return decoder.decode(data);
}

export function createVault(project) {
  const namespace = "sintonia:auth:v1:" + project + ":" + location.pathname;
  const marker = namespace + ":lock";
  const storageKey = namespace + ":session";
  const read = () => JSON.parse(localStorage.getItem(namespace) ?? '{"pin":null,"items":{}}');
  const write = (record) => localStorage.setItem(namespace, JSON.stringify(record));
  const exclusive = (work) => {
    if (navigator.locks) return navigator.locks.request(namespace + ":vault", work);
    return work();
  };
  let activeKey = null;
  let saltUsed = null;
  let queue = Promise.resolve();

  function serialized(work) {
    const pending = queue.then(() => exclusive(work));
    queue = pending.catch(() => {});
    return pending;
  }

  function privateContext(record) {
    if (record.pin && (!activeKey || saltUsed !== record.pin.salt)) throw new Error("pin_locked");
    return record.pin ? activeKey : null;
  }

  return {
    marker, namespace, storageKey,
    enabled: () => Boolean(read().pin),
    locked: () => Boolean(read().pin && (!activeKey || saltUsed !== read().pin.salt)),

    storage: {
      getItem: (name) => serialized(async () => {
        const record = read();
        const key = privateContext(record);
        const item = record.items[name];
        if (item == null) return null;
        return key ? open(key, name, item) : item;
      }),
      setItem: (name, value) => serialized(async () => {
        const record = read();
        const key = privateContext(record);
        record.items[name] = key ? await seal(key, name, value) : value;
        write(record);
      }),
      removeItem: (name) => serialized(() => {
        const record = read();
        privateContext(record);
        delete record.items[name];
        write(record);
      }),
    },

    enable: (pin) => serialized(async () => {
      if (!/^\d{6}$/.test(pin)) throw new Error("pin_format");
      const record = read();
      if (record.pin) throw new Error("pin_active");
      const salt = to64(crypto.getRandomValues(new Uint8Array(16)));
      const key = await derive(pin, salt);
      const items = {};
      for (const [name, value] of Object.entries(record.items)) items[name] = await seal(key, name, value);
      write({ pin: { salt, probe: await seal(key, namespace, "sintonia"), tries: 0, waitUntil: 0 }, items });
      activeKey = key;
      saltUsed = salt;
    }),

    unlock: (pin) => serialized(async () => {
      if (!/^\d{6}$/.test(pin)) throw new Error("pin_format");
      const record = read();
      if (!record.pin) return;
      if (record.pin.waitUntil > Date.now()) throw new Error("pin_wait");
      const key = await derive(pin, record.pin.salt);
      try {
        if (await open(key, namespace, record.pin.probe) !== "sintonia") throw new Error();
      } catch {
        record.pin.tries += 1;
        if (record.pin.tries % 5 === 0) record.pin.waitUntil = Date.now() + 60_000;
        write(record);
        throw new Error(record.pin.waitUntil > Date.now() ? "pin_wait" : "pin_wrong");
      }
      record.pin.tries = 0;
      record.pin.waitUntil = 0;
      write(record);
      activeKey = key;
      saltUsed = record.pin.salt;
    }),

    disable: () => serialized(async () => {
      const record = read();
      const key = privateContext(record);
      if (!record.pin) return;
      const items = {};
      for (const [name, value] of Object.entries(record.items)) items[name] = await open(key, name, value);
      write({ pin: null, items });
      activeKey = null;
      saltUsed = null;
    }),

    forget: () => serialized(() => {
      localStorage.removeItem(namespace);
      activeKey = null;
      saltUsed = null;
    }),
  };
}
