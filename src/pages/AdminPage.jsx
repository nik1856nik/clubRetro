import { useEffect, useState } from 'react';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import HomeBanner from '../components/HomeBanner.jsx';
import { adminRequest, signInOwner, signOutOwner, watchOwnerSession } from '../data/admin.js';
import { photoPreview, usePhotoRefresh } from '../data/photos.js';
import { availabilityLabels, imageTypes, maxPhotoBytes, maxPhotos, storeFilterNameLimit } from '../data/catalog-format.js';
import {
  bannerButtonPositions, bannerButtonTextLimit, bannerLabelLimit, bannerTitleLimit, bannerWithoutJersey, defaultHomeBanner, maxBannerTimerMs,
} from '../data/home-banner.js';
import { defaultOfferStrip, offerStripLimits } from '../data/offer-strip.js';

const standardSizes = ['S', 'M', 'L', 'XL', 'XXL'];

function sizeKey(size) {
  return size.trim().toUpperCase();
}

function splitSizes(values) {
  const unique = new Map();
  for (const value of values) {
    const size = value.trim();
    const key = sizeKey(size);
    if (size && !unique.has(key)) unique.set(key, size);
  }
  return {
    standard: standardSizes.filter((size) => unique.has(size)),
    custom: [...unique.entries()].filter(([key]) => !standardSizes.includes(key)).map(([, size]) => size),
  };
}

function measurementsFor(guide, size) {
  const matches = guide.filter((row) => sizeKey(row.size) === sizeKey(size));
  const exact = matches.find((row) => row.size === size);
  return {
    chestWidthCm: exact?.chestWidthCm ?? matches.find((row) => row.chestWidthCm != null)?.chestWidthCm,
    lengthCm: exact?.lengthCm ?? matches.find((row) => row.lengthCm != null)?.lengthCm,
  };
}

async function uploadPhoto(file) {
  if (!imageTypes.includes(file.type) || !file.size || file.size > maxPhotoBytes) {
    throw new Error('Choose a JPEG, PNG or WebP image, 5 MB or smaller.');
  }
  const { uploadId, signedUrl } = await adminRequest('sign_upload', {
    name: file.name, type: file.type, size: file.size,
  });
  const response = await fetch(signedUrl, {
    method: 'PUT', headers: { 'Content-Type': file.type }, body: file,
    credentials: 'omit', signal: AbortSignal.timeout(120000),
  });
  if (!response.ok) throw new Error('Image upload failed. Choose the image again to retry.');
  return adminRequest('complete_upload', { uploadId });
}

function bannerWithDefaults(settings) {
  return settings ? { ...defaultHomeBanner, ...settings } : null;
}

function BannerEditor({ banner, hasBanner, products, filters, busy, onChange, onToggleDealJersey, onUpload, onSave, onRemove }) {
  const [failedPreview, setFailedPreview] = useState(null);
  const jerseys = products.filter((product) => product.published);
  const selected = jerseys.find((product) => product.slug === banner.jerseySlug);
  const dealChoices = products.filter(({ published, slug }) => published || banner.dealJerseySlugs.includes(slug));
  const previewFailed = failedPreview === banner.artworkUrl && banner.artworkUrl !== null;

  return (
    <form className="admin-form admin-banner-form" onSubmit={onSave}>
      <h2>Homepage Banner</h2>
      <fieldset disabled={busy} className="admin-fields">
        <label className="admin-wide admin-checkbox">
          <input type="checkbox" name="enabled" checked={banner.enabled} onChange={onChange} /> Enable banner
        </label>
        <div className="admin-wide">
          <label>Poster image (JPEG, PNG or WebP, up to 5 MB)
            <input type="file" accept={imageTypes.join(',')} aria-describedby="banner-artwork-help" onChange={onUpload} />
          </label>
          <p className="admin-banner-help" id="banner-artwork-help">Use wide artwork with the jersey on the right and room for text on the left.</p>
        </div>
        <label>Campaign label
          <input name="campaignLabel" value={banner.campaignLabel} onChange={onChange} maxLength={bannerLabelLimit} />
        </label>
        <label>Title
          <input name="title" value={banner.title} onChange={onChange} maxLength={bannerTitleLimit} required={banner.enabled} />
        </label>
        <label className="admin-wide">Button destination
          <select name="linkType" value={banner.linkType} onChange={onChange}>
            <option value="jersey">Single jersey</option>
            <option value="store-filter">Filtered Store</option>
            {filters && <option value="saved-filter">Saved Store filter</option>}
          </select>
        </label>
        {banner.linkType === 'saved-filter' ? (
          <label className="admin-wide">Store filter
            <select name="filterId" value={banner.filterId ?? ''} onChange={onChange} required={banner.enabled}>
              <option value="">Choose a Store filter</option>
              {filters?.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        ) : banner.linkType === 'store-filter' ? (
          <fieldset className="admin-wide admin-checklist">
            <legend>Deal jerseys</legend>
            {dealChoices.length ? dealChoices.map(({ name, slug, published }) => (
              <label key={slug} className="admin-checkbox">
                <input type="checkbox" name="dealJerseySlugs" value={slug} checked={banner.dealJerseySlugs.includes(slug)}
                  onChange={({ target }) => onToggleDealJersey(slug, target.checked)} />
                {name}{!published && ' (unpublished)'}
              </label>
            )) : <p>Publish a jersey to add it to the deal.</p>}
          </fieldset>
        ) : (
          <label className="admin-wide">Linked jersey
            <select name="jerseySlug" value={banner.jerseySlug} onChange={onChange} required={banner.enabled}>
              <option value="">Choose a published jersey</option>
              {banner.jerseySlug && !selected && <option value={banner.jerseySlug} disabled>Previously selected jersey is unpublished</option>}
              {jerseys.map(({ name, slug }) => <option key={slug} value={slug}>{name}</option>)}
            </select>
          </label>
        )}
        <label>Button text
          <input name="buttonText" value={banner.buttonText} onChange={onChange} maxLength={bannerButtonTextLimit} required />
        </label>
        <label>Button position
          <select name="buttonPosition" value={banner.buttonPosition} onChange={onChange}>
            {Object.entries(bannerButtonPositions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>Logo hold time (seconds)
          <input type="number" name="logoHoldSeconds" value={banner.logoHoldSeconds} onChange={onChange} min="0"
            max={maxBannerTimerMs / 1000} step="any" required />
        </label>
        <label>Fade duration (milliseconds)
          <input type="number" name="fadeDurationMs" value={banner.fadeDurationMs} onChange={onChange} min="0"
            max={maxBannerTimerMs} step="1" required />
        </label>
      </fieldset>
      <div className="admin-banner-preview" aria-labelledby="admin-banner-preview">
        <h3 id="admin-banner-preview">Banner preview</h3>
        {banner.artworkUrl ? (
          <>
            <HomeBanner key={banner.artworkUrl} preview banner={{ ...banner, artworkUrl: photoPreview(banner.artworkUrl) }}
              onLoad={() => setFailedPreview(null)} onError={() => setFailedPreview(banner.artworkUrl)} />
            {previewFailed && <p role="alert">The poster image could not be loaded. Choose a replacement image.</p>}
          </>
        ) : <p>Upload a poster image to preview the banner.</p>}
      </div>
      <div className="admin-actions">
        <button className="button button-red" disabled={busy || (banner.enabled && previewFailed)}>
          {busy ? 'Working…' : 'Save banner'}
        </button>
        {hasBanner && <button type="button" className="store-clear" onClick={onRemove} disabled={busy}>Remove banner</button>}
      </div>
    </form>
  );
}

function PhotoChoices({ legend, name, photos, value, onChange, fallback }) {
  const options = photos.map((photo, index) => ({ photo, value: photo, label: `Photo ${index + 1}` }));
  if (fallback) options.unshift({ ...fallback, value: null });

  return (
    <fieldset className="admin-photo-choices">
      <legend>{legend}</legend>
      <div className="admin-photo-options">
        {options.map((option) => (
          <label key={option.value ?? 'default'}>
            <input type="radio" name={name} value={option.value ?? ''} checked={value === option.value}
              onChange={() => onChange(option.value)} required={!fallback} />
            <span>
              {option.photo && <img src={photoPreview(option.photo)} alt="" />}
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function draftFor(product) {
  const { standard, custom } = splitSizes(product?.sizes ?? []);
  return {
    slug: product?.slug ?? '',
    name: product?.name ?? '',
    team: product?.team ?? '',
    season: product?.season ?? '',
    edition: product?.edition ?? '',
    price: product?.pricePaise == null ? '' : String(product.pricePaise / 100),
    selectedSizes: standard,
    customSizes: custom.join(', '),
    sizeGuide: product?.sizeGuide ?? [],
    description: product?.description ?? '',
    availability: product?.availability ?? '',
    filterIds: product?.filterIds ?? [],
    gallery: product?.gallery ?? [],
    cover: product?.cover ?? null,
    hoverPhoto: product?.hoverPhoto ?? null,
    featured: product?.featured ?? false,
    featuredCover: product?.featuredCover ?? null,
    published: product?.published ?? false,
  };
}

export default function AdminPage({ onChange }) {
  const [session, setSession] = useState(null);
  const [products, setProducts] = useState([]);
  const [filters, setFilters] = useState(null);
  const [filterDraft, setFilterDraft] = useState({ id: null, name: '' });
  const [draft, setDraft] = useState(() => draftFor());
  const [footer, setFooter] = useState(null);
  const [offerStrip, setOfferStrip] = useState(null);
  const [banner, setBanner] = useState(null);
  const [hasBanner, setHasBanner] = useState(false);
  const [editor, setEditor] = useState('jerseys');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const { standard, custom } = splitSizes([...draft.selectedSizes, ...draft.customSizes.split(',')]);
  const sizes = [...standard, ...custom];
  const editedProduct = products.find((product) => product.slug === draft.slug);
  const originalFeaturedCover = editedProduct?.originalFeaturedCover;

  usePhotoRefresh({ products, draft, banner });

  useEffect(() => watchOwnerSession(setSession, (failure) => {
    setSession({ authenticated: false, configured: true });
    setError(failure.message);
  }), []);

  useEffect(() => {
    if (session?.authenticated) return;
    setProducts([]); setFilters(null); setFilterDraft({ id: null, name: '' });
    setDraft(draftFor()); setFooter(null); setOfferStrip(null); setBanner(null); setHasBanner(false);
    setConfirmation(null); setEditor('jerseys');
  }, [session?.authenticated]);

  useEffect(() => {
    if (!session?.authenticated) return;
    const controller = new AbortController();
    adminRequest('snapshot', {}, { signal: controller.signal }).then((data) => {
      setProducts(data.products);
      setFilters(data.filters ?? null);
      setFooter(data.footer);
      setOfferStrip({ ...defaultOfferStrip, ...data.offerStrip });
      setBanner(bannerWithDefaults(data.banner));
      setHasBanner(Boolean(data.hasBanner));
    }).catch((failure) => {
      if (failure.name !== 'AbortError') {
        setError(failure.message);
        if (failure.status === 401) setSession({ authenticated: false, configured: true });
      }
    });
    return () => controller.abort();
  }, [session?.authenticated, session?.userId]);

  async function perform(action) {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await action();
    } catch (failure) {
      setError(failure.message);
      if (failure.status === 401 && session?.authenticated) {
        setSession({ authenticated: false, configured: true });

      }
    } finally {
      setBusy(false);
    }
  }

  function signIn(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const credentials = Object.fromEntries(new FormData(form));
    form.reset();
    return perform(async () => {
      const result = await signInOwner(credentials);
      setSession({ ...result, configured: true });
    });
  }

  function signOut() {
    return perform(async () => {
      await signOutOwner();
      setProducts([]);
      setFilters(null);
      setFilterDraft({ id: null, name: '' });
      setDraft(draftFor());
      setFooter(null);
      setOfferStrip(null);
      setBanner(null);
      setHasBanner(false);
      setEditor('jerseys');
      setSession({ authenticated: false, configured: true });
    });
  }

  function edit(product) {
    setError('');
    setStatus('');
    setDraft(draftFor(product));
  }

  function change(event) {
    const field = event.target;
    setDraft((current) => ({
      ...current,
      [field.name]: field.type === 'checkbox' ? field.checked : field.value,
    }));
  }

  function showEditor(section) {
    setError('');
    setStatus('');
    setEditor(section);
  }

  function editStoreFilter(filter = { id: null, name: '' }) {
    setStatus('');
    setError('');
    setFilterDraft(filter);
  }

  function saveStoreFilter(event) {
    event.preventDefault();
    return perform(async () => {
      const { id, name } = filterDraft;
      const saved = await adminRequest('save_filter', { id: id || null, name });
      setFilters((current) => [...current.filter((filter) => filter.id !== saved.id), saved]
        .sort((a, b) => a.name.localeCompare(b.name)));
      setFilterDraft(saved);
      void onChange();
      setStatus('Store filter saved.');
    });
  }

  function changeFooter(event) {
    const { name, value } = event.target;
    setFooter((current) => ({ ...current, [name]: value }));
  }

  function changeOfferStrip(event) {
    const { name, type, checked, value } = event.target;
    setOfferStrip((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }));
  }

  function saveOfferStrip(event) {
    event.preventDefault();
    return perform(async () => {
      setOfferStrip(await adminRequest('save_offer_strip', offerStrip));
      await onChange();
      setStatus('Offer strip saved.');
    });
  }

  function saveFooter(event) {
    event.preventDefault();
    return perform(async () => {
      setFooter(await adminRequest('save_footer', footer));
      void onChange();
      setStatus('Homepage footer saved.');
    });
  }

  function changeBanner(event) {
    const { name, type, value, checked } = event.target;
    const nextValue = name === 'filterId' ? (value ? Number(value) : null) : type === 'checkbox' ? checked : value;
    setBanner((current) => ({ ...current, [name]: nextValue }));
  }

  function toggleDealJersey(slug, checked) {
    setBanner((current) => ({
      ...current,
      dealJerseySlugs: checked ? [...current.dealJerseySlugs, slug] : current.dealJerseySlugs.filter((selected) => selected !== slug),
    }));
  }

  function uploadBanner(event) {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    return perform(async () => {
      if (!imageTypes.includes(file.type) || file.size > maxPhotoBytes) {
        throw new Error('Choose a JPEG, PNG or WebP image up to 5 MB.');
      }
      const { url } = await uploadPhoto(file);
      setBanner((current) => ({ ...current, artworkUrl: url }));
    });
  }

  function saveBanner(event) {
    event.preventDefault();
    return perform(async () => {
      const saved = bannerWithDefaults(await adminRequest('save_banner', {
        ...banner,
        logoHoldSeconds: Number(banner.logoHoldSeconds),
        fadeDurationMs: Number(banner.fadeDurationMs),
      }));
      setBanner(saved);
      setHasBanner(true);
      void onChange();
      setStatus('Homepage banner saved.');
    });
  }

  function removeBanner() {
    setConfirmation({
      title: 'Remove homepage banner?',
      message: 'The banner and its saved settings will be removed.',
      confirmLabel: 'Remove banner',
      onConfirm: () => perform(async () => {
        await adminRequest('remove_banner');
        setBanner(bannerWithDefaults(defaultHomeBanner));
        setHasBanner(false);
        await onChange();
        setStatus('Homepage banner removed.');
      }),
    });
  }

  function toggleSize(size) {
    setDraft((current) => ({
      ...current,
      selectedSizes: current.selectedSizes.includes(size)
        ? current.selectedSizes.filter((selected) => selected !== size)
        : [...current.selectedSizes, size],
    }));
  }

  function toggleJerseyFilter(id) {
    setDraft((current) => ({
      ...current,
      filterIds: current.filterIds.includes(id) ? current.filterIds.filter((selected) => selected !== id) : [...current.filterIds, id],
    }));
  }

  function changeMeasurement(size, field, value) {
    setDraft((current) => {
      const row = measurementsFor(current.sizeGuide, size);
      return {
        ...current,
        sizeGuide: [...current.sizeGuide.filter((entry) => sizeKey(entry.size) !== sizeKey(size)), { ...row, size, [field]: value }],
      };
    });
  }

  function updateProduct(product) {
    setProducts((current) => current.some(({ slug }) => slug === product.slug)
      ? current.map((item) => item.slug === product.slug ? product : item)
      : [...current, product]);
    setDraft(draftFor(product));
    void onChange();
  }

  function save(event) {
    event.preventDefault();
    return perform(async () => {
      const { slug, selectedSizes, customSizes, sizeGuide, ...fields } = draft;
      const product = await adminRequest('save_product', { slug: slug || null, input: {
        ...fields,
        sizes,
        sizeGuide: sizes.map((size) => {
          const { chestWidthCm, lengthCm } = measurementsFor(sizeGuide, size);
          return {
            size,
            chestWidthCm: chestWidthCm ? Number(chestWidthCm) : null,
            lengthCm: lengthCm ? Number(lengthCm) : null,
          };
        }).filter((row) => row.chestWidthCm !== null || row.lengthCm !== null),
      } });
      updateProduct(product);
      setStatus(product.published ? 'Published jersey saved.' : 'Draft jersey saved.');
    });
  }

  function unpublish() {
    return perform(async () => {
      updateProduct(await adminRequest('unpublish', { slug: draft.slug }));
      setStatus('Jersey unpublished.');
    });
  }

  function removeJersey() {
    if (!editedProduct) return;
    const { slug } = editedProduct;
    setConfirmation({
      title: 'Remove jersey?',
      message: `Permanently remove ${editedProduct.name}? This cannot be undone.`,
      confirmLabel: 'Remove jersey',
      onConfirm: () => perform(async () => {
        await adminRequest('remove_product', { slug });
        setProducts((current) => current.filter((product) => product.slug !== slug));
        setDraft(draftFor());
        setBanner((current) => bannerWithoutJersey(current, slug));
        await onChange();
        setStatus('Jersey removed.');
      }),
    });
  }

  function upload(event) {
    const files = [...event.target.files];
    event.target.value = '';
    if (!files.length) return;
    return perform(async () => {
      if (draft.gallery.length + files.length > maxPhotos) throw new Error(`Add up to ${maxPhotos} photos per jersey.`);
      if (files.some((file) => !imageTypes.includes(file.type) || file.size > maxPhotoBytes)) {
        throw new Error('Choose JPEG, PNG or WebP files up to 5 MB each.');
      }
      for (const file of files) {
        const { url } = await uploadPhoto(file);
        setDraft((current) => ({ ...current, gallery: [...current.gallery, url], cover: current.cover ?? url }));
      }
      setStatus('Photos uploaded. Save the jersey to keep these selections.');
    });
  }

  function removePhoto(url) {
    setDraft((current) => {
      const gallery = current.gallery.filter((photo) => photo !== url);
      return {
        ...current,
        gallery,
        cover: current.cover === url ? gallery[0] ?? null : current.cover,
        hoverPhoto: current.hoverPhoto === url ? null : current.hoverPhoto,
        featuredCover: current.featuredCover === url ? null : current.featuredCover,
      };
    });
  }

  return (
    <section className="collection catalog-admin" aria-labelledby="admin-title">
      <header className="collection-heading">
        <div><h1 id="admin-title">Catalog editor</h1></div>
        {session?.authenticated && <button className="button button-red" type="button" onClick={signOut} disabled={busy}>Sign out</button>}
      </header>
      {session?.authenticated && (
        <div className="admin-editor-switch" role="group" aria-label="Admin editors">
          <button type="button" className="button" disabled={busy} aria-pressed={editor === 'jerseys'} onClick={() => showEditor('jerseys')}>Jerseys</button>
          <button type="button" className="button" disabled={busy || !filters} aria-pressed={editor === 'filters'} onClick={() => showEditor('filters')}>Store Filters</button>
          <button type="button" className="button" disabled={busy || !banner} aria-pressed={editor === 'banner'} onClick={() => showEditor('banner')}>Homepage Banner</button>
          <button type="button" className="button" disabled={busy || !offerStrip} aria-pressed={editor === 'offer-strip'} onClick={() => showEditor('offer-strip')}>Offer Strip</button>
          <button type="button" className="button" disabled={busy || !footer} aria-pressed={editor === 'footer'} onClick={() => showEditor('footer')}>Homepage footer</button>
        </div>
      )}
      {error && <p className="admin-message" role="alert">{error}</p>}
      {status && <p className="admin-message" role="status">{status}</p>}
      {!session ? <p role="status">Checking sign-in…</p> : !session.authenticated ? (
        session.configured ? (
          <form className="admin-form admin-login" onSubmit={signIn}>
            <label htmlFor="owner-email">Email<input id="owner-email" name="email" type="email" autoComplete="username" spellCheck={false} required /></label>
            <label htmlFor="owner-password">Password<input id="owner-password" name="password" type="password" autoComplete="current-password" required /></label>
            <button className="button button-red" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          </form>
        ) : !error && <p>Configure the Supabase connection to enable sign-in.</p>
      ) : editor === 'filters' && filters ? (
        <div className="admin-layout">
          <aside className="admin-catalog" aria-label="Store filters">
            <button type="button" className="button button-red" disabled={busy} onClick={() => editStoreFilter()}>Add filter</button>
            <ul>
              {filters.map((filter) => (
                <li key={filter.id}>
                  <button type="button" disabled={busy} aria-pressed={filterDraft.id === filter.id} onClick={() => editStoreFilter(filter)}>
                    {filter.name}
                  </button>
                </li>
              ))}
            </ul>
          </aside>
          <form className="admin-form" onSubmit={saveStoreFilter}>
            <h2>{filterDraft.id ? 'Edit Store filter' : 'New Store filter'}</h2>
            <label>Filter name
              <input name="filterName" value={filterDraft.name} onChange={({ target }) => setFilterDraft({ ...filterDraft, name: target.value })}
                maxLength={storeFilterNameLimit} disabled={busy} required />
            </label>
            <div className="admin-actions">
              <button className="button button-red" disabled={busy}>{busy ? 'Working…' : 'Save filter'}</button>
            </div>
          </form>
        </div>
      ) : editor === 'banner' && banner ? (
        <BannerEditor banner={banner} hasBanner={hasBanner} products={products} filters={filters} busy={busy} onChange={changeBanner}
          onToggleDealJersey={toggleDealJersey} onUpload={uploadBanner} onSave={saveBanner} onRemove={removeBanner} />
      ) : editor === 'offer-strip' && offerStrip ? (
        <form className="admin-form admin-footer-form" onSubmit={saveOfferStrip}>
          <h2>Offer Strip</h2>
          <fieldset disabled={busy} className="admin-fields">
            <label className="admin-checkbox admin-wide">
              <input type="checkbox" name="enabled" checked={offerStrip.enabled} onChange={changeOfferStrip} /> Show offer strip
            </label>
            <label className="admin-wide">Offer title
              <input name="title" value={offerStrip.title} onChange={changeOfferStrip} maxLength={offerStripLimits.title} />
            </label>
            <label className="admin-wide">Offer message
              <input name="message" value={offerStrip.message} onChange={changeOfferStrip} maxLength={offerStripLimits.message} required={offerStrip.enabled} />
            </label>
            <label>Link text (optional)
              <input name="linkText" value={offerStrip.linkText} onChange={changeOfferStrip} maxLength={offerStripLimits.linkText} required={Boolean(offerStrip.linkUrl)} />
            </label>
            <label>Link destination (optional)
              <input name="linkUrl" value={offerStrip.linkUrl} onChange={changeOfferStrip} maxLength={offerStripLimits.linkUrl}
                placeholder="/store or https://example.com" required={Boolean(offerStrip.linkText)} />
            </label>
          </fieldset>
          <div className="admin-actions">
            <button className="button button-red" disabled={busy}>{busy ? 'Working…' : 'Save offer strip'}</button>
          </div>
        </form>
      ) : editor === 'footer' && footer ? (
        <form className="admin-form admin-footer-form" onSubmit={saveFooter}>
          <h2>Homepage footer</h2>
          <fieldset disabled={busy} className="admin-fields">
            <label>Owner name<input name="ownerName" value={footer.ownerName} onChange={changeFooter} maxLength={100} /></label>
            <label>Owner title<input name="ownerTitle" value={footer.ownerTitle} onChange={changeFooter} maxLength={80} /></label>
            <label className="admin-wide">Contact email<input name="email" inputMode="email" autoComplete="email" value={footer.email} onChange={changeFooter} maxLength={254} /></label>
            <label>Facebook URL<input type="url" name="facebookUrl" value={footer.facebookUrl} onChange={changeFooter} maxLength={2048} /></label>
            <label>Instagram URL<input type="url" name="instagramUrl" value={footer.instagramUrl} onChange={changeFooter} maxLength={2048} /></label>
            <label className="admin-wide">Delivery partner name<input name="deliveryPartner" value={footer.deliveryPartner} onChange={changeFooter} maxLength={100} /></label>
          </fieldset>
          <div className="admin-actions">
            <button className="button button-red" disabled={busy}>{busy ? 'Working…' : 'Save footer'}</button>
          </div>
        </form>
      ) : (
        <div className="admin-layout">
          <aside className="admin-catalog" aria-label="Catalog jerseys">
            <button type="button" className="button button-red" disabled={busy} onClick={() => edit()}>Add jersey</button>
            <ul>
              {products.map((product) => (
                <li key={product.slug}>
                  <button type="button" disabled={busy} aria-pressed={draft.slug === product.slug} onClick={() => edit(product)}>
                    {product.name}
                    <span>{product.published ? 'Published' : 'Draft'}</span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>
          <form className="admin-form" onSubmit={save}>
            <h2>{draft.slug ? 'Edit jersey' : 'New jersey'}</h2>
            <fieldset disabled={busy} className="admin-fields">
              <label>Name<input name="name" value={draft.name} onChange={change} maxLength={100} required /></label>
              <label>Team<input name="team" value={draft.team} onChange={change} maxLength={70} required /></label>
              <label>Season<input name="season" value={draft.season} onChange={change} maxLength={40} /></label>
              <label>Edition<input name="edition" value={draft.edition} onChange={change} maxLength={60} /></label>
              <label>Price (INR)<input name="price" inputMode="decimal" type="number" min="0" max="9999999.99" step="0.01" value={draft.price} onChange={change} /></label>
              <label>Availability
                <select name="availability" value={draft.availability} onChange={change}>
                  <option value="">Unspecified</option>
                  {Object.entries(availabilityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              {filters?.length > 0 && (
                <fieldset className="admin-wide admin-checklist">
                  <legend>Store filters</legend>
                  {filters.map(({ id, name }) => (
                    <label className="admin-checkbox" key={id}>
                      <input type="checkbox" name="filterIds" value={id} checked={draft.filterIds.includes(id)}
                        onChange={() => toggleJerseyFilter(id)} />
                      {name}
                    </label>
                  ))}
                </fieldset>
              )}
              <fieldset className="admin-wide admin-sizes">
                <legend>Sizes</legend>
                <div className="admin-size-toggles">
                  {standardSizes.map((size) => (
                    <button key={size} type="button" aria-pressed={draft.selectedSizes.includes(size)} onClick={() => toggleSize(size)}>
                      {size}
                    </button>
                  ))}
                </div>
                <label>Custom sizes
                  <input name="customSizes" value={draft.customSizes} onChange={change} placeholder="XS, 3XL, Youth M" />
                </label>
              </fieldset>
              {sizes.length > 0 && (
                <details className="admin-wide admin-size-guide">
                  <summary>Size guide measurements (optional)</summary>
                  <p>Measure the jersey laid flat. Enter the chest width across the front and the length in centimetres.</p>
                  {sizes.map((size) => {
                    const row = measurementsFor(draft.sizeGuide, size);
                    return (
                      <div className="admin-measurements" key={size}>
                        <span>{size}</span>
                        <label>Chest width (cm)
                          <input type="number" step="any" value={row.chestWidthCm ?? ''}
                            aria-label={`Chest width (cm), ${size}`}
                            onChange={(event) => changeMeasurement(size, 'chestWidthCm', event.target.value)} />
                        </label>
                        <label>Length (cm)
                          <input type="number" step="any" value={row.lengthCm ?? ''}
                            aria-label={`Length (cm), ${size}`}
                            onChange={(event) => changeMeasurement(size, 'lengthCm', event.target.value)} />
                        </label>
                      </div>
                    );
                  })}
                </details>
              )}
              <label className="admin-wide">Description<textarea name="description" rows={5} maxLength={2000} value={draft.description} onChange={change} /></label>
              <div className="admin-wide">
                <label>Jersey photos (up to {maxPhotos}, 5 MB each)
                  <input type="file" accept={imageTypes.join(',')} multiple onChange={upload} disabled={draft.gallery.length >= maxPhotos} />
                </label>
                {draft.gallery.length > 0 && (
                  <ul className="admin-photos">
                    {draft.gallery.map((url, index) => (
                      <li key={url}>
                        <img src={photoPreview(url)} alt={`Jersey photo ${index + 1}`} />
                        <label>
                          <input type="radio" name="cover" checked={draft.cover === url} onChange={() => setDraft({ ...draft, cover: url })} />
                          Cover photo {index + 1}
                        </label>
                        <button type="button" className="store-clear" onClick={() => removePhoto(url)}>Remove</button>
                      </li>
                    ))}
                  </ul>
                )}
                <PhotoChoices legend="Store hover photo" name="hoverPhoto" photos={draft.gallery}
                  value={draft.hoverPhoto} fallback={{ label: 'None' }}
                  onChange={(url) => setDraft((current) => ({ ...current, hoverPhoto: url }))} />
              </div>
              <div className="admin-wide">
                <label className="admin-checkbox">
                  <input type="checkbox" name="featured" checked={draft.featured} onChange={change} /> Show in Featured
                </label>
                {draft.featured && (draft.gallery.length || originalFeaturedCover ? (
                  <PhotoChoices legend="Featured cover" name="featuredCover" photos={draft.gallery} value={draft.featuredCover}
                    fallback={originalFeaturedCover ? { label: 'Original artwork', photo: originalFeaturedCover } : null}
                    onChange={(url) => setDraft((current) => ({ ...current, featuredCover: url }))} />
                ) : <p>Upload a jersey photo to select a Featured cover.</p>)}
              </div>
              <label className="admin-wide admin-checkbox">
                <input type="checkbox" name="published" checked={draft.published} onChange={change} /> Published
              </label>
            </fieldset>
            <div className="admin-actions">
              <button className="button button-red" disabled={busy || (draft.featured && !draft.gallery.length && !originalFeaturedCover)}>
                {busy ? 'Working…' : 'Save jersey'}
              </button>
              {editedProduct?.published && (
                <button type="button" className="store-clear" onClick={unpublish} disabled={busy}>Unpublish jersey</button>
              )}
              {editedProduct && <button type="button" className="store-clear" onClick={removeJersey} disabled={busy}>Remove jersey</button>}
            </div>
          </form>
        </div>
      )}
      {confirmation && <ConfirmDialog {...confirmation} onCancel={() => setConfirmation(null)} />}
    </section>
  );
}
