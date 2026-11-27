/* ===== Layout do Suprir (três shells) + biblioteca de componentes =====
   Shell PUBLIC (navbar + rodapé) para o portal do fornecedor, shell APP
   (sidebar + topbar) para as páginas app-*.html e shell BLANK (autenticação /
   404). A escolha vem de <body data-shell>. Expõe os helpers UI.* e liga os
   handlers de tema, idioma, menus, abas e diálogos.

   Os diálogos que aparecem em mais de uma página (nova requisição, aprovar ou
   recusar, escolher vencedor, receber pedido, avaliar pedido, gerar cotação)
   moram aqui, porque as regras que eles aplicam — alçada, justificativa do
   vencedor, saldo do recebimento — precisam ser as mesmas em todas as telas.

   GOTCHA (handler delegado): o rodapé do diálogo de nova requisição
   SOBREVIVE aos re-renders do corpo (`api.setBody` só troca `data-dialog-body`,
   não o `<footer>`). Religar `addEventListener` nos botões do rodapé a cada
   tecla digitada faz o clique disparar N vezes depois de trocar de idioma ou
   digitar na busca — por isso `wireRequestFooter()` usa uma guarda `bound`
   (`dataset.reqFooterBound`) e só liga os listeners uma única vez. */
(function (global) {
  const SHELL = (document.body.getAttribute('data-shell') || 'public').toLowerCase();
  const BASE_TITLE = 'Suprir — Compras & Suprimentos';

  function t(key, opts) {
    return global.I18n ? global.I18n.t(key, opts) : key;
  }
  function tArr(key) {
    return global.I18n ? global.I18n.tArr(key) : [];
  }
  function lang() {
    return global.I18n ? global.I18n.getLang() : 'pt-BR';
  }

  const F = global.Format;
  const Q = global.Query;
  const fmt = (v) => F.formatCurrency(v, lang());
  const fmtCompact = (v) => F.formatCompact(v, lang());
  const fmtNumber = (v) => F.formatNumber(v, lang());
  const fmtDate = (v) => F.formatDate(v, lang());
  const fmtDateTime = (v) => F.formatDateTime(v, lang());
  const fmtTime = (v) => F.formatTime(v, lang());

  const LANGS = global.I18n ? global.I18n.LANGUAGES : [{ code: 'pt-BR', flag: '🇧🇷', label: 'Português' }];
  const icon = global.icon;

  /** Escapa um valor usado dentro de um atributo ou de um nó de texto. */
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /** Título do documento: "<página> · Suprir — Compras & Suprimentos". */
  function setTitle(title) {
    document.title = title ? `${title} · ${BASE_TITLE}` : BASE_TITLE;
  }

  // Carrega os scripts compartilhados uma única vez (pwa).
  (function loadScriptsOnce() {
    ['assets/js/pwa.js'].forEach((src) => {
      if (!document.querySelector(`script[src="${src}"]`)) {
        const sc = document.createElement('script');
        sc.src = src;
        document.head.appendChild(sc);
      }
    });
  })();

  const control =
    'focus-ring w-full rounded-lg border border-themed bg-transparent px-3.5 py-2.5 text-sm text-body placeholder:text-muted';

  // ============================================================
  // Helpers de renderização compartilhados
  // ============================================================
  function langMenu() {
    return LANGS.map(
      (l) =>
        `<button type="button" class="flex w-full items-center gap-2 px-4 py-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-800 ${
          l.code === lang() ? 'font-medium text-brand-600' : 'text-body'
        }" data-action="set-lang" data-lang="${l.code}"><span>${l.flag}</span> ${l.label}${
          l.code === lang() ? icon('check', { size: 14, className: 'ml-auto' }) : ''
        }</button>`
    ).join('');
  }

  function langDropdown(id) {
    return (
      `<div class="relative" id="${id}"><button type="button" data-action="toggle-lang" data-menu="#${id}-menu" aria-label="Language" class="flex h-10 w-10 items-center justify-center rounded-full border border-themed text-base hover:bg-gray-50 dark:hover:bg-gray-800">${
        (LANGS.find((l) => l.code === lang()) || LANGS[0]).flag
      }</button><div id="${id}-menu" class="surface-card absolute right-0 mt-3 w-44 rounded-xl border py-1 shadow-theme-lg hidden z-50">${langMenu()}</div></div>`
    );
  }

  // ---- Badge — porta o React Badge ----
  const BADGE_SOFT = {
    brand: 'bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-400',
    success: 'bg-success-50 text-success-700 dark:bg-success-500/15 dark:text-success-500',
    warning: 'bg-warning-50 text-warning-700 dark:bg-warning-500/15 dark:text-warning-500',
    error: 'bg-error-50 text-error-600 dark:bg-error-500/15 dark:text-error-500',
    gray: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
  };
  function badge(label, color, opts) {
    color = color || 'brand';
    opts = opts || {};
    const styles = BADGE_SOFT[color] || BADGE_SOFT.brand;
    const ic = opts.icon ? icon(opts.icon, { size: 12, strokeWidth: 2.2 }) : '';
    return `<span class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${styles}">${ic}${label}</span>`;
  }

  // ---- StatusPill — porta o React StatusPill (pr) ----
  const REQ_PILL = {
    rascunho: { color: 'gray', icon: 'edit' },
    'aguardando-aprovacao': { color: 'warning', icon: 'clock' },
    aprovada: { color: 'success', icon: 'check-circle' },
    recusada: { color: 'error', icon: 'x-circle' },
    'em-cotacao': { color: 'brand', icon: 'scale' },
    atendida: { color: 'success', icon: 'package' },
  };
  const QUOTE_PILL = {
    aberta: { color: 'brand', icon: 'clock' },
    encerrada: { color: 'success', icon: 'trophy' },
    cancelada: { color: 'gray', icon: 'x-circle' },
  };
  const ORDER_PILL = {
    emitido: { color: 'brand', icon: 'file-text' },
    parcial: { color: 'warning', icon: 'inbox' },
    recebido: { color: 'success', icon: 'check-circle' },
    atrasado: { color: 'error', icon: 'alert-triangle' },
    cancelado: { color: 'gray', icon: 'x-circle' },
  };
  const SUPPLIER_PILL = {
    pendente: { color: 'warning', icon: 'clock' },
    homologado: { color: 'success', icon: 'shield-check' },
    suspenso: { color: 'error', icon: 'alert-triangle' },
  };
  function reqStatusPill(status) {
    const cfg = REQ_PILL[status] || REQ_PILL.rascunho;
    return badge(t('reqStatus.' + status), cfg.color, { icon: cfg.icon });
  }
  function quoteStatusPill(status) {
    const cfg = QUOTE_PILL[status] || QUOTE_PILL.aberta;
    return badge(t('quoteStatus.' + status), cfg.color, { icon: cfg.icon });
  }
  function orderStatusPill(status) {
    const cfg = ORDER_PILL[status] || ORDER_PILL.emitido;
    return badge(t('orderStatus.' + status), cfg.color, { icon: cfg.icon });
  }
  function supplierStatusPill(status) {
    const cfg = SUPPLIER_PILL[status] || SUPPLIER_PILL.pendente;
    return badge(t('supplierStatus.' + status), cfg.color, { icon: cfg.icon });
  }

  // ---- Avatar — porta o React Avatar ----
  const AVATAR_SIZE = {
    xs: 'h-7 w-7 text-[10px]',
    sm: 'h-9 w-9 text-xs',
    md: 'h-11 w-11 text-sm',
    lg: 'h-14 w-14 text-base',
    xl: 'h-16 w-16 text-lg',
  };
  function initialsOf(name) {
    if (!name) return '?';
    return String(name)
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => (p[0] || '').toUpperCase())
      .join('');
  }
  function avatar(src, name, size) {
    const cls = AVATAR_SIZE[size || 'md'];
    const inner = src
      ? `<img src="${esc(src)}" alt="${esc(name || '')}" loading="lazy" class="rounded-full object-cover ${cls}"/>`
      : `<span class="flex items-center justify-center rounded-full bg-brand-500 font-bold text-white ${cls}">${esc(
          initialsOf(name)
        )}</span>`;
    return `<span class="relative inline-flex shrink-0">${inner}</span>`;
  }

  // ---- KpiCard — porta o React KpiCard ----
  const KPI_BG = {
    brand: 'bg-brand-50 dark:bg-brand-500/15',
    success: 'bg-success-50 dark:bg-success-500/15',
    warning: 'bg-warning-50 dark:bg-warning-500/15',
    error: 'bg-error-50 dark:bg-error-500/15',
    info: 'bg-blue-light-50 dark:bg-blue-light-500/15',
  };
  const KPI_COLOR = {
    brand: 'text-brand-500',
    success: 'text-success-600',
    warning: 'text-warning-600',
    error: 'text-error-500',
    info: 'text-blue-light-500',
  };
  function kpiCard(o) {
    const accent = o.accent || 'brand';
    return (
      `<div class="surface-card rounded-2xl border p-5 shadow-theme-sm">` +
      `<div class="flex items-start justify-between gap-3">` +
      `<div class="min-w-0"><p class="text-sm text-muted">${o.title}</p>` +
      `<p class="mt-2 text-2xl font-bold break-words text-heading">${o.value}</p>` +
      (o.hint ? `<p class="mt-1 text-xs text-muted">${o.hint}</p>` : '') +
      `</div>` +
      `<span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${KPI_BG[accent]}">${icon(o.icon, {
        size: 20,
        className: KPI_COLOR[accent],
      })}</span></div>` +
      (o.footer ? `<div class="mt-4 border-t border-themed pt-3 text-xs text-muted">${o.footer}</div>` : '') +
      `</div>`
    );
  }

  function emptyState(o) {
    o = o || {};
    return (
      `<div class="flex flex-col items-center justify-center py-16 text-center">` +
      `<span class="flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-50 text-brand-500 dark:bg-brand-500/15">${icon(
        o.icon || 'package',
        { size: 28 }
      )}</span>` +
      `<h3 class="mt-5 text-lg font-semibold text-heading">${o.title || ''}</h3>` +
      (o.description ? `<p class="mt-2 max-w-sm text-sm text-muted">${o.description}</p>` : '') +
      (o.action ? `<div class="mt-6">${o.action}</div>` : '') +
      `</div>`
    );
  }

  function breadcrumb(items) {
    const lis = items
      .map((item, i) => {
        const last = i === items.length - 1;
        const content =
          item.href && !last
            ? `<a href="${item.href}" class="inline-flex items-center gap-1.5 text-muted transition hover:text-brand-600 dark:hover:text-brand-400">${esc(
                item.label
              )}</a>`
            : `<span ${last ? 'aria-current="page"' : ''} class="inline-flex items-center gap-1.5 ${
                last ? 'font-medium text-heading' : 'text-muted'
              }">${esc(item.label)}</span>`;
        const sep = !last ? icon('chevron-right', { size: 14, className: 'text-gray-400' }) : '';
        return `<li class="flex items-center gap-1.5">${content}${sep}</li>`;
      })
      .join('');
    return `<nav aria-label="Breadcrumb"><ol class="flex flex-wrap items-center gap-1.5 text-sm">${lis}</ol></nav>`;
  }

  function pageHeader(o) {
    return (
      `<div class="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">` +
      `<div class="min-w-0">` +
      (o.crumbs && o.crumbs.length ? `<div class="mb-2">${breadcrumb(o.crumbs)}</div>` : '') +
      `<h1 class="text-2xl font-bold text-heading">${esc(o.title)}</h1>` +
      (o.subtitle ? `<p class="mt-1 text-sm text-muted">${esc(o.subtitle)}</p>` : '') +
      `</div>` +
      (o.action ? `<div class="shrink-0">${o.action}</div>` : '') +
      `</div>`
    );
  }

  function switchToggle(checked, attrs) {
    return (
      `<button type="button" role="switch" aria-checked="${!!checked}" ${attrs || ''} class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
        checked ? 'bg-brand-500' : 'bg-gray-200 dark:bg-gray-700'
      }"><span class="inline-block h-5 w-5 transform rounded-full bg-white shadow-theme-xs transition ${
        checked ? 'translate-x-5' : 'translate-x-1'
      }"></span></button>`
    );
  }

  // ---- FilterBar ----
  function filterSelect(o) {
    const opts = o.options
      .map(
        (op) =>
          `<option value="${esc(op.value)}" ${String(op.value) === String(o.value) ? 'selected' : ''}>${esc(
            op.label
          )}</option>`
      )
      .join('');
    return (
      `<label class="flex min-w-0 items-center gap-2 text-sm text-muted">` +
      (o.label ? `<span class="whitespace-nowrap">${o.label}</span>` : '') +
      `<select data-filter="${o.name}" class="focus-ring min-w-0 max-w-full rounded-lg border border-themed bg-transparent px-3 py-2 text-sm text-body">${opts}</select></label>`
    );
  }

  function filterBar(o) {
    o = o || {};
    const search = o.search
      ? `<div class="relative w-full lg:max-w-xs"><span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">${icon(
          'search',
          { size: 16 }
        )}</span><input data-filter-search value="${esc(o.searchValue || '')}" placeholder="${esc(
          o.searchPlaceholder || ''
        )}" class="focus-ring w-full rounded-lg border border-themed bg-transparent py-2 pr-3 pl-9 text-sm text-body"/></div>`
      : '';
    return (
      `<div class="surface-card mb-5 flex flex-col gap-3 rounded-xl border p-4 lg:flex-row lg:items-center">` +
      search +
      (o.children ? `<div class="flex flex-wrap items-center gap-3">${o.children}</div>` : '') +
      (o.action ? `<div class="lg:ml-auto">${o.action}</div>` : '') +
      `</div>`
    );
  }

  /** pagination(page, totalPages) — clique via [data-page] delegado por página. */
  function pagination(page, totalPages) {
    if (totalPages <= 1) return '';
    const pages = [];
    for (let i = 1; i <= totalPages; i++) {
      if (i === 1 || i === totalPages || (i >= page - 1 && i <= page + 1)) pages.push(i);
      else if (pages[pages.length - 1] !== '...') pages.push('...');
    }
    const btn =
      'flex h-10 min-w-10 items-center justify-center rounded-lg border border-themed px-3 text-sm font-medium transition disabled:opacity-40';
    const items = pages
      .map((p) =>
        p === '...'
          ? `<span class="px-1 text-muted">…</span>`
          : `<button type="button" data-page="${p}" class="${btn} ${
              p === page ? 'border-brand-500 bg-brand-500 text-white' : 'text-body hover:text-heading'
            }">${p}</button>`
      )
      .join('');
    return (
      `<nav class="flex items-center justify-center gap-2" aria-label="Pagination">` +
      `<button type="button" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''} class="${btn} text-muted hover:text-heading" aria-label="Previous">${icon(
        'chevron-left',
        { size: 16 }
      )}</button>` +
      items +
      `<button type="button" data-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''} class="${btn} text-muted hover:text-heading" aria-label="Next">${icon(
        'chevron-right',
        { size: 16 }
      )}</button></nav>`
    );
  }

  /**
   * Abas — porta o React Tabs. Todos os painéis são renderizados e o clique só
   * troca qual fica visível; assim nenhuma aba precisa ser redesenhada.
   */
  function tabs(items, active) {
    active = active || 0;
    const heads = items
      .map(
        (it, i) =>
          `<button type="button" role="tab" aria-selected="${i === active}" data-tab="${i}" class="-mb-px inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition ${
            i === active
              ? 'border-brand-500 text-brand-600 dark:text-brand-400'
              : 'border-transparent text-muted hover:border-gray-300 hover:text-body dark:hover:border-gray-700'
          }">${it.icon ? icon(it.icon, { size: 16 }) : ''}${it.label}</button>`
      )
      .join('');
    const panels = items
      .map(
        (it, i) =>
          `<div data-tab-panel="${i}" role="tabpanel" class="pt-5 text-sm text-body ${i === active ? '' : 'hidden'}">${
            it.content
          }</div>`
      )
      .join('');
    return (
      `<div data-tabs><div class="flex gap-1 overflow-x-auto border-b border-themed no-scrollbar" role="tablist">${heads}</div>` +
      panels +
      `</div>`
    );
  }

  // ============================================================
  // ApexCharts — porta o React ApexChart (mesmos padrões de tema)
  // ============================================================
  function chart(el, o) {
    if (typeof global.ApexCharts === 'undefined' || !el) return null;
    const dark = UIState.get().darkMode;
    const fg = dark ? '#98a2b3' : '#667085';
    const grid = dark ? '#1f2937' : '#e4e7ec';
    const options = o.options || {};
    const merged = Object.assign({}, options, {
      chart: Object.assign(
        {
          type: o.type,
          height: o.height || 300,
          width: o.width || '100%',
          fontFamily: 'Outfit, sans-serif',
          foreColor: fg,
          toolbar: { show: false },
          zoom: { enabled: false },
        },
        options.chart
      ),
      series: o.series,
      colors: options.colors || ['#465fff', '#12b76a', '#f79009', '#f04438', '#0ba5ec'],
      grid: Object.assign({ borderColor: grid, strokeDashArray: 4 }, options.grid),
      tooltip: Object.assign({ theme: dark ? 'dark' : 'light' }, options.tooltip),
      legend: Object.assign({ labels: { colors: fg } }, options.legend),
      dataLabels: Object.assign({ enabled: false }, options.dataLabels),
      stroke: Object.assign({ curve: 'smooth', width: 2 }, options.stroke),
    });
    delete merged.type;
    const instance = new global.ApexCharts(el, merged);
    instance.render();
    return instance;
  }

  /** Gasto por categoria dos pedidos emitidos — porta o React SpendChart. */
  function spendChart(el, data) {
    if (!data.length) return null;
    return chart(el, {
      type: 'bar',
      height: 320,
      series: [{ name: t('dashboard.spend'), data: data.map((d) => d.value) }],
      options: {
        chart: { stacked: false },
        colors: data.map((d) => d.color),
        plotOptions: { bar: { horizontal: true, borderRadius: 6, distributed: true, barHeight: '62%' } },
        xaxis: {
          categories: data.map((d) => d.label),
          labels: { formatter: (val) => fmt(Number(val)) },
        },
        legend: { show: false },
        tooltip: { y: { formatter: (val) => fmt(val) } },
        grid: { xaxis: { lines: { show: true } }, yaxis: { lines: { show: false } } },
      },
    });
  }

  // ============================================================
  // Componentes de domínio (pr)
  // ============================================================

  /**
   * A nota do fornecedor nunca é digitada: chega aqui já como média das
   * avaliações dos pedidos recebidos. `onPick`, quando informado, é o NOME de
   * uma função global (string) chamada com o valor escolhido — assim o botão
   * de estrela funciona mesmo depois de o HTML ser recriado.
   */
  function ratingStars(value, count, size, opts) {
    opts = opts || {};
    size = size || 16;
    if (value === null && !opts.pickAttr) {
      return `<span class="text-xs text-muted">${t('rating.none')}</span>`;
    }
    const rounded = Math.round(value || 0);
    const stars = [1, 2, 3, 4, 5]
      .map((n) => {
        const on = n <= rounded;
        const cls = on ? 'text-warning-500' : 'text-gray-300 dark:text-gray-600';
        if (opts.pickAttr) {
          return `<button type="button" data-${opts.pickAttr}="${n}" aria-label="${n}" class="${cls}">${icon('star', {
            size,
            strokeWidth: on ? 2.4 : 1.8,
          })}</button>`;
        }
        return `<span class="${cls}">${icon('star', { size, strokeWidth: on ? 2.4 : 1.8 })}</span>`;
      })
      .join('');
    const valueLabel = value !== null ? `<span class="text-xs font-semibold text-heading">${value.toFixed(1)}</span>` : '';
    const countLabel =
      count !== undefined && count > 0 ? `<span class="text-xs text-muted">${t('rating.from', { count })}</span>` : '';
    return `<span class="inline-flex items-center gap-1.5"><span class="inline-flex items-center gap-0.5">${stars}</span>${valueLabel}${countLabel}</span>`;
  }

  /**
   * Orçamento do centro de custo contra o comprometido — requisições aprovadas
   * ou em cotação mais os pedidos emitidos. Passou do teto, a barra avisa.
   */
  function budgetBar(costCenter, state, compact) {
    const pct = Math.min(100, Math.round(state.ratio * 100));
    const over = state.over;
    const barColor = over ? 'bg-error-500' : state.ratio > 0.85 ? 'bg-warning-500' : 'bg-brand-500';
    return (
      `<div class="${compact ? '' : 'rounded-xl border border-themed p-4'}">` +
      `<div class="flex flex-wrap items-baseline justify-between gap-2">` +
      `<p class="text-sm font-medium text-heading">${esc(costCenter.code)} · ${esc(costCenter.name)}</p>` +
      `<p class="text-sm font-semibold ${over ? 'text-error-600 dark:text-error-500' : 'text-heading'}">${fmt(
        state.committed
      )}<span class="text-xs font-normal text-muted"> / ${fmt(state.budget)}</span></p></div>` +
      `<div class="mt-2 h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">` +
      `<div class="h-full rounded-full transition-all ${barColor}" style="width:${pct}%"></div></div>` +
      `<div class="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted">` +
      `<span>${t('budget.split', { requested: fmt(state.requested), ordered: fmt(state.ordered) })}</span>` +
      `<span class="${over ? 'font-semibold text-error-600 dark:text-error-500' : ''}">${
        over ? t('budget.overBy', { value: fmt(state.committed - state.budget) }) : t('budget.available', { value: fmt(state.available) })
      }</span></div>` +
      (over
        ? `<p class="mt-3 flex items-start gap-2 rounded-lg bg-error-50 px-3 py-2 text-xs font-medium text-error-600 dark:bg-error-500/15 dark:text-error-500">${icon(
            'alert-triangle',
            { size: 14, className: 'mt-px' }
          )}${t('budget.alert', { code: costCenter.code })}</p>`
        : '') +
      `</div>`
    );
  }

  /** Quanto do pedido já entrou — a soma dos recebimentos, item por item. */
  function orderProgressBar(progress, showNumbers) {
    showNumbers = showNumbers !== false;
    const pct = Math.round(progress.ratio * 100);
    const color = progress.complete ? 'bg-success-500' : progress.late ? 'bg-error-500' : 'bg-warning-500';
    return (
      `<div class="min-w-[120px]">` +
      `<div class="h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">` +
      `<div class="h-full rounded-full transition-all ${color}" style="width:${pct}%"></div></div>` +
      (showNumbers
        ? `<p class="mt-1 text-xs text-muted">${t('orders.receivedOf', {
            received: fmtNumber(progress.received),
            ordered: fmtNumber(progress.ordered),
          })}</p>`
        : '') +
      `</div>`
    );
  }

  /**
   * A escada de alçada: os níveis que precisam assinar por causa do valor, quem
   * já assinou e quem falta. O nível é escolhido em Query.requiredRoles() —
   * nunca fica gravado na requisição.
   */
  function approvalTrail(request, members, state) {
    const ladder = state.requiredRoles
      .map((role, i) => {
        const signed = state.approvedRoles.indexOf(role) !== -1;
        const isNext = state.nextRole === role && !state.rejected;
        const caps = members.filter((m) => m.role === role).map((m) => m.limit);
        const cap = Math.max(0, ...caps);
        return (
          `<li class="flex items-start gap-3">` +
          `<span class="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
            signed
              ? 'bg-success-500 text-white'
              : isNext
                ? 'bg-warning-500 text-white'
                : 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400'
          }">${signed ? icon('check', { size: 14, strokeWidth: 3 }) : i + 1}</span>` +
          `<div class="min-w-0"><p class="text-sm font-medium text-heading">${t('roles.' + role)}` +
          `<span class="ml-2 text-xs font-normal text-muted">${t('approval.limitUpTo', { value: fmt(cap) })}</span></p>` +
          `<p class="text-xs text-muted">${
            signed
              ? t('approval.signed')
              : isNext
                ? t('approval.waitingOn', { names: state.nextApprovers.map((m) => m.name).join(', ') || '—' })
                : t('approval.notReached')
          }</p></div></li>`
        );
      })
      .join('');

    const statusBox = state.rejected
      ? `bg-error-50 text-error-600 dark:bg-error-500/15 dark:text-error-500`
      : state.done
        ? `bg-success-50 text-success-700 dark:bg-success-500/15 dark:text-success-500`
        : `bg-warning-50 text-warning-700 dark:bg-warning-500/15 dark:text-warning-500`;
    const statusText = state.rejected
      ? t('approval.rejectedBy', { name: state.rejectedBy ? state.rejectedBy.name : '—' })
      : state.done
        ? t('approval.complete')
        : t('approval.missing', { role: state.nextRole ? t('roles.' + state.nextRole) : '—' });

    const history =
      request.approvals.length === 0
        ? `<p class="rounded-lg border border-dashed border-themed px-4 py-6 text-center text-xs text-muted">${t(
            'approval.historyEmpty'
          )}</p>`
        : `<ul class="space-y-3">${request.approvals
            .map((a, i) => {
              const member = Q.memberById(members, a.memberId);
              return (
                `<li class="flex items-start gap-3">${avatar(member ? member.avatar : undefined, member ? member.name : '—', 'sm')}` +
                `<div class="min-w-0 flex-1"><p class="text-sm font-medium text-heading">${esc(member ? member.name : '—')}` +
                `<span class="ml-2 text-xs font-semibold ${
                  a.ok ? 'text-success-600 dark:text-success-500' : 'text-error-600 dark:text-error-500'
                }">${a.ok ? t('approval.approvedTag') : t('approval.rejectedTag')}</span></p>` +
                `<p class="text-xs text-muted">${member ? t('roles.' + member.role) : '—'} · ${fmtDate(a.at)}</p>` +
                (a.note ? `<p class="mt-1 text-xs text-body">${esc(a.note)}</p>` : '') +
                `</div></li>`
              );
            })
            .join('')}</ul>`;

    return (
      `<div class="space-y-5">` +
      `<div class="rounded-xl border border-themed p-4">` +
      `<div class="flex flex-wrap items-baseline justify-between gap-2">` +
      `<p class="text-sm font-semibold text-heading">${t('approval.ladderTitle')}</p>` +
      `<p class="text-sm font-bold text-heading">${fmt(state.value)}</p></div>` +
      `<p class="mt-1 text-xs text-muted">${t('approval.ladderHint', { count: state.requiredRoles.length })}</p>` +
      `<ol class="mt-4 space-y-3">${ladder}</ol>` +
      `<div class="mt-4 rounded-lg px-3 py-2.5 text-xs font-medium ${statusBox}">${statusText}</div>` +
      `</div>` +
      `<div><p class="mb-3 text-sm font-semibold text-heading">${t('approval.historyTitle')}</p>${history}</div>` +
      `</div>`
    );
  }

  /**
   * O mapa comparativo: uma linha por item da cotação, uma coluna por
   * fornecedor. O menor preço de cada linha fica marcado, o total de cada
   * coluna é somado aqui e a economia sai de Query.comparisonMap() — nada
   * disso é guardado. `editable` decide se a coluna ganha o botão "Escolher
   * vencedor" (a cotação cancelada nunca ganha).
   */
  function comparisonMatrix(quote, suppliers, items, editable) {
    const map = Q.comparisonMap(quote);
    if (!map.columns.length) {
      return (
        `<div class="surface-card rounded-xl border p-8 text-center">${icon('table', {
          size: 28,
          className: 'mx-auto text-gray-400',
        })}<p class="mt-3 text-sm text-muted">${t('map.noSuppliers')}</p></div>`
      );
    }

    const head = map.columns
      .map((col) => {
        const supplier = Q.supplierById(suppliers, col.supplierId);
        const isWinner = col.supplierId === quote.winnerId;
        return (
          `<th class="min-w-[190px] border-l border-themed px-4 py-3 text-left align-bottom ${
            isWinner ? 'bg-brand-50 dark:bg-brand-500/10' : ''
          }">` +
          `<span class="block text-sm font-semibold text-heading">${esc(supplier ? supplier.name : '—')}</span>` +
          `<span class="mt-1.5 flex flex-wrap items-center gap-1.5">${supplier ? supplierStatusPill(supplier.status) : ''}${
            isWinner
              ? `<span class="inline-flex items-center gap-1 rounded-full bg-brand-500 px-2 py-1 text-[11px] font-semibold text-white">${icon(
                  'trophy',
                  { size: 11, strokeWidth: 2.4 }
                )}${t('map.winner')}</span>`
              : ''
          }</span>` +
          `<span class="mt-2 block text-xs font-normal text-muted">${t('map.lead', { count: col.leadDays })} · ${
            col.terms ? t('terms.' + col.terms) : t('map.noTerms')
          }</span>` +
          `<span class="mt-1 block text-xs font-normal ${col.complete ? 'text-muted' : 'text-warning-600 dark:text-warning-500'}">${
            col.complete
              ? t('map.coverageFull')
              : t('map.coveragePartial', { covered: col.covered, total: quote.lines.length })
          }</span></th>`
        );
      })
      .join('');

    const rows = map.rows
      .map((row) => {
        const item = Q.itemById(items, row.itemId);
        const cells = map.columns
          .map((col) => {
            const bid = row.cells[col.supplierId];
            const best = bid && row.bestSupplierId === col.supplierId;
            let inner;
            if (bid) {
              inner =
                `<span class="flex items-center gap-1.5 text-sm font-semibold ${
                  best ? 'text-success-700 dark:text-success-500' : 'text-heading'
                }">${best ? icon('award', { size: 14, strokeWidth: 2.4 }) : ''}${fmt(bid.unitPrice)}</span>` +
                `<span class="mt-0.5 block text-xs text-muted">${t('map.lineTotal', { value: fmt(bid.unitPrice * row.qty) })}</span>` +
                (best
                  ? `<span class="mt-1 inline-block text-[11px] font-medium text-success-700 dark:text-success-500">${t('map.bestPrice')}</span>`
                  : row.bestUnitPrice !== null && row.bestUnitPrice > 0
                    ? `<span class="mt-1 inline-block text-[11px] text-muted">${t('map.overBest', {
                        pct: Math.round(((bid.unitPrice - row.bestUnitPrice) / row.bestUnitPrice) * 1000) / 10,
                      })}</span>`
                    : '');
            } else {
              inner = `<span class="text-sm text-gray-400">${t('map.noBid')}</span>`;
            }
            return `<td class="border-l border-themed px-4 py-3 align-top ${best ? 'bg-success-50 dark:bg-success-500/10' : ''}">${inner}</td>`;
          })
          .join('');
        return (
          `<tr class="border-b border-themed last:border-0">` +
          `<th scope="row" class="sticky left-0 z-10 min-w-[220px] px-4 py-3 text-left align-top font-normal surface-card">` +
          `<span class="block text-sm font-medium text-heading">${esc(item ? item.name : '—')}</span>` +
          `<span class="mt-0.5 block text-xs text-muted">${item ? esc(item.sku) : ''} · ${fmtNumber(row.qty)} ${
            item ? t('units.' + item.unit, { count: row.qty }) : ''
          }</span></th>${cells}</tr>`
        );
      })
      .join('');

    const foot = map.columns
      .map((col) => {
        const chooseBtn = editable
          ? `<button type="button" data-action="choose-winner" data-supplier="${col.supplierId}" ${
              col.covered === 0 ? 'disabled' : ''
            } class="mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-brand-500 px-3 text-xs font-semibold text-white transition hover:bg-brand-600 disabled:cursor-not-allowed disabled:opacity-40">${icon(
              'trophy',
              { size: 14 }
            )}${t('map.choose')}</button>`
          : '';
        return (
          `<td class="border-l border-themed px-4 py-4 align-top">` +
          (col.complete
            ? `<span class="block text-base font-bold ${col.cheapest ? 'text-success-700 dark:text-success-500' : 'text-heading'}">${fmt(
                col.total
              )}</span>` +
              (col.cheapest
                ? `<span class="mt-1 inline-flex items-center gap-1 rounded-full bg-success-50 px-2 py-0.5 text-[11px] font-semibold text-success-700 dark:bg-success-500/15 dark:text-success-500">${icon(
                    'trending-down',
                    { size: 11, strokeWidth: 2.4 }
                  )}${t('map.cheapest')}</span>`
                : map.cheapestTotal !== null
                  ? `<span class="mt-1 block text-[11px] text-muted">${t('map.diffToCheapest', {
                      value: fmt(col.total - map.cheapestTotal),
                    })}</span>`
                  : '')
            : `<span class="block text-xs text-warning-600 dark:text-warning-500">${t('map.incompleteTotal')}</span>`) +
          chooseBtn +
          `</td>`
        );
      })
      .join('');

    return (
      `<div class="surface-card overflow-hidden rounded-xl border">` +
      `<div class="flex flex-col gap-2 border-b border-themed px-4 py-3 sm:flex-row sm:items-center sm:justify-between">` +
      `<div><h3 class="text-sm font-semibold text-heading">${t('map.title')}</h3>` +
      `<p class="text-xs text-muted">${t('map.subtitle', { count: map.columns.length })}</p></div>` +
      `<p class="text-xs text-muted">${icon('chevron-right', { size: 12, className: 'mr-1 inline' })}${t('map.scrollHint')}</p></div>` +
      `<div class="overflow-x-auto"><table class="w-full min-w-max border-collapse text-sm">` +
      `<thead><tr class="border-b border-themed"><th class="sticky left-0 z-10 min-w-[220px] px-4 py-3 text-left align-bottom text-xs font-semibold tracking-wide text-muted uppercase surface-card">${t(
        'map.item'
      )}</th>${head}</tr></thead>` +
      `<tbody>${rows}</tbody>` +
      `<tfoot><tr class="border-t-2 border-themed bg-gray-50 dark:bg-gray-900/40"><th scope="row" class="sticky left-0 z-10 px-4 py-4 text-left text-sm font-semibold text-heading bg-gray-50 dark:bg-gray-900/40">${t(
        'map.total'
      )}</th>${foot}</tr></tfoot>` +
      `</table></div>` +
      `<div class="flex flex-col gap-3 border-t border-themed px-4 py-4 sm:flex-row sm:items-center sm:justify-between">` +
      `<div class="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-muted">` +
      `<span class="inline-flex items-center gap-1.5"><span class="h-3 w-3 rounded bg-success-100 dark:bg-success-500/25"></span>${t(
        'map.legendBest'
      )}</span>` +
      `<span class="inline-flex items-center gap-1.5"><span class="h-3 w-3 rounded bg-brand-100 dark:bg-brand-500/25"></span>${t(
        'map.legendWinner'
      )}</span></div>` +
      `<div class="rounded-xl bg-success-50 px-4 py-3 dark:bg-success-500/10">` +
      `<p class="text-xs font-medium text-success-700 dark:text-success-500">${
        quote.winnerId !== null ? t('map.savingsFinal') : t('map.savingsPreview')
      }</p>` +
      `<p class="text-lg font-bold text-success-700 dark:text-success-500">${fmt(map.savings)}</p>` +
      (map.highestTotal !== null
        ? `<p class="mt-0.5 text-[11px] text-muted">${t('map.savingsFormula', {
            high: fmt(map.highestTotal),
            chosen: fmt(map.chosenTotal !== null ? map.chosenTotal : map.cheapestTotal || 0),
          })}</p>`
        : '') +
      `</div></div></div>`
    );
  }

  /** Ficha resumida do fornecedor — porta o React SupplierCard. */
  function supplierCard(supplier, categories, rating, ratedCount, volume, now, opts) {
    opts = opts || {};
    const expired = Q.expiredDocs(supplier, now);
    const cats = supplier.categories
      .map((id) => {
        const cat = Q.categoryById(categories, id);
        if (!cat) return '';
        return `<span class="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-700 dark:bg-gray-800 dark:text-gray-300">${icon(
          cat.icon,
          { size: 11 }
        )}${esc(cat.name)}</span>`;
      })
      .join('');
    return (
      `<article class="surface-card flex flex-col overflow-hidden rounded-2xl border transition hover:shadow-theme-md">` +
      `<div class="relative h-28 w-full"><img src="${esc(Data.prImage(supplier.seeds[0], 640, 240))}" alt="" loading="lazy" class="h-full w-full object-cover"/>` +
      `<span class="absolute top-3 right-3">${supplierStatusPill(supplier.status)}</span></div>` +
      `<div class="flex flex-1 flex-col p-5">` +
      `<h3 class="text-base font-semibold text-heading">${esc(supplier.name)}</h3>` +
      `<p class="mt-0.5 text-xs text-muted">CNPJ ${esc(supplier.cnpj)} · ${esc(supplier.contact.city)}/${esc(supplier.contact.state)}</p>` +
      `<div class="mt-3 flex flex-wrap gap-1.5">${cats}</div>` +
      `<div class="mt-4 space-y-2 text-xs text-muted">` +
      `<p class="flex items-center justify-between gap-2"><span>${t('suppliers.rating')}</span>${ratingStars(rating, ratedCount, 14)}</p>` +
      `<p class="flex items-center justify-between gap-2"><span>${t('suppliers.volume')}</span><span class="font-semibold text-heading">${fmt(
        volume
      )}</span></p>` +
      `<p class="flex items-center justify-between gap-2"><span>${t('suppliers.since')}</span><span class="text-body">${fmtDate(
        supplier.since
      )}</span></p></div>` +
      (expired.length > 0
        ? `<p class="mt-3 flex items-start gap-1.5 rounded-lg bg-error-50 px-3 py-2 text-[11px] font-medium text-error-600 dark:bg-error-500/15 dark:text-error-500">${icon(
            'alert-triangle',
            { size: 13, className: 'mt-px' }
          )}${t('suppliers.expiredDocs', {
            count: expired.length,
            list: expired.map((k) => t('docs.' + k)).join(', '),
          })}</p>`
        : '') +
      (opts.openAttr
        ? `<button type="button" data-${opts.openAttr}="${supplier.id}" class="mt-4 flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-themed text-sm font-medium text-body transition hover:bg-gray-50 dark:hover:bg-gray-800">${icon(
            'eye',
            { size: 16 }
          )}${t('suppliers.open')}</button>`
        : '') +
      `</div></article>`
    );
  }

  /**
   * Convite de fornecedores para a rodada. Fornecedor suspenso aparece na
   * lista com o botão travado e o motivo escrito — em vez de sumir sem
   * explicação. `search` é lido/escrito pela página (padrão "regenera tudo +
   * refoca", igual às buscas de listagem — sem nó sobrevivendo ao re-render).
   */
  function invitePanel(quote, suppliers, orders, search, disabled) {
    const now = new Date();
    const invited = quote.supplierIds.map((id) => suppliers.find((s) => s.id === id)).filter(Boolean);

    const invitedList =
      invited.length === 0
        ? `<p class="rounded-lg border border-dashed border-themed px-4 py-5 text-center text-xs text-muted">${t(
            'invite.invitedEmpty'
          )}</p>`
        : `<ul class="space-y-2">${invited
            .map((s) => {
              const responded = quote.bids.some((b) => b.supplierId === s.id);
              return (
                `<li class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-themed px-3 py-2.5">` +
                `<div class="min-w-0"><p class="truncate text-sm font-medium text-heading">${esc(s.name)}</p>` +
                `<p class="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted">${supplierStatusPill(s.status)}` +
                `<span class="${responded ? 'text-success-600 dark:text-success-500' : 'text-warning-600 dark:text-warning-500'}">${
                  responded ? t('invite.responded') : t('invite.waiting')
                }</span></p></div>` +
                (!disabled
                  ? `<button type="button" data-action="invite-remove" data-supplier="${s.id}" class="flex h-8 items-center gap-1.5 rounded-lg border border-themed px-3 text-xs font-medium text-error-600 transition hover:bg-error-50 dark:hover:bg-error-500/10">${icon(
                      'x',
                      { size: 13 }
                    )}${t('invite.remove')}</button>`
                  : '') +
                `</li>`
              );
            })
            .join('')}</ul>`;

    let addSection = '';
    if (!disabled) {
      const term = (search || '').trim().toLowerCase();
      const candidates = suppliers
        .filter((s) => quote.supplierIds.indexOf(s.id) === -1)
        .filter((s) => s.categories.indexOf(quote.categoryId) !== -1 || s.status === 'suspenso')
        .filter((s) => !term || s.name.toLowerCase().indexOf(term) !== -1 || s.cnpj.indexOf(term) !== -1)
        .sort((a, b) => {
          if (a.status === 'suspenso' && b.status !== 'suspenso') return 1;
          if (b.status === 'suspenso' && a.status !== 'suspenso') return -1;
          return a.name.localeCompare(b.name);
        });

      const list =
        candidates.length === 0
          ? emptyState({ icon: 'handshake', title: t('invite.emptyTitle'), description: t('invite.emptyDesc') })
          : `<ul class="max-h-80 space-y-2 overflow-y-auto pr-1">${candidates
              .map((s) => {
                const block = Q.inviteBlock(s, quote);
                return (
                  `<li class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-themed px-3 py-2.5">` +
                  `<div class="min-w-0"><p class="truncate text-sm font-medium text-heading">${esc(s.name)}</p>` +
                  `<p class="mt-0.5 flex flex-wrap items-center gap-2">${supplierStatusPill(s.status)}${ratingStars(
                    Q.supplierRating(s.id, orders, now),
                    Q.supplierRatedCount(s.id, orders, now),
                    13
                  )}</p>` +
                  (block
                    ? `<p class="mt-1 text-xs font-medium text-error-600 dark:text-error-500">${t('invite.block.' + block, {
                        name: s.name,
                      })}</p>`
                    : '') +
                  `</div>` +
                  `<button type="button" data-action="invite-add" data-supplier="${s.id}" ${
                    block ? 'disabled' : ''
                  } class="flex h-8 items-center gap-1.5 rounded-lg bg-brand-500 px-3 text-xs font-medium text-white transition hover:bg-brand-600 disabled:cursor-not-allowed disabled:opacity-40">${icon(
                    'plus',
                    { size: 13 }
                  )}${t('invite.add')}</button></li>`
                );
              })
              .join('')}</ul>`;

      addSection =
        `<div><p class="mb-3 text-sm font-semibold text-heading">${t('invite.addTitle')}</p>` +
        `<div class="relative mb-3"><span class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted">${icon(
          'search',
          { size: 16 }
        )}</span><input data-invite-search value="${esc(search || '')}" placeholder="${esc(
          t('invite.searchPlaceholder')
        )}" class="focus-ring w-full rounded-lg border border-themed bg-transparent py-2 pr-3 pl-9 text-sm text-body"/></div>` +
        list +
        `</div>`;
    }

    return (
      `<div class="space-y-6"><div><p class="mb-3 text-sm font-semibold text-heading">${t('invite.invitedTitle', {
        count: invited.length,
      })}</p>${invitedList}</div>${addSection}</div>`
    );
  }

  /**
   * O formulário do portal do fornecedor. A proposta enviada aqui entra na
   * cotação e aparece no mapa comparativo da área de compras. Os totais por
   * linha e o total geral são recalculados por `wireBidForm()` a cada tecla,
   * sem regenerar o HTML — assim o campo nunca perde o foco.
   */
  function bidForm(quote, items, suppliers) {
    const eligible = suppliers.filter((s) => s.status !== 'suspenso');
    const termsOptions = Data.TERMS.map((term) => `<option value="${term}">${esc(t('terms.' + term))}</option>`).join('');
    const supplierOptions = eligible.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');

    const rows = quote.lines
      .map((line) => {
        const item = Q.itemById(items, line.itemId);
        return (
          `<tr class="border-b border-themed last:border-0" data-bid-row="${line.itemId}" data-qty="${line.qty}">` +
          `<td class="px-4 py-3"><span class="block font-medium text-heading">${esc(item ? item.name : '—')}</span>` +
          `<span class="block text-xs text-muted">${item ? esc(item.sku) : ''}</span></td>` +
          `<td class="px-4 py-3 text-right text-body">${fmtNumber(line.qty)} <span class="text-xs text-muted">${
            item ? t('units.' + item.unit, { count: line.qty }) : ''
          }</span></td>` +
          `<td class="px-4 py-3 text-right"><input type="text" inputmode="decimal" data-bid-price="${line.itemId}" placeholder="0,00" class="focus-ring w-28 rounded-lg border border-themed bg-transparent px-2 py-1.5 text-right text-sm text-body placeholder:text-muted"/></td>` +
          `<td class="px-4 py-3 text-right font-medium text-heading" data-bid-line-total="${line.itemId}">—</td>` +
          `</tr>`
        );
      })
      .join('');

    return (
      `<form id="bid-form" class="space-y-5">` +
      `<div class="grid gap-4 sm:grid-cols-3">` +
      `<div class="space-y-1.5"><label class="block text-sm font-medium text-heading" for="bid-supplier">${t(
        'bid.supplier'
      )}</label><select id="bid-supplier" class="focus-ring w-full rounded-lg border border-themed bg-transparent px-3 py-2.5 text-sm text-body">${supplierOptions}</select>` +
      `<p class="text-xs text-muted">${t('bid.supplierHint')}</p></div>` +
      `<div class="space-y-1.5"><label class="block text-sm font-medium text-heading" for="bid-lead">${t(
        'bid.leadDays'
      )}</label><input id="bid-lead" type="number" min="1" max="180" value="15" class="focus-ring w-full rounded-lg border border-themed bg-transparent px-3 py-2.5 text-sm text-body"/></div>` +
      `<div class="space-y-1.5"><label class="block text-sm font-medium text-heading" for="bid-terms">${t(
        'bid.terms'
      )}</label><select id="bid-terms" class="focus-ring w-full rounded-lg border border-themed bg-transparent px-3 py-2.5 text-sm text-body">${termsOptions}</select></div>` +
      `</div>` +
      `<div class="overflow-x-auto rounded-xl border border-themed"><table class="w-full min-w-max text-sm">` +
      `<thead><tr class="border-b border-themed text-xs tracking-wide text-muted uppercase">` +
      `<th class="px-4 py-2.5 text-left">${t('bid.item')}</th><th class="px-4 py-2.5 text-right">${t(
        'bid.qty'
      )}</th><th class="px-4 py-2.5 text-right">${t('bid.unitPrice')}</th><th class="px-4 py-2.5 text-right">${t(
        'bid.lineTotal'
      )}</th></tr></thead><tbody>${rows}</tbody>` +
      `<tfoot><tr class="border-t border-themed bg-gray-50 dark:bg-gray-900/40"><td colspan="3" class="px-4 py-3 text-right text-sm font-semibold text-heading">${t(
        'bid.total'
      )}</td><td class="px-4 py-3 text-right text-base font-bold text-heading" data-bid-total>${fmt(0)}</td></tr></tfoot>` +
      `</table></div>` +
      `<p class="hidden rounded-lg bg-error-50 px-4 py-2.5 text-sm text-error-600 dark:bg-error-500/15 dark:text-error-500" data-bid-error>${t(
        'bid.error'
      )}</p>` +
      `<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">` +
      `<p class="text-xs text-muted" data-bid-partial>${t('bid.partialHint', { covered: 0, total: quote.lines.length })}</p>` +
      `<button type="submit" class="flex h-11 items-center justify-center gap-2 rounded-lg bg-brand-500 px-6 text-sm font-semibold text-white transition hover:bg-brand-600">${icon(
        'send',
        { size: 16 }
      )}${t('bid.submit')}</button></div>` +
      `</form>`
    );
  }

  /** Liga o formulário do portal — total ao vivo, sem regenerar o HTML. */
  function wireBidForm(form, quote, onSubmit) {
    function parsePrice(el) {
      return Number(String(el.value || '').replace(',', '.')) || 0;
    }

    function refresh() {
      let total = 0;
      let covered = 0;
      quote.lines.forEach((line) => {
        const input = form.querySelector(`[data-bid-price="${line.itemId}"]`);
        const cell = form.querySelector(`[data-bid-line-total="${line.itemId}"]`);
        const price = input ? parsePrice(input) : 0;
        if (price > 0) {
          covered++;
          total += price * line.qty;
          if (cell) cell.textContent = fmt(price * line.qty);
        } else if (cell) {
          cell.textContent = '—';
        }
      });
      const totalEl = form.querySelector('[data-bid-total]');
      if (totalEl) totalEl.textContent = fmt(total);
      const partialEl = form.querySelector('[data-bid-partial]');
      if (partialEl) partialEl.textContent = t('bid.partialHint', { covered, total: quote.lines.length });
    }

    form.addEventListener('input', refresh);
    refresh();

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const errorEl = form.querySelector('[data-bid-error]');
      const supplierId = Number(form.querySelector('#bid-supplier').value) || 0;
      const leadDays = Math.max(1, Number(form.querySelector('#bid-lead').value) || 1);
      const terms = form.querySelector('#bid-terms').value;
      const prices = quote.lines
        .map((line) => {
          const input = form.querySelector(`[data-bid-price="${line.itemId}"]`);
          return { itemId: line.itemId, unitPrice: input ? parsePrice(input) : 0 };
        })
        .filter((p) => p.unitPrice > 0);

      if (!prices.length || !supplierId) {
        if (errorEl) errorEl.classList.remove('hidden');
        return;
      }
      if (errorEl) errorEl.classList.add('hidden');
      onSubmit({ supplierId, leadDays, terms, prices });
      quote.lines.forEach((line) => {
        const input = form.querySelector(`[data-bid-price="${line.itemId}"]`);
        if (input) input.value = '';
      });
      refresh();
    });
  }

  // ============================================================
  // Diálogos — o modal é montado num host único e some ao fechar
  // ============================================================
  const MODAL_SIZE = { sm: 'max-w-sm', md: 'max-w-md', lg: 'max-w-2xl', xl: 'max-w-4xl' };

  function dialogHost() {
    let host = document.getElementById('pr-dialog-host');
    if (!host) {
      host = document.createElement('div');
      host.id = 'pr-dialog-host';
      document.body.appendChild(host);
    }
    return host;
  }

  function dialogOpen() {
    const host = document.getElementById('pr-dialog-host');
    return !!(host && host.firstElementChild);
  }

  function closeDialog() {
    const host = document.getElementById('pr-dialog-host');
    if (host) host.innerHTML = '';
    document.body.style.overflow = '';
  }

  /**
   * mountDialog(opts) — opts: { title, subtitle, size, body, footer, onMount(api) }
   * `api` traz { root, body, close, setBody(html), $ , $$ }. `setBody` troca só
   * `data-dialog-body` — o `<footer>` SOBREVIVE e precisa da guarda `bound`
   * quando o chamador o rewire depois de um `setBody`.
   */
  function mountDialog(opts) {
    const host = dialogHost();
    const size = MODAL_SIZE[opts.size] || MODAL_SIZE.md;
    host.innerHTML =
      `<div class="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-gray-900/60 p-4 backdrop-blur-sm sm:items-center" data-dialog>` +
      `<div class="surface-card my-auto w-full ${size} overflow-hidden rounded-2xl border shadow-theme-xl">` +
      `<header class="flex items-start justify-between gap-3 border-b border-themed px-5 py-4"><div class="min-w-0">` +
      `<h3 class="text-base font-semibold text-heading">${esc(opts.title || '')}</h3>` +
      (opts.subtitle ? `<p class="mt-0.5 truncate text-xs text-muted">${esc(opts.subtitle)}</p>` : '') +
      `</div><button type="button" data-dialog-close class="shrink-0 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200" aria-label="${esc(
        t('common.cancel')
      )}">${icon('x', { size: 20 })}</button></header>` +
      `<div class="max-h-[70vh] overflow-y-auto px-5 py-5" data-dialog-body>${opts.body || ''}</div>` +
      (opts.footer
        ? `<footer class="flex flex-wrap items-center justify-end gap-2 border-t border-themed px-5 py-3">${opts.footer}</footer>`
        : '') +
      `</div></div>`;

    document.body.style.overflow = 'hidden';
    const root = host.firstElementChild;
    root.addEventListener('click', (e) => {
      if (e.target === root) closeDialog();
    });
    root.querySelectorAll('[data-dialog-close]').forEach((b) => b.addEventListener('click', closeDialog));

    const api = {
      root,
      body: root.querySelector('[data-dialog-body]'),
      close: closeDialog,
      $(sel) {
        return root.querySelector(sel);
      },
      $$(sel) {
        return Array.from(root.querySelectorAll(sel));
      },
      setBody(html) {
        api.body.innerHTML = html;
      },
    };
    if (opts.onMount) opts.onMount(api);
    return api;
  }

  function cancelButton() {
    return `<button type="button" data-dialog-close class="rounded-lg border border-themed px-4 py-2 text-sm font-medium text-body transition hover:bg-gray-50 dark:hover:bg-gray-800">${t(
      'common.cancel'
    )}</button>`;
  }
  function submitButton(label, attrs) {
    return `<button type="button" ${attrs || ''} class="flex items-center gap-2 rounded-lg bg-brand-500 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-600 disabled:cursor-not-allowed disabled:opacity-50">${label}</button>`;
  }
  function errorBox(message) {
    if (!message) return '';
    return (
      `<p class="flex items-start gap-2 rounded-lg bg-error-50 px-3 py-2 text-sm text-error-600 dark:bg-error-500/15 dark:text-error-500">` +
      icon('alert-triangle', { size: 16, className: 'mt-0.5 shrink-0' }) +
      `<span class="min-w-0">${esc(message)}</span></p>`
    );
  }
  function field(label, id, inner, hint) {
    return (
      `<div class="min-w-0"><label class="mb-1.5 block text-sm font-medium text-heading" for="${id}">${label}</label>` +
      inner +
      (hint ? `<p class="mt-1 text-xs text-muted">${hint}</p>` : '') +
      `</div>`
    );
  }

  // ============================================================
  // Drawer — porta o React Drawer (ficha do fornecedor)
  // ============================================================
  function drawerHost() {
    let host = document.getElementById('pr-drawer-host');
    if (!host) {
      host = document.createElement('div');
      host.id = 'pr-drawer-host';
      document.body.appendChild(host);
    }
    return host;
  }
  function closeDrawer() {
    const host = document.getElementById('pr-drawer-host');
    if (host) host.innerHTML = '';
  }
  function mountDrawer(opts) {
    const host = drawerHost();
    host.innerHTML =
      `<div class="fixed inset-0 z-[70]">` +
      `<div class="absolute inset-0 bg-gray-900/50" data-drawer-close></div>` +
      `<aside class="surface-card absolute right-0 top-0 flex h-full w-full max-w-lg flex-col border-l shadow-theme-xl" role="dialog">` +
      `<div class="flex items-start justify-between border-b border-themed px-5 py-4"><div>` +
      (opts.title ? `<h2 class="text-lg font-semibold text-heading">${esc(opts.title)}</h2>` : '') +
      (opts.subtitle ? `<p class="mt-0.5 text-xs text-muted">${esc(opts.subtitle)}</p>` : '') +
      `</div><button type="button" data-drawer-close class="flex h-9 w-9 items-center justify-center rounded-full text-muted hover:text-heading" aria-label="Fechar">${icon(
        'x',
        { size: 20 }
      )}</button></div>` +
      `<div class="flex-1 overflow-y-auto px-5 py-4" data-drawer-body>${opts.body || ''}</div>` +
      (opts.footer ? `<div class="border-t border-themed px-5 py-4" data-drawer-footer>${opts.footer}</div>` : '') +
      `</aside></div>`;

    const root = host.firstElementChild;
    root.querySelectorAll('[data-drawer-close]').forEach((b) => b.addEventListener('click', closeDrawer));
    const api = {
      root,
      body: root.querySelector('[data-drawer-body]'),
      $(sel) {
        return root.querySelector(sel);
      },
      $$(sel) {
        return Array.from(root.querySelectorAll(sel));
      },
    };
    if (opts.onMount) opts.onMount(api);
    return api;
  }

  // ============================================================
  // Diálogo: aprovar / recusar requisição
  // ============================================================
  function openDecisionDialog(request, acting, decision, onDone) {
    const isReject = decision === 'reject';
    mountDialog({
      title: isReject ? t('requests.rejectTitle') : t('requests.approveTitle'),
      subtitle: request.code,
      footer:
        cancelButton() +
        submitButton(
          isReject ? t('requests.reject') : t('requests.approve'),
          `id="decision-confirm" class="${isReject ? '!bg-error-500 hover:!bg-error-600' : '!bg-success-500 hover:!bg-success-600'}"`
        ),
      body:
        `<div class="space-y-4">` +
        `<p class="text-sm text-muted">${t('requests.decisionAs', {
          name: acting ? acting.name : '—',
          role: acting ? t('roles.' + acting.role) : '—',
        })}</p>` +
        `<div class="space-y-1.5"><label class="block text-sm font-medium text-heading" for="dec-note">${t(
          'requests.decisionNote'
        )}</label><textarea id="dec-note" rows="3" placeholder="${esc(
          t('requests.decisionNotePlaceholder')
        )}" class="focus-ring w-full rounded-lg border border-themed bg-transparent px-3.5 py-2.5 text-sm text-body placeholder:text-muted"></textarea></div>` +
        `</div>`,
      onMount(api) {
        api.$('#decision-confirm').addEventListener('click', () => {
          const note = api.$('#dec-note').value.trim();
          const res = isReject ? PR.rejectRequest(request.id, acting.id, note) : PR.approveRequest(request.id, acting.id, note);
          closeDialog();
          onDone(res, decision);
        });
      },
    });
  }

  // ============================================================
  // Diálogo: gerar cotação a partir de uma requisição aprovada
  // ============================================================
  function openQuoteFromRequestDialog(request, mainCategoryId, suggested, onDone) {
    let picked = suggested.slice(0, 3).map((s) => s.id);

    function candidatesHtml() {
      if (!suggested.length) {
        return `<p class="rounded-lg border border-dashed border-themed px-4 py-5 text-center text-xs text-muted">${t(
          'quotes.noSuppliers'
        )}</p>`;
      }
      return `<ul class="max-h-64 space-y-2 overflow-y-auto pr-1">${suggested
        .map((s) => {
          const on = picked.indexOf(s.id) !== -1;
          return (
            `<li><button type="button" data-pick-supplier="${s.id}" class="flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition ${
              on ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10' : 'border-themed hover:bg-gray-50 dark:hover:bg-gray-800'
            }"><span class="min-w-0 flex-1"><span class="block truncate text-sm font-medium text-heading">${esc(
              s.name
            )}</span><span class="block text-xs text-muted">${t('supplierStatus.' + s.status)} · ${esc(s.contact.city)}/${esc(
              s.contact.state
            )}</span></span>${on ? icon('check-circle', { size: 17, className: 'text-brand-500' }) : ''}</button></li>`
          );
        })
        .join('')}</ul>`;
    }

    const dlg = mountDialog({
      title: t('quotes.openTitle'),
      subtitle: request.code,
      size: 'lg',
      footer:
        cancelButton() +
        submitButton(icon('scale', { size: 16 }) + t('quotes.openConfirm'), 'id="quote-confirm"'),
      body:
        `<div class="space-y-5">` +
        `<div class="space-y-1.5"><label class="block text-sm font-medium text-heading" for="q-title">${t(
          'quotes.objectLabel'
        )}</label><input id="q-title" value="${esc(request.justification)}" class="focus-ring h-11 w-full rounded-lg border border-themed bg-transparent px-3.5 text-sm text-body"/></div>` +
        `<div class="space-y-1.5"><label class="block text-sm font-medium text-heading" for="q-days">${t(
          'quotes.daysLabel'
        )}</label><input id="q-days" type="number" min="1" max="60" value="7" class="focus-ring h-11 w-32 rounded-lg border border-themed bg-transparent px-3.5 text-sm text-body"/></div>` +
        `<div><p class="mb-2 text-sm font-medium text-heading">${t('quotes.pickSuppliers')}</p>` +
        `<p class="mb-3 text-xs text-muted">${t('quotes.pickSuppliersHint')}</p><div data-pick-list>${candidatesHtml()}</div></div>` +
        `</div>`,
      onMount(api) {
        function refreshPicks() {
          api.$('[data-pick-list]').innerHTML = candidatesHtml();
          wirePicks();
        }
        function wirePicks() {
          api.$$('[data-pick-supplier]').forEach((btn) => {
            btn.addEventListener('click', () => {
              const id = Number(btn.getAttribute('data-pick-supplier'));
              picked = picked.indexOf(id) !== -1 ? picked.filter((x) => x !== id) : picked.concat([id]);
              refreshPicks();
              updateConfirmState();
            });
          });
        }
        function updateConfirmState() {
          api.$('#quote-confirm').disabled = picked.length === 0;
        }
        wirePicks();
        updateConfirmState();

        api.$('#quote-confirm').addEventListener('click', () => {
          const title = api.$('#q-title').value.trim() || request.justification;
          const days = Math.max(1, Number(api.$('#q-days').value) || 1);
          const res = PR.openQuote({ title, categoryId: mainCategoryId, requestIds: [request.id], supplierIds: picked, days });
          closeDialog();
          onDone(res);
        });
      },
    });
    return dlg;
  }

  // ============================================================
  // Diálogo: escolher vencedor da cotação
  // ============================================================
  function openWinnerDialog(quote, suppliers, supplierId, onDone) {
    const map = Q.comparisonMap(quote);
    const column = map.columns.find((c) => c.supplierId === supplierId);
    const supplier = Q.supplierById(suppliers, supplierId);
    const cheapest = Q.supplierById(suppliers, map.cheapestSupplierId);
    const isCheapest = map.cheapestSupplierId !== null && map.cheapestSupplierId === supplierId;
    const extra = column && map.cheapestTotal !== null && column.complete ? column.total - map.cheapestTotal : null;

    mountDialog({
      title: t('winner.title'),
      subtitle: supplier ? supplier.name : '',
      size: 'lg',
      footer: cancelButton() + submitButton(icon('trophy', { size: 16 }) + t('winner.confirm'), 'id="winner-confirm"'),
      body:
        `<div class="space-y-5">` +
        `<div class="grid gap-3 sm:grid-cols-3">` +
        `<div class="rounded-xl border border-themed p-3"><p class="text-xs text-muted">${t('winner.chosenTotal')}</p>` +
        `<p class="mt-1 text-lg font-bold text-heading">${
          column && column.complete ? fmt(column.total) : t('map.incompleteTotal')
        }</p></div>` +
        `<div class="rounded-xl border border-themed p-3"><p class="text-xs text-muted">${t('winner.cheapestTotal')}</p>` +
        `<p class="mt-1 text-lg font-bold text-heading">${map.cheapestTotal !== null ? fmt(map.cheapestTotal) : '—'}</p>` +
        `<p class="mt-0.5 text-xs text-muted">${esc(cheapest ? cheapest.name : '—')}</p></div>` +
        `<div class="rounded-xl border border-themed p-3"><p class="text-xs text-muted">${t('winner.leadTerms')}</p>` +
        `<p class="mt-1 text-sm font-semibold text-heading">${t('map.lead', { count: column ? column.leadDays : 0 })}</p>` +
        `<p class="mt-0.5 text-xs text-muted">${column && column.terms ? t('terms.' + column.terms) : t('map.noTerms')}</p></div>` +
        `</div>` +
        (isCheapest
          ? `<p class="flex items-start gap-2 rounded-lg bg-success-50 px-4 py-3 text-sm text-success-700 dark:bg-success-500/15 dark:text-success-500">${icon(
              'check-circle',
              { size: 16, className: 'mt-0.5' }
            )}${t('winner.cheapestHint')}</p>`
          : `<p class="flex items-start gap-2 rounded-lg bg-warning-50 px-4 py-3 text-sm text-warning-700 dark:bg-warning-500/15 dark:text-warning-500">${icon(
              'alert-triangle',
              { size: 16, className: 'mt-0.5' }
            )}${extra !== null ? t('winner.notCheapestHint', { value: fmt(extra) }) : t('winner.notCheapestHintPlain')}</p>`) +
        `<div class="space-y-1.5"><label class="block text-sm font-medium text-heading" for="winner-note">${
          isCheapest ? t('winner.noteOptional') : t('winner.noteRequired')
        }</label><textarea id="winner-note" rows="3" placeholder="${esc(
          t('winner.notePlaceholder')
        )}" class="focus-ring w-full rounded-lg border border-themed bg-transparent px-3.5 py-2.5 text-sm text-body placeholder:text-muted"></textarea>` +
        `<p class="hidden text-xs text-error-500" data-winner-error>${t('winner.noteError')}</p></div>` +
        `</div>`,
      onMount(api) {
        const textarea = api.$('#winner-note');
        const errorEl = api.$('[data-winner-error]');
        api.$('#winner-confirm').addEventListener('click', () => {
          const note = textarea.value;
          if (!isCheapest && !note.trim()) {
            textarea.classList.add('border-error-500');
            if (errorEl) errorEl.classList.remove('hidden');
            return;
          }
          closeDialog();
          onDone(supplierId, note);
        });
      },
    });
  }

  // ============================================================
  // Diálogo: registrar recebimento (parcial)
  // ============================================================
  function openReceiveDialog(order, items, onDone) {
    const progress = Q.orderProgress(order);
    // Sugere o saldo em aberto: o caso comum é receber o que falta.
    const entries = {};
    progress.rows.forEach((r) => {
      entries[r.itemId] = r.pending;
    });

    const rows = progress.rows
      .map((row) => {
        const item = Q.itemById(items, row.itemId);
        return (
          `<tr class="border-b border-themed last:border-0"><td class="px-2 py-2.5">` +
          `<span class="block font-medium text-heading">${esc(item ? item.name : '—')}</span>` +
          `<span class="block text-xs text-muted">${item ? esc(item.sku) : ''}</span></td>` +
          `<td class="px-2 py-2.5 text-right text-body">${fmtNumber(row.ordered)}</td>` +
          `<td class="px-2 py-2.5 text-right text-body">${fmtNumber(row.received)}</td>` +
          `<td class="px-2 py-2.5 text-right font-medium ${
            row.pending > 0 ? 'text-warning-600 dark:text-warning-500' : 'text-success-600'
          }">${fmtNumber(row.pending)}</td>` +
          `<td class="px-2 py-2.5 text-right"><input type="number" min="0" max="${row.pending}" ${
            row.pending === 0 ? 'disabled' : ''
          } value="${entries[row.itemId]}" data-receive-qty="${row.itemId}" data-pending="${
            row.pending
          }" class="focus-ring w-24 rounded-lg border border-themed bg-transparent px-2 py-1.5 text-right text-sm text-body disabled:opacity-40"/></td></tr>`
        );
      })
      .join('');

    mountDialog({
      title: t('receive.title'),
      subtitle: t('receive.subtitle', { code: order.code, date: fmtDate(order.dueAt) }),
      size: 'lg',
      footer: cancelButton() + submitButton(icon('inbox', { size: 16 }) + t('receive.confirm'), 'id="receive-confirm"'),
      body:
        `<div class="space-y-4"><div class="overflow-x-auto"><table class="w-full min-w-max text-sm">` +
        `<thead><tr class="border-b border-themed text-xs tracking-wide text-muted uppercase">` +
        `<th class="px-2 py-2 text-left">${t('receive.item')}</th><th class="px-2 py-2 text-right">${t(
          'receive.ordered'
        )}</th><th class="px-2 py-2 text-right">${t('receive.already')}</th><th class="px-2 py-2 text-right">${t(
          'receive.pending'
        )}</th><th class="px-2 py-2 text-right">${t('receive.now')}</th></tr></thead><tbody>${rows}</tbody></table></div>` +
        `<p class="flex items-start gap-2 rounded-lg bg-brand-50 px-4 py-3 text-xs text-brand-700 dark:bg-brand-500/10 dark:text-brand-400">${icon(
          'info',
          { size: 14, className: 'mt-0.5' }
        )}${t('receive.hint')}</p></div>`,
      onMount(api) {
        const confirmBtn = api.$('#receive-confirm');
        api.$$('[data-receive-qty]').forEach((input) => {
          input.addEventListener('input', () => {
            const pending = Number(input.getAttribute('data-pending'));
            const value = Math.max(0, Math.min(pending, Number(input.value) || 0));
            entries[Number(input.getAttribute('data-receive-qty'))] = value;
          });
        });
        confirmBtn.addEventListener('click', () => {
          const list = progress.rows
            .map((r) => ({ itemId: r.itemId, qty: Math.min(entries[r.itemId] || 0, r.pending) }))
            .filter((e) => e.qty > 0);
          closeDialog();
          onDone(list);
        });
      },
    });
  }

  // ============================================================
  // Diálogo: avaliar pedido recebido
  // ============================================================
  function openRateDialog(order, onDone) {
    let rating = order.rating || 5;

    function starsMarkup() {
      return [1, 2, 3, 4, 5]
        .map(
          (n) =>
            `<button type="button" data-rate-star="${n}" class="${
              n <= rating ? 'text-warning-500' : 'text-gray-300 dark:text-gray-600'
            }">${icon('star', { size: 30, strokeWidth: n <= rating ? 2.4 : 1.8 })}</button>`
        )
        .join('');
    }

    mountDialog({
      title: t('orders.rateTitle'),
      subtitle: order.code,
      footer: cancelButton() + submitButton(t('common.save'), 'id="rate-confirm"'),
      body:
        `<div class="space-y-4"><p class="text-sm text-muted">${t('orders.rateHint')}</p>` +
        `<div class="flex items-center justify-center gap-3 py-2" data-rate-stars>${starsMarkup()}</div>` +
        `<p class="text-center text-xs text-muted" data-rate-label>${t('orders.ratingLabel.' + rating)}</p></div>`,
      onMount(api) {
        function wireStars() {
          api.$$('[data-rate-star]').forEach((btn) => {
            btn.addEventListener('click', () => {
              rating = Number(btn.getAttribute('data-rate-star'));
              api.$('[data-rate-stars]').innerHTML = starsMarkup();
              api.$('[data-rate-label]').textContent = t('orders.ratingLabel.' + rating);
              wireStars();
            });
          });
        }
        wireStars();
        api.$('#rate-confirm').addEventListener('click', () => {
          closeDialog();
          onDone(rating);
        });
      },
    });
  }

  // ============================================================
  // Diálogo: nova requisição — catálogo + carrinho (Cart)
  // ============================================================
  function openRequestDialog(onDone) {
    let search = '';
    let categoryId = 0;

    function renderBody() {
      const st = PR.get();
      const cart = Cart.get();
      const term = search.trim().toLowerCase();
      const catalog = st.items
        .filter((i) => categoryId === 0 || i.categoryId === categoryId)
        .filter((i) => !term || i.name.toLowerCase().indexOf(term) !== -1 || i.sku.toLowerCase().indexOf(term) !== -1)
        .slice(0, 40);

      const value = cart.lines.reduce((s, l) => {
        const item = Q.itemById(st.items, l.itemId);
        return s + (item ? item.refPrice : 0) * l.qty;
      }, 0);
      const chain = Q.requiredRoles(value, st.members);
      const costCenter = st.costCenters.find((c) => c.id === cart.costCenterId);
      const budget = costCenter ? Q.budgetState(costCenter, st.requests, st.orders, st.quotes, st.items) : null;
      const willExceed = budget ? budget.committed + value > budget.budget : false;

      const catalogList =
        catalog.length === 0
          ? emptyState({ icon: 'package', title: t('requests.noItems'), description: t('requests.noItemsDesc') })
          : `<ul class="max-h-72 space-y-1.5 overflow-y-auto pr-1">${catalog
              .map(
                (item) =>
                  `<li class="flex items-center justify-between gap-3 rounded-lg border border-themed px-3 py-2">` +
                  `<div class="min-w-0"><p class="truncate text-sm font-medium text-heading">${esc(item.name)}</p>` +
                  `<p class="text-xs text-muted">${esc(item.sku)} · ${fmt(item.refPrice)} / ${t('units.' + item.unit, {
                    count: 1,
                  })}</p></div>` +
                  `<button type="button" data-req-add="${item.id}" aria-label="${esc(
                    t('requests.addItem')
                  )}" class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-500 text-white transition hover:bg-brand-600">${icon(
                    'plus',
                    { size: 15 }
                  )}</button></li>`
              )
              .join('')}</ul>`;

      const cartList =
        cart.lines.length === 0
          ? `<p class="rounded-lg border border-dashed border-themed px-4 py-6 text-center text-xs text-muted">${t(
              'requests.linesEmpty'
            )}</p>`
          : `<ul class="max-h-52 space-y-1.5 overflow-y-auto pr-1">${cart.lines
              .map((l) => {
                const item = Q.itemById(st.items, l.itemId);
                return (
                  `<li class="flex items-center gap-2 rounded-lg border border-themed px-3 py-2">` +
                  `<div class="min-w-0 flex-1"><p class="truncate text-sm font-medium text-heading">${esc(
                    item ? item.name : '—'
                  )}</p><p class="text-xs text-muted">${fmt((item ? item.refPrice : 0) * l.qty)}</p></div>` +
                  `<input type="number" min="1" value="${l.qty}" data-req-qty="${l.itemId}" class="focus-ring w-20 rounded-lg border border-themed bg-transparent px-2 py-1.5 text-right text-sm text-body"/>` +
                  `<button type="button" data-req-remove="${l.itemId}" aria-label="${esc(
                    t('common.delete')
                  )}" class="text-gray-400 transition hover:text-error-500">${icon('trash', { size: 16 })}</button></li>`
                );
              })
              .join('')}</ul>`;

      const categoryOptions =
        `<option value="0">${t('common.all')}</option>` +
        st.categories.map((c) => `<option value="${c.id}" ${categoryId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
      const costCenterOptions = st.costCenters
        .map(
          (c) => `<option value="${c.id}" ${c.id === cart.costCenterId ? 'selected' : ''}>${esc(c.code)} · ${esc(c.name)}</option>`
        )
        .join('');

      return (
        `<div class="grid gap-6 lg:grid-cols-2">` +
        `<div><p class="mb-3 text-sm font-semibold text-heading">${t('requests.catalog')}</p>` +
        `<div class="mb-3 flex flex-col gap-2 sm:flex-row">` +
        `<div class="relative flex-1"><span class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted">${icon(
          'search',
          { size: 16 }
        )}</span><input data-req-search value="${esc(search)}" placeholder="${esc(
          t('requests.searchItem')
        )}" class="focus-ring w-full rounded-lg border border-themed bg-transparent py-2 pr-3 pl-9 text-sm text-body"/></div>` +
        `<select data-req-category class="focus-ring rounded-lg border border-themed bg-transparent px-3 py-2 text-sm text-body">${categoryOptions}</select>` +
        `</div>${catalogList}</div>` +
        `<div class="space-y-4">` +
        `<div><p class="mb-3 text-sm font-semibold text-heading">${t('requests.linesTitle', { count: cart.lines.length })}</p>${cartList}</div>` +
        `<div class="grid gap-3 sm:grid-cols-2">` +
        `<div class="space-y-1.5"><label class="block text-sm font-medium text-heading" for="rq-cc">${t(
          'requests.costCenter'
        )}</label><select id="rq-cc" data-req-cc class="focus-ring w-full rounded-lg border border-themed bg-transparent px-3 py-2.5 text-sm text-body">${costCenterOptions}</select></div>` +
        `<div class="space-y-1.5"><label class="block text-sm font-medium text-heading" for="rq-date">${t(
          'requests.neededBy'
        )}</label><input id="rq-date" type="date" value="${esc(
          cart.neededBy.slice(0, 10)
        )}" data-req-date class="focus-ring w-full rounded-lg border border-themed bg-transparent px-3 py-2.5 text-sm text-body"/></div>` +
        `</div>` +
        `<div class="space-y-1.5"><label class="block text-sm font-medium text-heading" for="rq-just">${t(
          'requests.justification'
        )}</label><textarea id="rq-just" data-req-just rows="3" placeholder="${esc(
          t('requests.justificationPlaceholder')
        )}" class="focus-ring w-full rounded-lg border border-themed bg-transparent px-3.5 py-2.5 text-sm text-body placeholder:text-muted">${esc(
          cart.justification
        )}</textarea></div>` +
        `<div class="rounded-xl border border-themed p-4">` +
        `<div class="flex items-baseline justify-between gap-2"><span class="text-sm text-muted">${t(
          'requests.estimated'
        )}</span><span class="text-lg font-bold text-heading">${fmt(value)}</span></div>` +
        `<p class="mt-2 text-xs text-muted">${t('requests.chainPreview', { roles: chain.map((r) => t('roles.' + r)).join(' → ') })}</p>` +
        (willExceed && budget
          ? `<p class="mt-3 flex items-start gap-2 rounded-lg bg-warning-50 px-3 py-2 text-xs font-medium text-warning-700 dark:bg-warning-500/15 dark:text-warning-500">${icon(
              'alert-triangle',
              { size: 14, className: 'mt-px' }
            )}${t('requests.budgetWarning', {
              code: costCenter ? costCenter.code : '',
              value: fmt(budget.committed + value - budget.budget),
            })}</p>`
          : '') +
        `</div></div></div>`
      );
    }

    function invalidNow() {
      const cart = Cart.get();
      return cart.lines.length === 0 || !cart.justification.trim();
    }

    function updateFooterState(api) {
      const invalid = invalidNow();
      const a = api.$('[data-req-save-draft]');
      if (a) a.disabled = invalid;
      const b = api.$('[data-req-send]');
      if (b) b.disabled = invalid;
    }

    /**
     * O rodapé SOBREVIVE a `setBody()` (só o corpo é trocado). Ligar os
     * cliques dele a cada tecla digitada na busca dispararia a mesma ação
     * várias vezes — por isso a guarda `bound` só liga uma vez.
     */
    function wireFooterOnce(api) {
      if (api.root.dataset.reqFooterBound === '1') return;
      api.root.dataset.reqFooterBound = '1';
      const saveDraft = api.$('[data-req-save-draft]');
      if (saveDraft) saveDraft.addEventListener('click', () => submit(false));
      const send = api.$('[data-req-send]');
      if (send) send.addEventListener('click', () => submit(true));
    }

    function wireBody(api) {
      const searchInput = api.$('[data-req-search]');
      if (searchInput) {
        searchInput.addEventListener('input', (e) => {
          const caret = e.target.selectionStart;
          search = e.target.value;
          refresh();
          const next = api.$('[data-req-search]');
          if (next) {
            next.focus();
            try {
              next.setSelectionRange(caret, caret);
            } catch (_) {}
          }
        });
      }
      const catSelect = api.$('[data-req-category]');
      if (catSelect) catSelect.addEventListener('change', (e) => { categoryId = Number(e.target.value); refresh(); });
      api.$$('[data-req-add]').forEach((btn) =>
        btn.addEventListener('click', () => { Cart.add(Number(btn.getAttribute('data-req-add')), 1); refresh(); })
      );
      api.$$('[data-req-qty]').forEach((inp) =>
        inp.addEventListener('change', (e) => {
          Cart.setQty(Number(inp.getAttribute('data-req-qty')), Math.max(1, Number(e.target.value) || 1));
          refresh();
        })
      );
      api.$$('[data-req-remove]').forEach((btn) =>
        btn.addEventListener('click', () => { Cart.remove(Number(btn.getAttribute('data-req-remove'))); refresh(); })
      );
      const ccSelect = api.$('[data-req-cc]');
      if (ccSelect) ccSelect.addEventListener('change', (e) => { Cart.setCostCenter(Number(e.target.value)); refresh(); });
      const dateInput = api.$('[data-req-date]');
      if (dateInput) dateInput.addEventListener('change', (e) => Cart.setNeededBy(e.target.value));
      const justInput = api.$('[data-req-just]');
      if (justInput) {
        justInput.addEventListener('input', () => {
          Cart.setJustification(justInput.value);
          updateFooterState(api);
        });
      }
      // `api` e `dlg` são o mesmo objeto — mas só `api` já existe neste ponto.
      // `wireBody` roda de novo dentro de `onMount`, ANTES de `const dlg =
      // mountDialog(...)` terminar de atribuir; referenciar `dlg` aqui (fora de
      // um handler) cai na TDZ do `const` e derruba o diálogo inteiro.
      updateFooterState(api);
    }

    function refresh() {
      dlg.setBody(renderBody());
      wireBody(dlg);
      wireFooterOnce(dlg);
    }

    function submit(submitForApproval) {
      if (invalidNow()) {
        notify(t('requests.dialogInvalid'), 'error');
        return;
      }
      const cart = Cart.get();
      const created = PR.addRequest({
        requesterId: PR.get().actingMemberId,
        costCenterId: cart.costCenterId,
        neededBy: new Date(cart.neededBy.slice(0, 10) + 'T09:00:00').toISOString(),
        justification: cart.justification.trim(),
        lines: cart.lines.map((l) => Object.assign({}, l)),
        submit: submitForApproval,
      });
      Cart.clear();
      closeDialog();
      onDone(created, submitForApproval);
    }

    const dlg = mountDialog({
      title: t('requests.dialogTitle'),
      subtitle: t('requests.dialogSubtitle'),
      size: 'xl',
      body: renderBody(),
      footer:
        `<button type="button" data-req-save-draft class="rounded-lg border border-themed px-4 py-2 text-sm font-medium text-body transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-gray-800">${t(
          'requests.saveDraft'
        )}</button>` +
        `<button type="button" data-req-send class="flex items-center gap-2 rounded-lg bg-brand-500 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-600 disabled:cursor-not-allowed disabled:opacity-50">${icon(
          'send',
          { size: 16 }
        )}${t('requests.sendForApproval')}</button>`,
      onMount(api) {
        wireBody(api);
        wireFooterOnce(api);
      },
    });
  }

  // ============================================================
  // Chrome: navbar / rodapé do portal público
  // ============================================================
  const PUBLIC_LINKS = [
    { href: 'index.html', key: 'nav.home' },
    { href: 'oportunidades.html', key: 'nav.opportunities' },
    { href: 'cadastro-fornecedor.html', key: 'nav.signup' },
    { href: 'politica.html', key: 'nav.policy' },
  ];

  function here() {
    return window.location.pathname.split('/').pop() || 'index.html';
  }

  function renderPublicNavbar() {
    const dark = UIState.get().darkMode;
    const isAuth = Auth.isAuthenticated();
    const page = here();

    const linkCls = (active) =>
      `rounded-lg px-3 py-2 text-sm font-medium transition ${
        active ? 'text-brand-600 dark:text-brand-400' : 'text-body hover:text-heading'
      }`;

    const links = PUBLIC_LINKS.map((l) => `<a href="${l.href}" class="${linkCls(page === l.href)}">${t(l.key)}</a>`).join('');
    const mobileLinks = PUBLIC_LINKS.map(
      (l) =>
        `<a href="${l.href}" class="rounded-lg px-3 py-2.5 text-sm font-medium text-body hover:bg-gray-50 dark:hover:bg-gray-800">${t(
          l.key
        )}</a>`
    ).join('');

    const account = isAuth
      ? `<a href="app.html" class="hidden h-10 items-center rounded-lg bg-brand-500 px-4 text-sm font-medium text-white transition hover:bg-brand-600 sm:flex">${t(
          'nav.dashboard'
        )}</a>`
      : `<a href="login.html" class="hidden h-10 items-center rounded-lg border border-themed px-4 text-sm font-medium text-body transition hover:bg-gray-50 dark:hover:bg-gray-800 sm:flex">${t(
          'nav.login'
        )}</a>` +
        `<a href="cadastro-fornecedor.html" class="hidden h-10 items-center gap-2 rounded-lg bg-brand-500 px-4 text-sm font-medium text-white transition hover:bg-brand-600 sm:flex">${icon(
          'handshake',
          { size: 16 }
        )}${t('nav.becomeSupplier')}</a>`;

    const mobileAccount = isAuth
      ? `<a href="app.html" class="flex h-11 items-center justify-center rounded-lg bg-brand-500 text-sm font-medium text-white">${t(
          'nav.dashboard'
        )}</a>`
      : `<a href="login.html" class="flex h-11 items-center justify-center rounded-lg border border-themed text-sm font-medium text-body">${t(
          'nav.login'
        )}</a>` +
        `<a href="cadastro-fornecedor.html" class="flex h-11 items-center justify-center rounded-lg bg-brand-500 text-sm font-medium text-white">${t(
          'nav.becomeSupplier'
        )}</a>`;

    return (
      `<div class="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6 lg:px-8">` +
      `<a href="index.html" class="flex min-w-0 items-center gap-2.5"><span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-500 text-white shadow-theme-md">${icon(
        'package',
        { size: 18 }
      )}</span><span class="truncate text-lg font-bold text-heading">${t('brand')}</span></a>` +
      `<nav class="ml-6 hidden items-center gap-1 lg:flex">${links}</nav>` +
      `<div class="ml-auto flex items-center gap-1 sm:gap-2">` +
      `<button type="button" data-action="toggle-dark" aria-label="${esc(
        t('common.theme')
      )}" class="flex h-10 w-10 items-center justify-center rounded-full border border-themed text-body transition hover:bg-gray-50 dark:hover:bg-gray-800">${icon(
        dark ? 'sun' : 'moon',
        { size: 18 }
      )}</button>` +
      langDropdown('pr-lang') +
      account +
      `<button type="button" data-action="toggle-mobile-menu" class="flex h-10 w-10 items-center justify-center rounded-lg text-body lg:hidden" aria-label="Menu">${icon(
        'menu',
        { size: 22 }
      )}</button></div></div>` +
      `<div id="pr-mobile-menu" class="surface-card border-t border-themed lg:hidden hidden"><nav class="flex flex-col gap-1 px-4 py-4 sm:px-6">${mobileLinks}` +
      `<div class="mt-2 flex flex-col gap-2 border-t border-themed pt-3">${mobileAccount}</div></nav></div>`
    );
  }

  function renderPublicFooter() {
    const year = new Date().getFullYear();
    const links = PUBLIC_LINKS.concat([{ href: 'login.html', key: 'nav.login' }])
      .map((l) => `<a href="${l.href}" class="text-muted transition hover:text-brand-600">${t(l.key)}</a>`)
      .join('');
    const company = Data.COMPANY;
    const channel = Data.CHANNEL;

    return (
      `<div class="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">` +
      `<div class="flex flex-col items-start justify-between gap-8 lg:flex-row">` +
      `<div class="max-w-sm"><a href="index.html" class="flex items-center gap-2.5"><span class="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-500 text-white">${icon(
        'package',
        { size: 18 }
      )}</span><span class="text-lg font-bold text-heading">${t('brand')}</span></a>` +
      `<p class="mt-4 text-sm text-muted">${t('landing.footer.tagline')}</p>` +
      `<p class="mt-4 text-xs text-muted">${esc(company.legalName)} · CNPJ ${esc(company.cnpj)}</p></div>` +
      `<div class="flex flex-wrap gap-x-10 gap-y-2 text-sm">${links}</div>` +
      `<div class="text-sm"><p class="font-semibold text-heading">${t('landing.footer.channel')}</p>` +
      `<p class="mt-2 text-muted">${esc(channel.email)}</p><p class="text-muted">${esc(channel.phone)}</p></div></div>` +
      `<div class="mt-10 flex flex-col items-center justify-between gap-4 border-t border-themed pt-6 sm:flex-row">` +
      `<p class="text-xs text-muted">© ${year} ${t('brand')}. ${t('landing.footer.rights')}</p></div></div>`
    );
  }

  // ============================================================
  // Chrome: sidebar / topbar / rodapé da área de compras
  // ============================================================
  const APP_SECTIONS = [
    {
      titleKey: 'appNav.purchasingSection',
      items: [
        { href: 'app.html', labelKey: 'appNav.dashboard', icon: 'dashboard' },
        { href: 'app-requisicoes.html', labelKey: 'appNav.requests', icon: 'clipboard', badge: 'requests' },
        { href: 'app-cotacoes.html', labelKey: 'appNav.quotes', icon: 'scale', badge: 'quotes' },
        { href: 'app-pedidos.html', labelKey: 'appNav.orders', icon: 'truck', badge: 'orders' },
      ],
    },
    {
      titleKey: 'appNav.registrySection',
      items: [{ href: 'app-fornecedores.html', labelKey: 'appNav.suppliers', icon: 'handshake' }],
    },
    {
      titleKey: 'appNav.settingsSection',
      items: [{ href: 'app-configuracoes.html', labelKey: 'appNav.settings', icon: 'settings' }],
    },
  ];

  function sidebarCounters() {
    const st = PR.get();
    const now = new Date();
    return {
      requests: Q.awaitingApproval(st.requests).length,
      quotes: Q.openQuotes(st.quotes).length,
      orders: Q.lateOrders(st.orders, now).length,
    };
  }

  function renderSidebar() {
    const collapsed = UIState.get().sidebarCollapsed;
    let page = here();
    if (page === 'app-requisicao.html') page = 'app-requisicoes.html';
    if (page === 'app-cotacao.html') page = 'app-cotacoes.html';
    const counters = sidebarCounters();

    const navCls = (active) =>
      `group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
        collapsed ? 'justify-center' : ''
      } ${active ? 'is-sidebar-active' : 'is-sidebar-inactive'}`;

    const sections = APP_SECTIONS.map(
      (section) =>
        `<nav>${collapsed ? '' : `<h3 class="mb-2 px-2 text-[11px] font-semibold tracking-wider uppercase">${t(section.titleKey)}</h3>`}` +
        `<ul class="flex flex-col gap-1">${section.items
          .map((item) => {
            const active = item.href === page;
            const count = item.badge ? counters[item.badge] : 0;
            const countBadge =
              !collapsed && count > 0
                ? `<span class="rounded-full px-2 py-0.5 text-[11px] font-semibold text-white ${
                    item.badge === 'orders' ? 'bg-error-500' : 'bg-brand-500'
                  }">${count}</span>`
                : '';
            return `<li><a href="${item.href}" class="${navCls(active)}" ${
              collapsed ? `title="${esc(t(item.labelKey))}"` : ''
            }>${icon(item.icon, { size: 20 })}${
              collapsed ? '' : `<span class="min-w-0 flex-1 truncate">${t(item.labelKey)}</span>${countBadge}`
            }</a></li>`;
          })
          .join('')}</ul></nav>`
    ).join('');

    return (
      `<div class="flex items-center pt-7 pb-6 ${collapsed ? 'justify-center' : 'justify-between'}">` +
      `<a href="app.html" class="flex items-center gap-2.5"><span class="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-500 text-white shadow-theme-sm">${icon(
        'package',
        { size: 18 }
      )}</span>${collapsed ? '' : `<span data-brand-text class="text-lg font-semibold">${t('brand')}</span>`}</a>` +
      (collapsed
        ? ''
        : `<button type="button" data-action="toggle-sidebar" class="is-sidebar-inactive hidden h-8 w-8 items-center justify-center rounded-lg border border-themed lg:flex" title="${esc(
            t('appNav.collapse')
          )}">${icon('chevron-right', { size: 14, className: 'rotate-180' })}</button>`) +
      `</div>` +
      `<div class="flex flex-col gap-5 overflow-y-auto no-scrollbar pb-4">${sections}</div>` +
      `<div class="mt-auto space-y-3 border-t border-themed py-4">` +
      (collapsed
        ? ''
        : `<div class="rounded-xl bg-brand-50 p-4 dark:bg-brand-500/10"><p class="text-xs font-medium text-muted">${t(
            'appNav.pendingTitle'
          )}</p><p class="mt-0.5 text-sm font-semibold text-heading">${t('appNav.pendingCount', {
            count: counters.requests,
          })}</p><a href="app-requisicoes.html" class="mt-3 flex h-9 w-full items-center justify-center rounded-lg bg-brand-500 text-xs font-medium text-white transition hover:bg-brand-600">${t(
            'appNav.openPending'
          )}</a></div>`) +
      `<button type="button" data-action="logout" class="${navCls(false)} w-full" ${
        collapsed ? `title="${esc(t('appNav.logout'))}"` : ''
      }>${icon('logout', { size: 20 })}${collapsed ? '' : `<span>${t('appNav.logout')}</span>`}</button>` +
      `</div>`
    );
  }

  function headerAlerts() {
    const st = PR.get();
    const now = new Date();
    const out = [];

    Q.lateOrders(st.orders, now)
      .slice(0, 4)
      .forEach((o) => {
        const supplier = Q.supplierById(st.suppliers, o.supplierId);
        out.push({
          icon: 'alert-triangle',
          tone: 'text-error-500',
          title: t('alerts.lateOrder', { code: o.code }),
          detail: t('alerts.lateOrderDetail', { supplier: supplier ? supplier.name : '—', count: Math.abs(Q.daysUntil(o.dueAt, now)) }),
          href: 'app-pedidos.html',
        });
      });

    Q.awaitingApproval(st.requests)
      .slice(0, 4)
      .forEach((r) => {
        const state = Q.approvalState(r, st.members, st.items);
        out.push({
          icon: 'clipboard-check',
          tone: 'text-brand-500',
          title: t('alerts.needsApproval', { code: r.code }),
          detail: t('alerts.needsApprovalDetail', { role: state.nextRole ? t('roles.' + state.nextRole) : '—', value: fmt(state.value) }),
          href: 'app-requisicao.html?id=' + r.id,
        });
      });

    Q.openQuotes(st.quotes)
      .filter((q) => Q.daysUntil(q.closesAt, now) <= 3)
      .slice(0, 3)
      .forEach((q) => {
        out.push({
          icon: 'clock',
          tone: 'text-warning-500',
          title: t('alerts.quoteClosing', { code: q.code }),
          detail: t('alerts.quoteClosingDetail', { count: Math.max(0, Q.daysUntil(q.closesAt, now)) }),
          href: 'app-cotacao.html?id=' + q.id,
        });
      });

    return out;
  }

  function renderTopbar() {
    const dark = UIState.get().darkMode;
    const user = Auth.getUser();
    const initials = user ? initialsOf(user.name) : '?';
    const st = PR.get();
    const acting = Q.memberById(st.members, st.actingMemberId);
    const alerts = headerAlerts();
    const cartCount = Cart.count();

    const notifs = alerts.length
      ? `<ul class="max-h-80 divide-y divide-[color:var(--tx-border)] overflow-y-auto">${alerts
          .slice(0, 8)
          .map(
            (a) =>
              `<li><a href="${a.href}" class="flex items-start gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-800">${icon(a.icon, {
                size: 18,
                className: a.tone,
              })}<span class="min-w-0"><span class="block text-sm font-medium text-heading">${a.title}</span><span class="block text-xs text-muted">${
                a.detail
              }</span></span></a></li>`
          )
          .join('')}</ul>`
      : `<p class="px-4 py-6 text-sm text-muted">${t('alerts.empty')}</p>`;

    return (
      `<div class="flex flex-grow items-center justify-between gap-4 px-4 py-3 md:px-6 2xl:px-10">` +
      `<div class="flex items-center gap-3">` +
      `<button type="button" data-action="toggle-sidebar-responsive" class="flex h-10 w-10 items-center justify-center rounded-lg border border-themed text-muted hover:bg-gray-50 dark:hover:bg-gray-800" aria-label="${esc(
        t('appNav.toggleSidebar')
      )}">${icon('menu', { size: 20 })}</button>` +
      `<a href="app-requisicoes.html?nova=1" class="hidden h-10 items-center gap-2 rounded-lg bg-brand-500 px-4 text-sm font-medium text-white transition hover:bg-brand-600 sm:flex">${icon(
        'plus',
        { size: 18 }
      )}${t('requests.new')}${
        cartCount > 0 ? `<span class="rounded-full bg-white/20 px-1.5 text-[11px] font-semibold">${cartCount}</span>` : ''
      }</a></div>` +
      `<div class="flex items-center gap-2">` +
      (acting
        ? `<span class="hidden items-center gap-2 rounded-lg border border-themed px-3 py-2 text-xs text-muted xl:flex">${icon(
            'shield-check',
            { size: 14 }
          )}${t('appNav.actingAs', { name: acting.name })}</span>`
        : '') +
      langDropdown('pr-app-lang') +
      `<button type="button" data-action="toggle-dark" class="flex h-10 w-10 items-center justify-center rounded-full border border-themed text-muted hover:bg-gray-50 dark:hover:bg-gray-800" aria-label="${esc(
        t('common.theme')
      )}">${icon(dark ? 'sun' : 'moon', { size: 18 })}</button>` +
      `<div class="relative" id="pr-notif"><button type="button" data-action="toggle-menu" data-menu="#pr-notif-menu" class="relative flex h-10 w-10 items-center justify-center rounded-full border border-themed text-muted hover:bg-gray-50 dark:hover:bg-gray-800" aria-label="${esc(
        t('appNav.notifications')
      )}">${icon('bell', { size: 18 })}${
        alerts.length
          ? `<span class="absolute top-1.5 right-1.5 flex h-2 w-2"><span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-error-400 opacity-75"></span><span class="relative inline-flex h-2 w-2 rounded-full bg-error-500"></span></span>`
          : ''
      }</button><div id="pr-notif-menu" class="surface-card absolute right-0 mt-3 w-80 max-w-[calc(100vw-2rem)] rounded-xl border shadow-theme-lg hidden z-50">` +
      `<div class="flex items-center justify-between gap-2 border-b border-themed px-4 py-3"><p class="text-sm font-semibold text-heading">${t(
        'appNav.notifications'
      )}</p><span class="text-xs text-muted">${t('alerts.count', { count: alerts.length })}</span></div>${notifs}</div></div>` +
      `<div class="relative" id="pr-profile"><button type="button" data-action="toggle-menu" data-menu="#pr-profile-menu" class="ml-1 flex items-center gap-3"><span class="hidden text-right lg:block"><span class="block text-sm font-medium text-heading">${esc(
        user ? user.name : t('common.guest')
      )}</span><span class="block text-xs text-muted">${esc(user ? user.role : '—')}</span></span>` +
      `<span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-500 font-semibold text-white">${esc(
        initials
      )}</span>${icon('chevron-down', { size: 16, className: 'text-muted' })}</button>` +
      `<div id="pr-profile-menu" class="surface-card absolute right-0 mt-3 w-56 rounded-xl border shadow-theme-lg hidden z-50"><div class="border-b border-themed px-4 py-3"><p class="truncate text-sm font-medium text-heading">${esc(
        user ? user.name : t('common.guest')
      )}</p><p class="truncate text-xs text-muted">${esc(user ? user.email : '')}</p></div>` +
      `<ul class="py-1"><li><a href="app-configuracoes.html" class="flex items-center gap-2 px-4 py-2 text-sm text-body hover:bg-gray-50 dark:hover:bg-gray-800">${icon(
        'settings',
        { size: 16 }
      )} ${t('appNav.settings')}</a></li><li><a href="index.html" class="flex items-center gap-2 px-4 py-2 text-sm text-body hover:bg-gray-50 dark:hover:bg-gray-800">${icon(
        'globe',
        { size: 16 }
      )} ${t('appNav.viewSite')}</a></li></ul>` +
      `<div class="border-t border-themed py-1"><button type="button" data-action="logout" class="flex w-full items-center gap-2 px-4 py-2 text-sm text-error-600 hover:bg-error-50 dark:hover:bg-error-500/10">${icon(
        'logout',
        { size: 16 }
      )} ${t('appNav.logout')}</button></div></div></div></div></div>`
    );
  }

  function renderAppFooter() {
    const year = new Date().getFullYear();
    return (
      `<div class="flex flex-col items-start justify-between gap-2 sm:flex-row sm:items-center">` +
      `<p class="text-xs text-muted">© ${year} ${t('brand')}. ${t('landing.footer.rights')}</p>` +
      `<div class="flex items-center gap-4 text-xs text-muted"><a href="politica.html" class="hover:text-brand-500">${t(
        'nav.policy'
      )}</a><a href="oportunidades.html" class="hover:text-brand-500">${t(
        'nav.opportunities'
      )}</a><a href="app-configuracoes.html" class="hover:text-brand-500">${t('appNav.settings')}</a></div></div>`
    );
  }

  function authShell(title, subtitle, inner, footer) {
    return (
      `<div class="relative flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-brand-50 via-white to-brand-100 px-4 py-10 dark:from-gray-900 dark:via-gray-dark dark:to-gray-900">` +
      `<div class="pointer-events-none absolute inset-0 overflow-hidden"><div class="absolute -top-32 -right-32 h-96 w-96 rounded-full bg-brand-200/40 blur-3xl dark:bg-brand-500/10"></div><div class="absolute -bottom-32 -left-32 h-96 w-96 rounded-full bg-warning-100/60 blur-3xl dark:bg-brand-700/10"></div></div>` +
      `<div class="relative w-full max-w-md"><div class="mb-6 flex flex-col items-center">` +
      `<a href="index.html" class="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-500 text-white shadow-theme-md">${icon(
        'package',
        { size: 26 }
      )}</a>` +
      `<h1 class="mt-5 text-title-sm font-bold text-heading">${title}</h1>` +
      `<p class="mt-2 text-center text-sm text-muted">${subtitle}</p></div>` +
      `<div class="surface-card rounded-2xl border p-6 shadow-theme-md md:p-8">${inner}</div>` +
      (footer ? `<p class="mt-6 text-center text-sm text-muted">${footer}</p>` : '') +
      `<p class="mt-6 text-center text-xs text-muted"><a href="index.html" class="hover:text-brand-500">← ${t(
        'brand'
      )}</a></p></div></div>`
    );
  }

  // ============================================================
  // Banner de cookies + toasts
  // ============================================================
  function renderCookieBanner() {
    const ui = UIState.get();
    if (!ui.showCookieBanner) return '';
    return (
      `<div class="fixed inset-x-0 bottom-0 z-[60] p-4">` +
      `<div class="surface-card mx-auto flex max-w-3xl flex-col gap-4 rounded-2xl border p-5 shadow-theme-xl sm:flex-row sm:items-center">` +
      `<span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500 dark:bg-brand-500/15">${icon(
        'cookie',
        { size: 22 }
      )}</span>` +
      `<div class="flex-1"><p class="text-sm font-semibold text-heading">${t('cookie.title')}</p>` +
      `<p class="mt-0.5 text-xs text-muted">${t(
        'cookie.desc'
      )} <a href="politica.html" class="font-medium text-brand-500 hover:text-brand-600">${t('cookie.policy')}</a></p></div>` +
      `<div class="flex shrink-0 items-center gap-2">` +
      `<button type="button" data-action="decline-cookies" class="focus-ring rounded-lg border border-themed px-4 py-2 text-sm font-medium text-body transition hover:bg-gray-50 dark:hover:bg-gray-800">${t(
        'cookie.decline'
      )}</button>` +
      `<button type="button" data-action="accept-cookies" class="focus-ring rounded-lg bg-brand-500 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-600">${t(
        'cookie.accept'
      )}</button></div></div></div>`
    );
  }

  function updateCookieBanner() {
    const el = document.getElementById('pr-cookie');
    if (el) el.innerHTML = renderCookieBanner();
  }

  const TOAST_STYLES = {
    success: { border: 'border-success-200 dark:border-success-500/30', icon: 'check', color: 'text-success-500' },
    error: { border: 'border-error-200 dark:border-error-500/30', icon: 'x', color: 'text-error-500' },
    warning: { border: 'border-warning-200 dark:border-warning-500/30', icon: 'bell', color: 'text-warning-500' },
    info: { border: 'border-blue-light-200 dark:border-blue-light-500/30', icon: 'bell', color: 'text-blue-light-500' },
  };

  function notify(message, type, duration) {
    type = type || 'info';
    duration = duration || 4000;
    const s = TOAST_STYLES[type] || TOAST_STYLES.info;
    const stack = document.getElementById('pr-toast-stack');
    if (!stack) {
      console.log('[notify]', message);
      return;
    }
    const el = document.createElement('div');
    el.className =
      'pointer-events-auto flex w-80 max-w-[calc(100vw-2rem)] items-start gap-3 rounded-lg border bg-white p-4 shadow-theme-md dark:bg-gray-dark ' +
      s.border;
    el.innerHTML =
      '<span class="' + s.color + '">' + icon(s.icon, { size: 20 }) + '</span>' +
      '<div class="min-w-0 flex-1"><p class="text-sm font-medium text-heading">' + esc(message) + '</p></div>' +
      '<button type="button" class="shrink-0 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200">' +
      icon('x', { size: 16 }) +
      '</button>';
    el.querySelector('button').addEventListener('click', () => el.remove());
    stack.appendChild(el);
    setTimeout(() => el.remove(), duration);
  }

  // ============================================================
  // Atualização do DOM
  // ============================================================
  function updateNavbar() {
    const el = document.getElementById('pr-navbar');
    if (el) el.innerHTML = renderPublicNavbar();
  }
  function updateFooter() {
    const el = document.getElementById('pr-footer');
    if (el) el.innerHTML = renderPublicFooter();
  }
  function updateSidebar() {
    const el = document.getElementById('pr-sidebar');
    if (!el) return;
    el.style.width = UIState.get().sidebarCollapsed ? '90px' : '280px';
    el.innerHTML = renderSidebar();
  }
  function updateTopbar() {
    const el = document.getElementById('pr-topbar');
    if (el) el.innerHTML = renderTopbar();
  }
  function updateAppFooter() {
    const el = document.getElementById('pr-app-footer');
    if (el) el.innerHTML = renderAppFooter();
  }
  function updateSidebarMobile() {
    const el = document.getElementById('pr-sidebar');
    const overlay = document.getElementById('pr-sidebar-overlay');
    if (!el) return;
    const open = UIState.get().sidebarMobileOpen;
    el.classList.toggle('translate-x-0', open);
    el.classList.toggle('-translate-x-full', !open);
    if (overlay) overlay.classList.toggle('hidden', !open);
  }

  // Navbar pública: fundo sólido só depois de rolar (espelha o React).
  function bindNavbarScroll() {
    const header = document.getElementById('pr-navbar');
    if (!header) return;
    const onScroll = () => {
      const scrolled = window.scrollY > 8;
      header.classList.toggle('surface-header', scrolled);
      header.classList.toggle('border-themed', scrolled);
      header.classList.toggle('backdrop-blur', scrolled);
      header.classList.toggle('border-transparent', !scrolled);
      header.classList.toggle('bg-transparent', !scrolled);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  // ============================================================
  // Delegação de eventos
  // ============================================================
  function closeAllMenus(except) {
    document.querySelectorAll('[id$="-menu"]').forEach((m) => {
      if (m !== except) m.classList.add('hidden');
    });
  }

  function handleClick(e) {
    const trigger = e.target.closest('[data-action], [data-tab], [data-page]');

    if (
      !trigger ||
      ((trigger.getAttribute('data-action') || '').indexOf('toggle-menu') === -1 &&
        trigger.getAttribute('data-action') !== 'toggle-lang')
    ) {
      closeAllMenus();
    }
    if (!trigger) return;

    // ---- Abas: só troca o painel visível ----
    if (trigger.hasAttribute('data-tab')) {
      const wrap = trigger.closest('[data-tabs]');
      if (!wrap) return;
      const index = Number(trigger.getAttribute('data-tab'));
      wrap.querySelectorAll('[data-tab]').forEach((btn) => {
        const active = Number(btn.getAttribute('data-tab')) === index;
        btn.setAttribute('aria-selected', String(active));
        btn.classList.toggle('border-brand-500', active);
        btn.classList.toggle('text-brand-600', active);
        btn.classList.toggle('dark:text-brand-400', active);
        btn.classList.toggle('border-transparent', !active);
        btn.classList.toggle('text-muted', !active);
        btn.classList.toggle('hover:border-gray-300', !active);
        btn.classList.toggle('hover:text-body', !active);
        btn.classList.toggle('dark:hover:border-gray-700', !active);
      });
      wrap.querySelectorAll('[data-tab-panel]').forEach((panel) => {
        panel.classList.toggle('hidden', Number(panel.getAttribute('data-tab-panel')) !== index);
      });
      if (typeof global.onTabChange === 'function') global.onTabChange(index, wrap);
      return;
    }

    // ---- Paginação: página lida por quem chamou window.renderPage ----
    if (trigger.hasAttribute('data-page')) {
      const page = Number(trigger.getAttribute('data-page'));
      if (typeof global.onPageChange === 'function') global.onPageChange(page);
      return;
    }

    const action = trigger.getAttribute('data-action');
    const num = (name) => {
      const v = trigger.getAttribute(name);
      return v === null || v === '' ? null : Number(v);
    };

    switch (action) {
      case 'toggle-dark':
        UIState.toggleDarkMode();
        if (SHELL === 'public') {
          updateNavbar();
          bindNavbarScroll();
        } else if (SHELL === 'app') updateTopbar();
        if (typeof global.onThemeChange === 'function') setTimeout(global.onThemeChange, 50);
        break;
      case 'toggle-lang':
      case 'toggle-menu': {
        e.stopPropagation();
        const sel = trigger.getAttribute('data-menu');
        const menu = sel && document.querySelector(sel);
        closeAllMenus(menu);
        if (menu) menu.classList.toggle('hidden');
        break;
      }
      case 'set-lang':
        e.stopPropagation();
        closeAllMenus();
        if (global.I18n) global.I18n.setLang(trigger.getAttribute('data-lang'));
        break;
      case 'toggle-mobile-menu': {
        const menu = document.getElementById('pr-mobile-menu');
        if (!menu) break;
        menu.classList.toggle('hidden');
        const svg = trigger.querySelector('svg');
        if (svg) svg.outerHTML = icon(menu.classList.contains('hidden') ? 'menu' : 'x', { size: 22 });
        break;
      }
      case 'toggle-sidebar':
        UIState.toggleSidebar();
        updateSidebar();
        break;
      case 'toggle-sidebar-responsive':
        if (window.innerWidth < 1024) UIState.toggleSidebarMobile();
        else {
          UIState.toggleSidebar();
          updateSidebar();
        }
        break;
      case 'close-sidebar-mobile':
        UIState.toggleSidebarMobile(false);
        break;
      case 'logout':
        Auth.logout();
        window.location.href = 'login.html';
        break;
      case 'accept-cookies':
        UIState.acceptCookies();
        updateCookieBanner();
        break;
      case 'decline-cookies':
        UIState.declineCookies();
        updateCookieBanner();
        break;
      case 'open-cookie-banner':
        UIState.openCookieBanner();
        updateCookieBanner();
        break;
      case 'request-new':
        openRequestDialog((created, submitted) => {
          notify(
            submitted ? t('requests.createdSent', { code: created.code }) : t('requests.createdDraft', { code: created.code }),
            'success'
          );
          rerender();
        });
        break;
      case 'view-supplier':
        num('data-supplier');
        break;
    }
  }

  // ============================================================
  // Init
  // ============================================================
  function buildPublicShell(inner) {
    return (
      `<div class="flex min-h-screen flex-col overflow-x-hidden" style="background-color:var(--tx-body-bg)">` +
      `<header id="pr-navbar" class="sticky top-0 z-40 border-b transition-colors"></header>` +
      `<main id="pr-main" class="flex-1">${inner}</main>` +
      `<footer id="pr-footer" class="border-t border-themed surface-card"></footer>` +
      `<div id="pr-cookie"></div>` +
      `<div id="pr-toast-stack" class="pointer-events-none fixed top-4 right-4 z-[100] flex flex-col gap-2"></div>` +
      `</div>`
    );
  }

  function buildAppShell(inner) {
    return (
      `<div class="flex h-screen overflow-hidden" style="background-color:var(--tx-body-bg)">` +
      `<aside id="pr-sidebar" class="surface-sidebar fixed left-0 top-0 z-50 flex h-screen flex-col overflow-y-hidden border-r px-4 transition-transform duration-300 -translate-x-full lg:static lg:translate-x-0" style="width:280px"></aside>` +
      `<div id="pr-sidebar-overlay" class="fixed inset-0 z-40 bg-gray-900/50 lg:hidden hidden" data-action="close-sidebar-mobile"></div>` +
      `<div class="relative flex flex-1 flex-col overflow-x-hidden overflow-y-auto">` +
      `<header id="pr-topbar" class="surface-header sticky top-0 z-30 flex w-full border-b"></header>` +
      `<main class="flex-1"><div class="mx-auto max-w-screen-2xl p-4 md:p-6 2xl:p-10">${inner}</div></main>` +
      `<footer id="pr-app-footer" class="surface-header border-t px-4 py-4 md:px-6 2xl:px-10"></footer></div>` +
      `<div id="pr-cookie"></div>` +
      `<div id="pr-toast-stack" class="pointer-events-none fixed top-4 right-4 z-[100] flex flex-col gap-2"></div>` +
      `</div>`
    );
  }

  function buildBlankShell(inner) {
    return (
      `<div class="overflow-x-hidden">` +
      inner +
      `<div id="pr-toast-stack" class="pointer-events-none fixed top-4 right-4 z-[100] flex flex-col gap-2"></div></div>`
    );
  }

  function rerender() {
    if (typeof global.renderPage === 'function') global.renderPage();
  }

  function init() {
    const app = document.getElementById('app');
    if (!app) return;

    if (SHELL === 'app' || document.body.getAttribute('data-guard') === 'true') {
      if (!Auth.requireAuth()) return;
    }

    const inner = app.innerHTML;
    if (SHELL === 'app') app.outerHTML = buildAppShell(inner);
    else if (SHELL === 'blank') app.outerHTML = buildBlankShell(inner);
    else app.outerHTML = buildPublicShell(inner);

    global.UIToast = notify;
    global.notify = notify;

    const renderChrome = () => {
      if (SHELL === 'public') {
        updateNavbar();
        bindNavbarScroll();
        updateFooter();
        updateCookieBanner();
      } else if (SHELL === 'app') {
        updateSidebar();
        updateTopbar();
        updateAppFooter();
        updateSidebarMobile();
        updateCookieBanner();
      }
    };
    renderChrome();

    // GOTCHA (handler delegado): tudo abaixo é ligado UMA VEZ, aqui em
    // init(). `renderChrome()`/`rerender()` só trocam innerHTML — nunca
    // re-registram listener nenhum — então trocar de idioma ou tema nunca
    // duplica o clique. O <body> nunca é recriado, então serve de guarda.
    if (document.body.dataset.prBound !== '1') {
      document.body.dataset.prBound = '1';

      document.addEventListener('i18n:changed', () => {
        renderChrome();
        rerender();
      });

      UIState.subscribe(() => {
        if (SHELL === 'app') updateSidebarMobile();
      });

      // A sidebar e o sino acompanham o store: alçada, cotação fechando, atraso.
      if (SHELL === 'app') {
        PR.subscribe(() => {
          updateSidebar();
          updateTopbar();
        });
        Cart.subscribe(() => updateTopbar());
      }

      document.addEventListener('click', handleClick);
      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        closeAllMenus();
        if (dialogOpen()) closeDialog();
        if (UIState.get().sidebarMobileOpen) UIState.toggleSidebarMobile(false);
      });

      // O banner de cookies aparece na primeira visita do portal (sem escolha
      // registrada). A área de compras não mostra banner, igual ao React.
      if (SHELL === 'public' && !UIState.get().cookiesAccepted) {
        setTimeout(() => {
          UIState.openCookieBanner();
          updateCookieBanner();
        }, 800);
      }
    }

    if (global.I18n) global.I18n.whenReady(rerender);
    else rerender();
  }

  // Helpers expostos para as páginas.
  global.UI = {
    t, tArr, lang, esc, setTitle, control,
    fmt, fmtCompact, fmtNumber, fmtDate, fmtDateTime, fmtTime,
    icon, notify,
    badge, reqStatusPill, quoteStatusPill, orderStatusPill, supplierStatusPill,
    avatar, initialsOf,
    kpiCard, emptyState, breadcrumb, pageHeader, switchToggle, filterBar, filterSelect, pagination, tabs,
    chart, spendChart,
    ratingStars, budgetBar, orderProgressBar, approvalTrail, comparisonMatrix, supplierCard, invitePanel, bidForm, wireBidForm,
    mountDialog, closeDialog, dialogOpen, field, errorBox, cancelButton, submitButton,
    mountDrawer, closeDrawer,
    openRequestDialog, openQuoteFromRequestDialog, openDecisionDialog, openWinnerDialog, openReceiveDialog, openRateDialog,
    authShell,
    rerender,
  };

  global.Layout = {
    init,
    updateNavbar,
    updateFooter,
    updateSidebar,
    updateTopbar,
    updateAppFooter,
    updateCookieBanner,
  };

  if (document.getElementById('app')) init();
  else document.addEventListener('DOMContentLoaded', init);
})(window);
