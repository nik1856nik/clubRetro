import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import ProductCard from '../components/ProductCard.jsx';
import { homepageDealQuery } from '../data/home-banner.js';
import './StorePage.css';

const groups = [
  { label: 'Teams', values: (product) => [product.team] },
  { label: 'Season / edition', values: (product) => [product.season, product.edition].filter(Boolean) },
  { label: 'Sizes', values: (product) => product.sizes },
];

function sortProducts(products, sort) {
  if (sort === 'featured') return products;
  if (sort === 'name') return products.toSorted((a, b) => a.name.localeCompare(b.name));
  const direction = sort === 'price-desc' ? -1 : 1;
  return products.toSorted((a, b) => {
    if (a.pricePaise == null) return b.pricePaise == null ? 0 : 1;
    if (b.pricePaise == null) return -1;
    return direction * (a.pricePaise - b.pricePaise);
  });
}

export default function StorePage({ catalog }) {
  const [sort, setSort] = useState('featured');
  const [selected, setSelected] = useState({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const { loading, error } = catalog;
  const dealOnly = searchParams.get('deal') === homepageDealQuery.deal;
  const filterOnly = searchParams.has('filter');
  const scoped = dealOnly || filterOnly;
  const filterId = searchParams.get('filter');
  const { products, filters, activeFilter, deal } = useMemo(() => {
    const deal = dealOnly && catalog.banner?.linkType === 'store-filter' ? catalog.banner : null;
    const dealSlugs = new Set(deal?.dealJerseySlugs);
    const savedFilters = catalog.filters ?? [];
    const activeFilter = filterOnly ? savedFilters.find(({ id }) => String(id) === filterId) : null;
    const products = (dealOnly || filterOnly) ? catalog.products.filter(({ slug, filterIds }) =>
      (!dealOnly || dealSlugs.has(slug)) && (!filterOnly || (activeFilter && filterIds?.includes(activeFilter.id)))) : catalog.products;
    const filterNames = new Map(savedFilters.filter(({ id }) => id !== activeFilter?.id).map(({ id, name }) => [id, name]));
    const savedFilterGroup = { label: 'Store filters', values: (product) => (product.filterIds ?? []).map((id) => filterNames.get(id)).filter(Boolean) };
    const filters = [savedFilterGroup, ...groups].map((group) => ({
      ...group,
      options: [...new Set(products.flatMap(group.values))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    })).filter((group) => group.options.length);
    return { products, filters, activeFilter, deal };
  }, [catalog.products, catalog.banner, catalog.filters, dealOnly, filterOnly, filterId]);
  const hasSelection = filters.some(({ label }) => selected[label]?.length);
  const results = useMemo(() => sortProducts(products.filter((product) => filters.every(({ label, values }) => {
    const choices = selected[label] ?? [];
    return !choices.length || values(product).some((value) => choices.includes(value));
  })), sort), [products, filters, selected, sort]);

  function toggleOption(label, value) {
    setSelected((current) => {
      const existing = current[label] ?? [];
      const next = existing.includes(value) ? existing.filter((choice) => choice !== value) : [...existing, value];
      return { ...current, [label]: next };
    });
  }

  function showAllJerseys() {
    const next = new URLSearchParams(searchParams);
    next.delete('deal');
    next.delete('filter');
    setSelected({});
    setSearchParams(next);
  }

  const scopeTitle = filterOnly ? activeFilter?.name || 'Store filter' : deal?.title || 'Limited-time deal';
  const emptyMessage = scoped && !products.length
    ? (filterOnly ? 'No published jerseys are in this filter.' : 'This deal is currently unavailable.')
    : 'No jerseys match these filters.';

  return (
    <section className="collection store" aria-labelledby="store-title">
      <header className="store-heading">
        <div className="store-heading-copy">
          <p className="store-kicker">Shop</p>
          <h1 id="store-title">Jerseys</h1>
          <p className="store-subtitle">Football jerseys for a timeless culture.</p>
        </div>
        <p className="store-masthead-note">
          <span aria-hidden="true">✦</span>
          <span>Vintage<br />Football<br />Culture</span>
        </p>
        {!loading && products.length > 0 && (
          <label className="store-sort">
            <span>Sort by</span>
            <span className="store-sort-control">
              <select value={sort} onChange={(event) => setSort(event.target.value)}>
                <option value="featured">Featured</option>
                <option value="price-asc">Price: low to high</option>
                <option value="price-desc">Price: high to low</option>
                <option value="name">Name: A to Z</option>
              </select>
            </span>
          </label>
        )}
      </header>
      {loading ? <p role="status">Loading jerseys…</p> : error && !catalog.products.length ? (
        <p role="status">{error}</p>
      ) : !scoped && !products.length ? <p role="status">No jerseys are listed right now.</p> : (
        <div className="store-layout">
          {filters.length > 0 && <aside className="store-filters" aria-label="Jersey filters">
            <button
              type="button"
              className="store-filter-toggle"
              aria-expanded={filtersOpen}
              aria-controls="store-filter-options"
              onClick={() => setFiltersOpen((open) => !open)}
            >
              Filters
            </button>
            <div className="store-filter-options" id="store-filter-options" data-open={filtersOpen}>
              {filters.map(({ label, options }) => (
                <details key={label} open>
                  <summary>{label}</summary>
                  <div className="store-filter-values" role="group" aria-label={label}>
                    {options.map((value) => (
                      <label key={value}>
                        <input
                          type="checkbox"
                          checked={selected[label]?.includes(value) ?? false}
                          onChange={() => toggleOption(label, value)}
                        />
                        {value}
                      </label>
                    ))}
                  </div>
                </details>
              ))}
              {hasSelection && (
                <button type="button" className="store-clear" onClick={() => setSelected({})}>Clear filters</button>
              )}
            </div>
          </aside>}
          <div className="store-results">
            {scoped && (
              <div className="store-deal">
                <p>{scopeTitle}</p>
                <button type="button" className="store-clear" onClick={showAllJerseys}>Show all jerseys</button>
              </div>
            )}
            <p className="store-result-count" role="status">
              {results.length} {results.length === 1 ? 'jersey' : 'jerseys'}
            </p>
            {results.length > 0 ? (
              <div className="store-grid">
                {results.map((product, index) => <ProductCard key={product.path} product={product} priority={index === 0} />)}
              </div>
            ) : <p>{emptyMessage}</p>}
          </div>
        </div>
      )}
    </section>
  );
}
