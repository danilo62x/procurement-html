/* ===== Consultas e regras de negócio puras — porta o React src/data/query.ts ===
   Nada aqui guarda estado: cada função recebe as listas e devolve o número ou
   objeto derivado. `data.js` usa `requiredRoles` e `slugify` daqui para montar
   as requisições semeadas — por isso este arquivo carrega ANTES de data.js. */
(function (global) {
  /** Quem assina, do menor para o maior. `solicitante` nunca aprova. */
  const APPROVAL_LADDER = ['comprador', 'gerente', 'diretor'];

  // ---- Lookups --------------------------------------------------------------

  function itemById(list, id) {
    return list.find((i) => i.id === id);
  }
  function memberById(list, id) {
    if (id === null || id === undefined) return undefined;
    return list.find((m) => m.id === id);
  }
  function supplierById(list, id) {
    if (id === null || id === undefined) return undefined;
    return list.find((s) => s.id === id);
  }
  function supplierBySlug(list, slug) {
    return list.find((s) => s.slug === slug || String(s.id) === slug);
  }
  function costCenterById(list, id) {
    return list.find((c) => c.id === id);
  }
  function categoryById(list, id) {
    return list.find((c) => c.id === id);
  }
  function requestById(list, id) {
    return list.find((r) => r.id === id);
  }
  function quoteById(list, id) {
    return list.find((q) => q.id === id);
  }
  function quoteBySlug(list, slug) {
    return list.find((q) => q.slug === slug || String(q.id) === slug);
  }
  function orderById(list, id) {
    return list.find((o) => o.id === id);
  }

  function slugify(text) {
    return String(text)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60);
  }

  // ---- Datas ------------------------------------------------------------

  /**
   * Dias inteiros entre hoje e a data dada — negativo quando já passou. O
   * "agora" entra por parâmetro para a tela resolver a âncora uma única vez e
   * não deixar dois números da mesma linha caírem em dias diferentes.
   */
  function daysUntil(iso, now) {
    now = now || new Date();
    const target = new Date(iso);
    target.setHours(0, 0, 0, 0);
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    return Math.round((target.getTime() - today.getTime()) / 86400000);
  }

  function daysSince(iso, now) {
    return -daysUntil(iso, now);
  }

  function addDays(base, days) {
    const d = new Date(base);
    d.setDate(d.getDate() + days);
    return d;
  }

  // ---- Alçada de aprovação -----------------------------------------------

  /**
   * Níveis que precisam assinar uma requisição deste valor. Sobe um degrau a
   * cada vez que o teto do nível não cobre o valor — é a regra de alçada.
   */
  function requiredRoles(value, members) {
    const out = [];
    for (const role of APPROVAL_LADDER) {
      out.push(role);
      const caps = members.filter((m) => m.role === role).map((m) => m.limit);
      const cap = Math.max(0, ...caps);
      if (cap >= value) break;
    }
    return out;
  }

  /** Valor estimado da requisição pelo preço de referência dos itens. */
  function requestValue(req, items) {
    return req.lines.reduce((sum, l) => {
      const item = itemById(items, l.itemId);
      return sum + (item ? item.refPrice : 0) * l.qty;
    }, 0);
  }

  /** Situação completa da alçada — quem assinou, quem falta e por quê. */
  function approvalState(req, members, items) {
    const value = requestValue(req, items);
    const roles = requiredRoles(value, members);

    const rejection = req.approvals.find((a) => !a.ok);
    const approvedRoles = [];
    req.approvals.forEach((a) => {
      if (!a.ok) return;
      const member = memberById(members, a.memberId);
      const role = member ? member.role : undefined;
      if (role && roles.indexOf(role) !== -1 && approvedRoles.indexOf(role) === -1) approvedRoles.push(role);
    });

    const nextRole = roles.find((r) => approvedRoles.indexOf(r) === -1);
    const nextApprovers = nextRole ? members.filter((m) => m.role === nextRole) : [];

    return {
      value,
      requiredRoles: roles,
      approvedRoles,
      nextRole: nextRole === undefined ? null : nextRole,
      nextApprovers,
      done: nextRole === undefined && !rejection,
      rejected: Boolean(rejection),
      rejectedBy: rejection ? memberById(members, rejection.memberId) || null : null,
    };
  }

  /**
   * O membro pode assinar agora? Só o nível da vez assina, e um aprovador cujo
   * teto não cobre o valor assina o próprio degrau — a requisição então sobe.
   */
  function canApprove(member, state) {
    return !state.rejected && state.nextRole === member.role;
  }

  // ---- Mapa comparativo ---------------------------------------------------

  function bidOf(bids, supplierId, itemId) {
    return bids.find((b) => b.supplierId === supplierId && b.itemId === itemId);
  }

  /**
   * A matriz item x fornecedor da cotação. Junta os convidados com quem mandou
   * proposta pelo portal público, marca o menor preço de cada linha e só
   * compara totais entre propostas que cobriram todas as linhas.
   */
  function comparisonMap(quote) {
    const supplierIds = Array.from(new Set(quote.supplierIds.concat(quote.bids.map((b) => b.supplierId))));

    const rows = quote.lines.map((line) => {
      const cells = {};
      let bestSupplierId = null;
      let bestUnitPrice = null;

      supplierIds.forEach((sid) => {
        const bid = bidOf(quote.bids, sid, line.itemId);
        cells[sid] = bid;
        if (bid && (bestUnitPrice === null || bid.unitPrice < bestUnitPrice)) {
          bestUnitPrice = bid.unitPrice;
          bestSupplierId = sid;
        }
      });

      return { itemId: line.itemId, qty: line.qty, cells, bestSupplierId, bestUnitPrice };
    });

    const columns = supplierIds.map((sid) => {
      const mine = quote.bids.filter((b) => b.supplierId === sid);
      const covered = quote.lines.filter((l) => mine.some((b) => b.itemId === l.itemId)).length;
      const total = quote.lines.reduce((sum, l) => {
        const bid = bidOf(mine, sid, l.itemId);
        return bid ? sum + bid.unitPrice * l.qty : sum;
      }, 0);
      const leadDays = mine.length ? Math.max(...mine.map((b) => b.leadDays)) : 0;
      return {
        supplierId: sid,
        covered,
        total: Math.round(total * 100) / 100,
        complete: covered === quote.lines.length && quote.lines.length > 0,
        leadDays,
        terms: mine[0] ? mine[0].terms : '',
        cheapest: false,
      };
    });

    const completes = columns.filter((c) => c.complete);
    const cheapestTotal = completes.length ? Math.min(...completes.map((c) => c.total)) : null;
    const highestTotal = completes.length ? Math.max(...completes.map((c) => c.total)) : null;
    const cheapestColumn = completes.find((c) => c.total === cheapestTotal);
    const cheapestSupplierId = cheapestColumn ? cheapestColumn.supplierId : null;
    columns.forEach((c) => {
      c.cheapest = c.complete && c.supplierId === cheapestSupplierId;
    });

    const chosen = quote.winnerId !== null ? columns.find((c) => c.supplierId === quote.winnerId) : undefined;
    const chosenTotal = chosen ? chosen.total : null;
    const baseline = chosenTotal !== null && chosenTotal !== undefined ? chosenTotal : cheapestTotal;
    const savings = highestTotal !== null && baseline !== null ? Math.max(0, highestTotal - baseline) : 0;

    return { rows, columns, cheapestTotal, highestTotal, cheapestSupplierId, chosenTotal, savings };
  }

  /** Quantos fornecedores já responderam a cotação. */
  function respondedCount(quote) {
    return new Set(quote.bids.map((b) => b.supplierId)).size;
  }

  /** Um fornecedor suspenso não entra em cotação nova. */
  function inviteBlock(supplier, quote) {
    if (supplier.status === 'suspenso') return 'suspenso';
    if (quote.supplierIds.indexOf(supplier.id) !== -1) return 'ja-convidado';
    if (supplier.categories.indexOf(quote.categoryId) === -1) return 'categoria';
    return null;
  }

  // ---- Pedidos e recebimento ----------------------------------------------

  function orderTotal(order) {
    return order.lines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0);
  }

  /** Soma os recebimentos por item e devolve o saldo em aberto de cada linha. */
  function orderProgress(order, now) {
    now = now || new Date();
    const rows = order.lines.map((l) => {
      const received = order.receipts
        .filter((r) => r.itemId === l.itemId)
        .reduce((s, r) => s + r.qty, 0);
      return {
        itemId: l.itemId,
        ordered: l.qty,
        received: Math.min(received, l.qty),
        pending: Math.max(0, l.qty - received),
        unitPrice: l.unitPrice,
      };
    });

    const ordered = rows.reduce((s, r) => s + r.ordered, 0);
    const received = rows.reduce((s, r) => s + r.received, 0);
    const complete = rows.length > 0 && rows.every((r) => r.pending === 0);
    const daysLeft = daysUntil(order.dueAt, now);

    return {
      rows,
      ordered,
      received,
      ratio: ordered > 0 ? received / ordered : 0,
      complete,
      daysLeft,
      late: !complete && daysLeft < 0 && order.status !== 'cancelado',
      total: orderTotal(order),
    };
  }

  /**
   * A situação real do pedido. `parcial`, `recebido` e `atrasado` nunca são
   * gravados: saem dos recebimentos e do prazo.
   */
  function effectiveOrderStatus(order, now) {
    now = now || new Date();
    if (order.status === 'cancelado') return 'cancelado';
    const p = orderProgress(order, now);
    if (p.complete) return 'recebido';
    if (p.daysLeft < 0) return 'atrasado';
    return p.received > 0 ? 'parcial' : 'emitido';
  }

  function lateOrders(orders, now) {
    now = now || new Date();
    return orders
      .filter((o) => effectiveOrderStatus(o, now) === 'atrasado')
      .sort((a, b) => daysUntil(a.dueAt, now) - daysUntil(b.dueAt, now));
  }

  // ---- Fornecedor ----------------------------------------------------------

  /** Nota do fornecedor: média das avaliações dos pedidos recebidos. */
  function supplierRating(supplierId, orders, now) {
    now = now || new Date();
    const rated = orders.filter(
      (o) => o.supplierId === supplierId && o.rating !== null && effectiveOrderStatus(o, now) === 'recebido'
    );
    if (!rated.length) return null;
    const sum = rated.reduce((s, o) => s + (o.rating || 0), 0);
    return Math.round((sum / rated.length) * 10) / 10;
  }

  function supplierRatedCount(supplierId, orders, now) {
    now = now || new Date();
    return orders.filter(
      (o) => o.supplierId === supplierId && o.rating !== null && effectiveOrderStatus(o, now) === 'recebido'
    ).length;
  }

  /** Quanto já foi comprado deste fornecedor (pedidos não cancelados). */
  function supplierVolume(supplierId, orders) {
    return orders
      .filter((o) => o.supplierId === supplierId && o.status !== 'cancelado')
      .reduce((s, o) => s + orderTotal(o), 0);
  }

  /** Documentos vencidos do cadastro. */
  function expiredDocs(supplier, now) {
    now = now || new Date();
    return supplier.docs.filter((d) => daysUntil(d.until, now) < 0).map((d) => d.key);
  }

  // ---- Orçamento do centro de custo -----------------------------------------

  /** A qual centro de custo um pedido pertence, pela cotação e requisição. */
  function orderCostCenter(order, quotes, requests) {
    const quote = quoteById(quotes, order.quoteId);
    if (!quote) return null;
    let req;
    for (const id of quote.requestIds) {
      req = requestById(requests, id);
      if (req) break;
    }
    return req ? req.costCenterId : null;
  }

  /**
   * Comprometido do centro de custo: requisições aprovadas ou em cotação (que
   * ainda não viraram pedido) mais os pedidos emitidos. Uma requisição atendida
   * já está representada pelo pedido — por isso não entra duas vezes.
   */
  function budgetState(costCenter, requests, orders, quotes, items) {
    const requested = requests
      .filter((r) => r.costCenterId === costCenter.id && (r.status === 'aprovada' || r.status === 'em-cotacao'))
      .reduce((s, r) => s + requestValue(r, items), 0);

    const ordered = orders
      .filter((o) => o.status !== 'cancelado' && orderCostCenter(o, quotes, requests) === costCenter.id)
      .reduce((s, o) => s + orderTotal(o), 0);

    const committed = requested + ordered;
    const ratio = costCenter.budget > 0 ? committed / costCenter.budget : 0;

    return {
      costCenterId: costCenter.id,
      budget: costCenter.budget,
      requested,
      ordered,
      committed,
      available: costCenter.budget - committed,
      ratio,
      over: committed > costCenter.budget,
    };
  }

  function budgetStates(costCenters, requests, orders, quotes, items) {
    return costCenters.map((c) => budgetState(c, requests, orders, quotes, items));
  }

  // ---- Indicadores -----------------------------------------------------

  function openRequests(requests) {
    return requests.filter((r) => r.status === 'aguardando-aprovacao' || r.status === 'aprovada');
  }

  function awaitingApproval(requests) {
    return requests.filter((r) => r.status === 'aguardando-aprovacao');
  }

  function openQuotes(quotes) {
    return quotes.filter((q) => q.status === 'aberta');
  }

  /** Cotações abertas ao mercado e ainda dentro do prazo — o portal público. */
  function publicOpportunities(quotes, now) {
    now = now || new Date();
    return quotes
      .filter((q) => q.publicCall && q.status === 'aberta' && daysUntil(q.closesAt, now) >= 0)
      .sort((a, b) => daysUntil(a.closesAt, now) - daysUntil(b.closesAt, now));
  }

  /** Economia das cotações encerradas dentro da janela (em dias). */
  function savingsInWindow(quotes, days, now) {
    now = now || new Date();
    const from = addDays(now, -days).getTime();
    return quotes
      .filter((q) => q.status === 'encerrada' && new Date(q.closesAt).getTime() >= from)
      .reduce((s, q) => s + comparisonMap(q).savings, 0);
  }

  /** Prazo médio de compra: da abertura da requisição à emissão do pedido. */
  function avgPurchaseDays(orders, quotes, requests) {
    // Uma compra fecha quando sai o PRIMEIRO pedido da cotação. As remessas
    // seguintes são entrega contra o mesmo pedido de compra e inflariam o prazo.
    const first = new Map();
    orders.forEach((o) => {
      if (o.status === 'cancelado') return;
      const current = first.get(o.quoteId);
      if (!current || new Date(o.issuedAt) < new Date(current)) first.set(o.quoteId, o.issuedAt);
    });

    const spans = [];
    first.forEach((issuedAt, quoteId) => {
      const quote = quoteById(quotes, quoteId);
      if (!quote) return;
      let req;
      for (const id of quote.requestIds) {
        req = requestById(requests, id);
        if (req) break;
      }
      if (!req) return;
      const span = daysUntil(issuedAt, new Date(req.createdAt));
      if (span >= 0) spans.push(span);
    });
    if (!spans.length) return 0;
    return Math.round(spans.reduce((a, b) => a + b, 0) / spans.length);
  }

  /** Gasto por categoria dos pedidos emitidos (não cancelados). */
  function spendByCategory(orders, items, categories) {
    const totals = new Map();
    orders.forEach((o) => {
      if (o.status === 'cancelado') return;
      o.lines.forEach((l) => {
        const item = itemById(items, l.itemId);
        const cat = item ? item.categoryId : null;
        if (!cat) return;
        totals.set(cat, (totals.get(cat) || 0) + l.qty * l.unitPrice);
      });
    });
    return categories
      .map((c) => ({
        categoryId: c.id,
        label: c.name,
        color: c.color,
        value: Math.round((totals.get(c.id) || 0) * 100) / 100,
      }))
      .filter((c) => c.value > 0)
      .sort((a, b) => b.value - a.value);
  }

  /** Itens de uma requisição com nome, unidade e valor de referência resolvidos. */
  function resolveLines(lines, items) {
    return lines.map((l) => {
      const item = itemById(items, l.itemId);
      const refPrice = item ? item.refPrice : 0;
      return { itemId: l.itemId, item, qty: l.qty, note: l.note || '', refPrice, total: refPrice * l.qty };
    });
  }

  global.Query = {
    APPROVAL_LADDER,
    itemById,
    memberById,
    supplierById,
    supplierBySlug,
    costCenterById,
    categoryById,
    requestById,
    quoteById,
    quoteBySlug,
    orderById,
    slugify,
    daysUntil,
    daysSince,
    requiredRoles,
    requestValue,
    approvalState,
    canApprove,
    comparisonMap,
    respondedCount,
    inviteBlock,
    orderTotal,
    orderProgress,
    effectiveOrderStatus,
    lateOrders,
    supplierRating,
    supplierRatedCount,
    supplierVolume,
    expiredDocs,
    orderCostCenter,
    budgetState,
    budgetStates,
    openRequests,
    awaitingApproval,
    openQuotes,
    publicOpportunities,
    savingsInWindow,
    avgPurchaseDays,
    spendByCategory,
    resolveLines,
  };
})(window);
