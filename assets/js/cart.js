/* ===== Carrinho da requisição — porta o useCartStore do React ==============
   A requisição em digitação: fica persistida ("pr-cart") para o comprador
   montar a lista em várias sessões antes de enviar para aprovação. */
(function (global) {
  const STORAGE_KEY = 'pr-cart';

  function defaultNeededBy() {
    const d = new Date();
    d.setHours(9, 0, 0, 0);
    d.setDate(d.getDate() + 21);
    return d.toISOString().slice(0, 10);
  }

  const DEFAULTS = () => ({
    lines: [],
    costCenterId: 1,
    neededBy: defaultNeededBy(),
    justification: '',
  });

  let state = DEFAULTS();
  const listeners = new Set();

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        state = Object.assign(DEFAULTS(), {
          lines: Array.isArray(p.lines) ? p.lines : [],
          costCenterId: p.costCenterId || 1,
          neededBy: p.neededBy || defaultNeededBy(),
          justification: p.justification || '',
        });
      }
    } catch (_) {}
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  function set(patch) {
    state = Object.assign({}, state, patch);
    persist();
    Array.from(listeners).forEach((cb) => cb(state));
  }

  function get() {
    return state;
  }

  function subscribe(cb) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  }

  function add(itemId, qty) {
    qty = qty || 1;
    const found = state.lines.find((l) => l.itemId === itemId);
    if (found) {
      set({ lines: state.lines.map((l) => (l.itemId === itemId ? Object.assign({}, l, { qty: l.qty + qty }) : l)) });
      return;
    }
    set({ lines: state.lines.concat([{ itemId, qty, note: '' }]) });
  }

  function setQty(itemId, qty) {
    if (qty <= 0) {
      remove(itemId);
      return;
    }
    set({ lines: state.lines.map((l) => (l.itemId === itemId ? Object.assign({}, l, { qty }) : l)) });
  }

  function setNote(itemId, note) {
    set({ lines: state.lines.map((l) => (l.itemId === itemId ? Object.assign({}, l, { note }) : l)) });
  }

  function remove(itemId) {
    set({ lines: state.lines.filter((l) => l.itemId !== itemId) });
  }

  function clear() {
    set({ lines: [], justification: '', neededBy: defaultNeededBy() });
  }

  function setCostCenter(id) {
    set({ costCenterId: id });
  }
  function setNeededBy(iso) {
    set({ neededBy: iso });
  }
  function setJustification(text) {
    set({ justification: text });
  }
  function count() {
    return state.lines.length;
  }
  function qtyOf(itemId) {
    const l = state.lines.find((l) => l.itemId === itemId);
    return l ? l.qty : 0;
  }

  load();

  global.Cart = {
    get,
    subscribe,
    add,
    setQty,
    setNote,
    remove,
    clear,
    setCostCenter,
    setNeededBy,
    setJustification,
    count,
    qtyOf,
  };
})(window);
