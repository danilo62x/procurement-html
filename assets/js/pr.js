/* ===== Store de compras — porta o useProcureStore do React. Chave "pr-data" ===
   Requisições, cotações, propostas, pedidos, fornecedores e o CRUD sobre eles,
   mais as regras que não podem ser burladas:

   - alçada: só o nível da vez assina; sem cobrir o valor, sobe um degrau;
   - fornecedor suspenso não é convidado nem manda proposta;
   - escolher quem não é o mais barato exige justificativa;
   - recebimento parcial nunca passa do saldo em aberto;
   - pedido só "recebido" quando todas as linhas fecham a quantidade.

   As ações que podem ser recusadas devolvem `{ ok:false, reason, ... }` com o
   que a tela precisa para montar a mensagem certa. Expõe subscribe(cb) para
   as páginas reagirem a cada mutação. */
(function (global) {
  const Data = global.Data;
  const Q = global.Query;
  const STORAGE_KEY = 'pr-data';

  const nextId = (rows) => (rows.length ? Math.max.apply(null, rows.map((r) => r.id)) + 1 : 1);

  function seed() {
    return {
      requests: Data.REQUESTS.map((r) => Object.assign({}, r, {
        lines: r.lines.map((l) => Object.assign({}, l)),
        approvals: r.approvals.map((a) => Object.assign({}, a)),
      })),
      quotes: Data.QUOTES.map((q) => Object.assign({}, q, {
        lines: q.lines.map((l) => Object.assign({}, l)),
        supplierIds: q.supplierIds.slice(),
        requestIds: q.requestIds.slice(),
        bids: q.bids.map((b) => Object.assign({}, b)),
      })),
      orders: Data.ORDERS.map((o) => Object.assign({}, o, {
        lines: o.lines.map((l) => Object.assign({}, l)),
        receipts: o.receipts.map((r) => Object.assign({}, r)),
      })),
      suppliers: Data.SUPPLIERS.map((s) => Object.assign({}, s, {
        categories: s.categories.slice(),
        contact: Object.assign({}, s.contact),
        docs: s.docs.map((d) => Object.assign({}, d)),
        seeds: s.seeds.slice(),
      })),
      members: Data.MEMBERS.map((m) => Object.assign({}, m)),
      items: Data.ITEMS.map((i) => Object.assign({}, i)),
      costCenters: Data.COST_CENTERS.map((c) => Object.assign({}, c)),
      categories: Data.CATEGORIES.map((c) => Object.assign({}, c)),
      company: Object.assign({}, Data.COMPANY),
      actingMemberId: Data.CURRENT_MEMBER_ID,
    };
  }

  let state = seed();
  const listeners = new Set();

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        state = {
          requests: p.requests || state.requests,
          quotes: p.quotes || state.quotes,
          orders: p.orders || state.orders,
          suppliers: p.suppliers || state.suppliers,
          members: p.members || state.members,
          items: p.items || state.items,
          costCenters: p.costCenters || state.costCenters,
          categories: p.categories || state.categories,
          company: p.company || state.company,
          actingMemberId: p.actingMemberId || state.actingMemberId,
        };
      }
    } catch (_) {}
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  function emit() {
    persist();
    Array.from(listeners).forEach((cb) => cb(state));
  }

  function set(patch) {
    state = Object.assign({}, state, patch);
    emit();
  }

  function get() {
    return state;
  }

  function subscribe(cb) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  }

  // ---- Requisições ----------------------------------------------------

  function addRequest(data) {
    const list = state.requests;
    const id = nextId(list);
    const req = {
      id,
      code: `RC-2026-${String(id).padStart(4, '0')}`,
      requesterId: data.requesterId,
      costCenterId: data.costCenterId,
      createdAt: new Date().toISOString(),
      neededBy: data.neededBy,
      justification: data.justification,
      lines: data.lines.map((l) => Object.assign({}, l)),
      status: data.submit ? 'aguardando-aprovacao' : 'rascunho',
      approvals: [],
    };
    set({ requests: [req].concat(list) });
    return req;
  }

  function updateRequest(id, patch) {
    set({ requests: state.requests.map((r) => (r.id === id ? Object.assign({}, r, patch) : r)) });
  }

  function removeRequest(id) {
    set({ requests: state.requests.filter((r) => r.id !== id) });
  }

  function submitRequest(id) {
    const req = Q.requestById(state.requests, id);
    if (!req) return { ok: false, reason: 'notFound' };
    if (req.status !== 'rascunho') return { ok: false, reason: 'estado' };
    if (!req.lines.length) return { ok: false, reason: 'vazio' };
    updateRequest(id, { status: 'aguardando-aprovacao' });
    return { ok: true, id };
  }

  /**
   * Assina em nome de um membro. Só o nível da vez assina; se o teto dele não
   * cobre o valor, a requisição sobe para o próximo nível em vez de ficar
   * aprovada.
   */
  function approveRequest(id, memberId, note) {
    const req = Q.requestById(state.requests, id);
    if (!req) return { ok: false, reason: 'notFound' };
    if (req.status !== 'aguardando-aprovacao') return { ok: false, reason: 'estado' };

    const member = state.members.find((m) => m.id === memberId);
    if (!member) return { ok: false, reason: 'notFound' };

    const before = Q.approvalState(req, state.members, state.items);
    if (before.nextRole !== member.role) {
      return { ok: false, reason: 'alcada', role: before.nextRole };
    }

    const approvals = req.approvals.concat([{ memberId, at: new Date().toISOString(), ok: true, note }]);
    const after = Q.approvalState(Object.assign({}, req, { approvals }), state.members, state.items);
    const status = after.done ? 'aprovada' : 'aguardando-aprovacao';
    set({ requests: state.requests.map((r) => (r.id === id ? Object.assign({}, r, { approvals, status }) : r)) });
    return { ok: true, id };
  }

  function rejectRequest(id, memberId, note) {
    const req = Q.requestById(state.requests, id);
    if (!req) return { ok: false, reason: 'notFound' };
    if (req.status !== 'aguardando-aprovacao') return { ok: false, reason: 'estado' };

    const member = state.members.find((m) => m.id === memberId);
    if (!member) return { ok: false, reason: 'notFound' };

    const before = Q.approvalState(req, state.members, state.items);
    if (before.nextRole !== member.role) {
      return { ok: false, reason: 'alcada', role: before.nextRole };
    }

    const approvals = req.approvals.concat([{ memberId, at: new Date().toISOString(), ok: false, note }]);
    set({
      requests: state.requests.map((r) => (r.id === id ? Object.assign({}, r, { approvals, status: 'recusada' }) : r)),
    });
    return { ok: true, id };
  }

  // ---- Cotações ---------------------------------------------------------

  function openQuote(data) {
    if (!data.requestIds.length) return { ok: false, reason: 'vazio' };

    const requests = data.requestIds.map((id) => Q.requestById(state.requests, id)).filter(Boolean);
    if (!requests.length) return { ok: false, reason: 'notFound' };
    if (requests.some((r) => r.status !== 'aprovada')) return { ok: false, reason: 'estado' };

    const suspended = data.supplierIds
      .map((id) => Q.supplierById(state.suppliers, id))
      .find((s) => s && s.status === 'suspenso');
    if (suspended) return { ok: false, reason: 'suspenso', supplier: suspended.name };

    const id = nextId(state.quotes);
    const now = new Date();
    const closes = new Date(now);
    closes.setDate(closes.getDate() + Math.max(1, data.days));

    // Uma linha por item, somando quantidades repetidas entre requisições.
    const merged = new Map();
    requests.forEach((r) => r.lines.forEach((l) => merged.set(l.itemId, (merged.get(l.itemId) || 0) + l.qty)));

    const quote = {
      id,
      code: `CT-2026-${String(id).padStart(4, '0')}`,
      slug: `${Q.slugify(data.title) || 'cotacao'}-${id}`,
      title: data.title,
      categoryId: data.categoryId,
      requestIds: data.requestIds.slice(),
      lines: Array.from(merged.entries()).map((e) => ({ itemId: e[0], qty: e[1] })),
      supplierIds: data.supplierIds.slice(),
      bids: [],
      openedAt: now.toISOString(),
      closesAt: closes.toISOString(),
      status: 'aberta',
      winnerId: null,
      winnerNote: '',
      publicCall: true,
    };

    set({
      quotes: [quote].concat(state.quotes),
      requests: state.requests.map((r) => (data.requestIds.indexOf(r.id) !== -1 ? Object.assign({}, r, { status: 'em-cotacao' }) : r)),
    });
    return { ok: true, id, slug: quote.slug };
  }

  function inviteSupplier(quoteId, supplierId) {
    const quote = Q.quoteById(state.quotes, quoteId);
    const supplier = Q.supplierById(state.suppliers, supplierId);
    if (!quote || !supplier) return { ok: false, reason: 'notFound' };
    if (quote.status !== 'aberta') return { ok: false, reason: 'estado' };

    const block = Q.inviteBlock(supplier, quote);
    if (block) return { ok: false, reason: block, supplier: supplier.name };

    set({
      quotes: state.quotes.map((q) => (q.id === quoteId ? Object.assign({}, q, { supplierIds: q.supplierIds.concat([supplierId]) }) : q)),
    });
    return { ok: true, id: quoteId };
  }

  function uninviteSupplier(quoteId, supplierId) {
    set({
      quotes: state.quotes.map((q) =>
        q.id === quoteId
          ? Object.assign({}, q, {
              supplierIds: q.supplierIds.filter((id) => id !== supplierId),
              bids: q.bids.filter((b) => b.supplierId !== supplierId),
            })
          : q
      ),
    });
  }

  /** Proposta pelo portal do fornecedor — entra na cotação e no mapa. */
  function submitBid(quoteId, data) {
    const quote = Q.quoteById(state.quotes, quoteId);
    const supplier = Q.supplierById(state.suppliers, data.supplierId);
    if (!quote || !supplier) return { ok: false, reason: 'notFound' };
    if (quote.status !== 'aberta') return { ok: false, reason: 'estado' };
    if (supplier.status === 'suspenso') return { ok: false, reason: 'suspenso', supplier: supplier.name };

    const priced = data.prices.filter((p) => p.unitPrice > 0);
    if (!priced.length) return { ok: false, reason: 'vazio' };

    const at = new Date().toISOString();
    const fresh = priced.map((p) => ({
      supplierId: data.supplierId,
      itemId: p.itemId,
      unitPrice: Math.round(p.unitPrice * 100) / 100,
      leadDays: data.leadDays,
      terms: data.terms,
      at,
    }));

    set({
      quotes: state.quotes.map((q) =>
        q.id === quoteId
          ? Object.assign({}, q, {
              // Uma proposta nova substitui a anterior do mesmo fornecedor.
              bids: q.bids.filter((b) => b.supplierId !== data.supplierId).concat(fresh),
              supplierIds: q.supplierIds.indexOf(data.supplierId) !== -1 ? q.supplierIds : q.supplierIds.concat([data.supplierId]),
            })
          : q
      ),
    });
    return { ok: true, id: quoteId };
  }

  /**
   * Escolher o vencedor. A justificativa só é cobrada quando o escolhido não
   * é o de menor total entre as propostas completas.
   */
  function chooseWinner(quoteId, supplierId, note) {
    const quote = Q.quoteById(state.quotes, quoteId);
    if (!quote) return { ok: false, reason: 'notFound' };
    if (quote.status === 'cancelada') return { ok: false, reason: 'estado' };

    const map = Q.comparisonMap(quote);
    const column = map.columns.find((c) => c.supplierId === supplierId);
    if (!column || column.covered === 0) return { ok: false, reason: 'semProposta' };

    const cheapest = map.cheapestSupplierId;
    const isCheapest = cheapest !== null && cheapest === supplierId;
    if (!isCheapest && !note.trim()) {
      return { ok: false, reason: 'justificativa', cheapestId: cheapest };
    }

    set({
      quotes: state.quotes.map((q) =>
        q.id === quoteId ? Object.assign({}, q, { winnerId: supplierId, winnerNote: note.trim(), status: 'encerrada' }) : q
      ),
    });
    return { ok: true, id: quoteId };
  }

  function cancelQuote(quoteId) {
    const quote = Q.quoteById(state.quotes, quoteId);
    if (!quote) return { ok: false, reason: 'notFound' };
    set({
      quotes: state.quotes.map((q) => (q.id === quoteId ? Object.assign({}, q, { status: 'cancelada' }) : q)),
      requests: state.requests.map((r) =>
        quote.requestIds.indexOf(r.id) !== -1 && r.status === 'em-cotacao' ? Object.assign({}, r, { status: 'aprovada' }) : r
      ),
    });
    return { ok: true, id: quoteId };
  }

  // ---- Pedidos ------------------------------------------------------------

  function issueOrder(quoteId) {
    const quote = Q.quoteById(state.quotes, quoteId);
    if (!quote) return { ok: false, reason: 'notFound' };
    if (quote.winnerId === null) return { ok: false, reason: 'semProposta' };

    const winner = quote.winnerId;
    const lines = quote.lines
      .map((l) => {
        const bid = quote.bids.find((b) => b.supplierId === winner && b.itemId === l.itemId);
        return bid ? { itemId: l.itemId, qty: l.qty, unitPrice: bid.unitPrice } : null;
      })
      .filter((l) => l !== null);
    if (!lines.length) return { ok: false, reason: 'semProposta' };

    const lead = Math.max.apply(null, quote.bids.filter((b) => b.supplierId === winner).map((b) => b.leadDays));
    const id = nextId(state.orders);
    const issuedAt = new Date();
    const dueAt = new Date(issuedAt);
    dueAt.setDate(dueAt.getDate() + lead);

    const order = {
      id,
      code: `PC-2026-${String(id).padStart(4, '0')}`,
      quoteId,
      supplierId: winner,
      lines,
      issuedAt: issuedAt.toISOString(),
      dueAt: dueAt.toISOString(),
      status: 'emitido',
      receipts: [],
      rating: null,
    };

    set({
      orders: [order].concat(state.orders),
      requests: state.requests.map((r) => (quote.requestIds.indexOf(r.id) !== -1 ? Object.assign({}, r, { status: 'atendida' }) : r)),
    });
    return { ok: true, id };
  }

  /** Recebimento parcial: soma nos `receipts` e recusa acima do saldo. */
  function receiveOrder(orderId, entries) {
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) return { ok: false, reason: 'notFound' };
    if (order.status === 'cancelado') return { ok: false, reason: 'estado' };

    const wanted = entries.filter((e) => e.qty > 0);
    if (!wanted.length) return { ok: false, reason: 'vazio' };

    const progress = Q.orderProgress(order);
    for (let i = 0; i < wanted.length; i++) {
      const e = wanted[i];
      const row = progress.rows.find((r) => r.itemId === e.itemId);
      if (!row) return { ok: false, reason: 'notFound' };
      if (e.qty > row.pending) {
        return { ok: false, reason: 'quantidade', itemId: e.itemId, pending: row.pending, given: e.qty };
      }
    }

    const at = new Date().toISOString();
    const receipts = order.receipts.concat(wanted.map((e) => ({ itemId: e.itemId, qty: e.qty, at })));
    set({ orders: state.orders.map((o) => (o.id === orderId ? Object.assign({}, o, { receipts }) : o)) });
    return { ok: true, id: orderId };
  }

  function rateOrder(orderId, rating) {
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) return { ok: false, reason: 'notFound' };
    if (!Q.orderProgress(order).complete) return { ok: false, reason: 'estado' };
    const value = Math.min(5, Math.max(1, Math.round(rating)));
    set({ orders: state.orders.map((o) => (o.id === orderId ? Object.assign({}, o, { rating: value }) : o)) });
    return { ok: true, id: orderId };
  }

  function cancelOrder(orderId) {
    set({ orders: state.orders.map((o) => (o.id === orderId ? Object.assign({}, o, { status: 'cancelado' }) : o)) });
  }

  // ---- Fornecedores -------------------------------------------------------

  function addSupplier(data) {
    const list = state.suppliers;
    const id = nextId(list);
    const slug = `${Q.slugify(data.name) || 'fornecedor'}-${id}`;
    const supplier = {
      id,
      slug,
      name: data.name,
      cnpj: data.cnpj,
      categories: data.categories.slice(),
      status: 'pendente',
      since: new Date().toISOString(),
      rating: null,
      contact: {
        name: data.contactName,
        email: data.email,
        phone: data.phone,
        city: data.city,
        state: data.state,
      },
      docs: [],
      seeds: [`${slug}-1`, `${slug}-2`, `${slug}-3`],
    };
    set({ suppliers: [supplier].concat(list) });
    return supplier;
  }

  function updateSupplier(id, patch) {
    set({ suppliers: state.suppliers.map((s) => (s.id === id ? Object.assign({}, s, patch) : s)) });
  }

  function setSupplierStatus(id, status) {
    set({ suppliers: state.suppliers.map((s) => (s.id === id ? Object.assign({}, s, { status }) : s)) });
  }

  // ---- Configuração -------------------------------------------------------

  function updateCompany(patch) {
    set({ company: Object.assign({}, state.company, patch) });
  }
  function updateCostCenter(id, patch) {
    set({ costCenters: state.costCenters.map((c) => (c.id === id ? Object.assign({}, c, patch) : c)) });
  }
  function setMemberLimit(id, limit) {
    set({ members: state.members.map((m) => (m.id === id ? Object.assign({}, m, { limit: Math.max(0, limit) }) : m)) });
  }
  function setActingMember(id) {
    set({ actingMemberId: id });
  }
  function reset() {
    state = seed();
    emit();
  }

  load();

  global.PR = {
    get,
    subscribe,
    addRequest,
    updateRequest,
    removeRequest,
    submitRequest,
    approveRequest,
    rejectRequest,
    openQuote,
    inviteSupplier,
    uninviteSupplier,
    submitBid,
    chooseWinner,
    cancelQuote,
    issueOrder,
    receiveOrder,
    rateOrder,
    cancelOrder,
    addSupplier,
    updateSupplier,
    setSupplierStatus,
    updateCompany,
    updateCostCenter,
    setMemberLimit,
    setActingMember,
    reset,
  };
})(window);
