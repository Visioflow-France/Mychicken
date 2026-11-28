'use client';

import { useMemo, useState } from 'react';
import Icon from '@/components/Icon';
import { useToast } from '@/lib/toast';
import { fmt, productState, promoPrice, type MenuData, type Product } from '@/lib/data';
import variants from '@/lib/photo-variants.json';

/* Bibliothèque photo locale (public/photos, livrée avec le site —
   zéro Firebase Storage, donc zéro besoin du plan Blaze). */
const LIBRARY: string[] = Object.keys(variants as Record<string, number[]>);

type Mutate = (fn: (d: MenuData) => MenuData) => void;

const slug = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'produit';

const emptyProduct = (cat: string): Product => ({
  id: '',
  name: '',
  price: 5,
  cat,
  img: '',
  desc: '',
  popular: false,
  available: true,
});

export default function ProductsTab({ draft, mutate, locationId: locId }: { draft: MenuData; mutate: Mutate; locationId?: string }) {
  const toast = useToast();
  const [filterCat, setFilterCat] = useState('all');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Product | null>(null); // produit en cours d'édition (copie)
  const [isNew, setIsNew] = useState(false);
  const [photoSearch, setPhotoSearch] = useState('');
  /* État par resto pour l'affichage des pastilles et boutons. */
  const stateOf = (p: Product) => productState(p, locId);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return draft.products
      .filter((p) => filterCat === 'all' || p.cat === filterCat)
      .filter((p) => !q || p.name.toLowerCase().includes(q) || p.id.includes(q));
  }, [draft.products, filterCat, search]);

  const catLabel = (id: string) => draft.categories.find((c) => c.id === id)?.label || id;

  const save = () => {
    if (!editing) return;
    if (!editing.name.trim()) {
      toast('Donnez un nom au produit');
      return;
    }
    const price = Number(editing.price);
    if (!(price >= 0)) {
      toast('Prix invalide');
      return;
    }
    const clean: Product = {
      ...editing,
      price: Math.round(price * 100) / 100,
      name: editing.name.trim(),
      img: editing.img.trim(),
      desc: editing.desc.trim(),
    };
    mutate((d) => {
      if (isNew) {
        const id = clean.id.trim() || `${slug(clean.name)}-${Date.now().toString(36).slice(-4)}`;
        return { ...d, products: [...d.products, { ...clean, id }] };
      }
      return { ...d, products: d.products.map((p) => (p.id === clean.id ? clean : p)) };
    });
    setEditing(null);
    toast(isNew ? 'Produit ajouté au brouillon' : 'Produit modifié — pensez à publier');
  };

  const remove = (p: Product) => {
    if (!confirm(`Supprimer « ${p.name} » de la carte ?`)) return;
    mutate((d) => {
      const promos = { ...d.promos };
      delete promos[p.id];
      return { ...d, products: d.products.filter((x) => x.id !== p.id), promos };
    });
    toast('Produit supprimé du brouillon');
  };

  /* Bascules « best-seller » et « épuisé » : PROPRES au restaurant
     ouvert (champ loc) — Saint-Mard peut épuiser un plat que Persan
     vend encore. Le reste (nom, prix, photo…) reste commun. */
  const toggle = (id: string, field: 'popular' | 'available') =>
    mutate((d) => ({
      ...d,
      products: d.products.map((p) => {
        if (p.id !== id) return p;
        if (!locId) return { ...p, [field]: field === 'available' ? p.available !== false ? false : true : !p.popular };
        const cur = productState(p, locId);
        const next = field === 'available' ? !cur.available : !cur.popular;
        return { ...p, loc: { ...(p.loc || {}), [locId]: { ...(p.loc?.[locId] || {}), [field]: next } } };
      }),
    }));

  const setPromo = (id: string, promo: MenuData['promos'][string] | undefined) =>
    mutate((d) => {
      const promos = { ...d.promos };
      if (promo) promos[id] = promo;
      else delete promos[id];
      return { ...d, promos };
    });

  return (
    <div className="admin-panel">
      <div className="ap-toolbar">
        <div className="ap-filters">
          <select value={filterCat} onChange={(e) => setFilterCat(e.target.value)} aria-label="Filtrer par catégorie">
            <option value="all">Toutes les catégories</option>
            {draft.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un produit…"
            aria-label="Rechercher"
          />
        </div>
        <button
          className="btn btn-solid ap-add"
          onClick={() => {
            setEditing(emptyProduct(filterCat === 'all' ? draft.categories[0]?.id || 'menus' : filterCat));
            setIsNew(true);
          }}
        >
          <Icon name="plus" size={14} strokeWidth={2.4} /> Nouveau produit
        </button>
      </div>

      <div className="ap-list">
        {rows.map((p) => {
          const promo = draft.promos[p.id];
          const finalPrice = promoPrice(p.price, promo);
          return (
            <div className="ap-row" key={p.id}>
              <span className="ap-thumb">
                {p.img ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={p.img} alt="" /> : null}
              </span>
              <div className="ap-info">
                <b>{p.name}</b>
                <span className="ap-cat">
                  {catLabel(p.cat)}
                  {stateOf(p).popular && <i className="chip gold">Best-seller</i>}
                  {!stateOf(p).available && <i className="chip red">Épuisé</i>}
                  {promo && <i className="chip green">Promo {fmt(finalPrice)}</i>}
                </span>
              </div>
              <span className="ap-price">
                {promo && finalPrice !== p.price && <s>{fmt(p.price)}</s>}
                {fmt(finalPrice)}
              </span>
              <div className="ap-actions">
                <button
                  className="icon-btn"
                  title={stateOf(p).popular ? 'Retirer des best-sellers (ce restaurant)' : 'Marquer best-seller (ce restaurant)'}
                  onClick={() => toggle(p.id, 'popular')}
                >
                  <Icon name="heart" size={15} />
                </button>
                <button
                  className="icon-btn"
                  title={!stateOf(p).available ? 'Remettre en vente (ce restaurant)' : 'Marquer épuisé (ce restaurant)'}
                  onClick={() => toggle(p.id, 'available')}
                >
                  <Icon name={!stateOf(p).available ? 'close' : 'check'} size={15} />
                </button>
                <button
                  className="icon-btn edit"
                  title="Modifier"
                  onClick={() => {
                    setEditing({ ...p });
                    setIsNew(false);
                  }}
                >
                  <Icon name="edit" size={15} />
                </button>
                <button className="icon-btn danger" title="Supprimer" onClick={() => remove(p)}>
                  <Icon name="trash" size={15} />
                </button>
              </div>
            </div>
          );
        })}
        {rows.length === 0 && <p className="ap-empty">Aucun produit ne correspond.</p>}
      </div>

      {/* ---------- Modale d'édition ---------- */}
      {editing && (
        <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && setEditing(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label="Édition du produit">
            <div className="modal-head">
              <h3>{isNew ? 'Nouveau produit' : `Modifier — ${editing.name}`}</h3>
              <button className="icon-btn" onClick={() => setEditing(null)} aria-label="Fermer">
                <Icon name="close" size={16} />
              </button>
            </div>

            <div className="modal-body">
              <div className="f-group">
                <label>Nom</label>
                <input
                  type="text"
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="Menu Cuisse…"
                />
              </div>

              <div className="form-grid">
                <div className="f-group">
                  <label>Prix (€)</label>
                  <input
                    type="number"
                    step="0.10"
                    min="0"
                    value={editing.price}
                    onChange={(e) => setEditing({ ...editing, price: Number(e.target.value) })}
                  />
                </div>
                <div className="f-group">
                  <label>Catégorie</label>
                  <select
                    value={editing.cat}
                    onChange={(e) => setEditing({ ...editing, cat: e.target.value })}
                  >
                    {draft.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="f-group">
                <label>Photo — bibliothèque locale (aucun stockage cloud)</label>
                <input
                  type="search"
                  value={photoSearch}
                  onChange={(e) => setPhotoSearch(e.target.value)}
                  placeholder="Filtrer les photos (ex. menu, poulet, frites)…"
                  aria-label="Filtrer la bibliothèque photo"
                />
                <div
                  className="photo-library"
                  role="listbox"
                  aria-label="Bibliothèque de photos"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(72px, 1fr))',
                    gap: 6,
                    maxHeight: 180,
                    overflowY: 'auto',
                    marginTop: 6,
                  }}
                >
                  {LIBRARY.filter((src) =>
                    !photoSearch.trim() || src.toLowerCase().includes(photoSearch.trim().toLowerCase())
                  ).map((src) => (
                    <button
                      type="button"
                      key={src}
                      role="option"
                      aria-selected={editing.img === src}
                      title={src}
                      onClick={() => setEditing({ ...editing, img: src })}
                      style={{
                        padding: 0,
                        border: editing.img === src ? '2px solid var(--accent, #f59e0b)' : '2px solid transparent',
                        borderRadius: 8,
                        background: 'none',
                        cursor: 'pointer',
                        lineHeight: 0,
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={src}
                        alt=""
                        loading="lazy"
                        style={{ width: '100%', height: 54, objectFit: 'cover', borderRadius: 6 }}
                      />
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={editing.img}
                  onChange={(e) => setEditing({ ...editing, img: e.target.value })}
                  placeholder="/photos/… ou https://…"
                  style={{ marginTop: 6 }}
                />
                {editing.img && (
                  <button
                    type="button"
                    className="btn btn-ghost small"
                    style={{ marginTop: 6 }}
                    onClick={() => setEditing({ ...editing, img: '' })}
                  >
                    <Icon name="trash" size={13} /> Retirer la photo
                  </button>
                )}
                <p className="upload-hint">
                  Nouvelle photo ? Déposez le fichier dans <code>public/photos/</code> puis lancez
                  <code> node scripts/optimize-photos.mjs</code> — elle apparaîtra ici au prochain déploiement.
                </p>
                {editing.img && (
                  <span className="ap-thumb big">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={editing.img} alt="Aperçu" />
                  </span>
                )}
              </div>

              <div className="f-group">
                <label>Description</label>
                <textarea
                  style={{ minHeight: '80px' }}
                  value={editing.desc}
                  onChange={(e) => setEditing({ ...editing, desc: e.target.value })}
                  placeholder="1 cuisse + 1 accompagnement + 1 boisson 33 cl"
                />
              </div>

              <div className="check-row">
                <label className="check-opt">
                  <input
                    type="checkbox"
                    checked={productState(editing, locId).popular}
                    onChange={(e) => {
                      const on = e.target.checked;
                      setEditing(
                        locId
                          ? { ...editing, loc: { ...(editing.loc || {}), [locId]: { ...(editing.loc?.[locId] || {}), popular: on } } }
                          : { ...editing, popular: on }
                      );
                    }}
                  />
                  Best-seller{locId ? ' (ce restaurant)' : ''}
                </label>
                <label className="check-opt">
                  <input
                    type="checkbox"
                    checked={productState(editing, locId).available}
                    onChange={(e) => {
                      const on = e.target.checked;
                      setEditing(
                        locId
                          ? { ...editing, loc: { ...(editing.loc || {}), [locId]: { ...(editing.loc?.[locId] || {}), available: on } } }
                          : { ...editing, available: on }
                      );
                    }}
                  />
                  Disponible à la vente{locId ? ' (ce restaurant)' : ''}
                </label>
              </div>

              {/* Promo produit */}
              <div className="promo-editor">
                <label>Promo sur ce produit</label>
                {!isNew && !draft.promos[editing.id] && (
                  <div className="pe-add">
                    <select
                      defaultValue="percent"
                      id="peType"
                      aria-label="Type de promo"
                    >
                      <option value="percent">− %</option>
                      <option value="amount">− €</option>
                      <option value="price">Nouveau prix</option>
                    </select>
                    <input type="number" step="0.10" min="0" id="peValue" placeholder="Valeur" aria-label="Valeur de la promo" />
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => {
                        const type = (document.getElementById('peType') as HTMLSelectElement).value as 'percent' | 'amount' | 'price';
                        const value = Number((document.getElementById('peValue') as HTMLInputElement).value);
                        if (!(value > 0)) return toast('Indiquez une valeur de promo');
                        setPromo(editing.id, { type, value });
                      }}
                    >
                      Ajouter la promo
                    </button>
                  </div>
                )}
                {draft.promos[editing.id] && (
                  <div className="pe-current">
                    <span>
                      {draft.promos[editing.id]!.type === 'percent' && `−${draft.promos[editing.id]!.value} %`}
                      {draft.promos[editing.id]!.type === 'amount' && `−${fmt(draft.promos[editing.id]!.value)}`}
                      {draft.promos[editing.id]!.type === 'price' && `prix fixe ${fmt(draft.promos[editing.id]!.value)}`}
                      {' → '}<b>{fmt(promoPrice(editing.price, draft.promos[editing.id]))}</b>
                    </span>
                    <button type="button" className="icon-btn danger" onClick={() => setPromo(editing.id, undefined)}>
                      <Icon name="trash" size={14} />
                    </button>
                  </div>
                )}
                {isNew && <p className="pe-note">Enregistrez d&apos;abord le produit, puis ajoutez sa promo.</p>}
              </div>
            </div>

            <div className="modal-foot">
              <button className="btn btn-ghost" onClick={() => setEditing(null)}>
                Annuler
              </button>
              <button className="btn btn-solid" onClick={save}>
                {isNew ? 'Ajouter au brouillon' : 'Enregistrer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
