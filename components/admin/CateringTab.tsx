'use client';

import { useMemo, useState } from 'react';
import Icon from '@/components/Icon';
import { useOrders } from '@/lib/orders-store';
import { useLocationCtx } from '@/lib/location-store';
import type { Order } from '@/lib/data';

/* Onglet Traiteur du dashboard : demandes de devis (baptêmes,
   mariages…) reçues du formulaire public « /traiteur ». Elles vivent
   dans le flux temps réel des commandes (type:'traiteur') : chaque
   dashboard ne voit que SON restaurant. Pas de paiement en ligne —
   le restaurateur appelle le client et marque la demande traitée
   quand c'est réglé entre eux. */

const dateFmt = (iso?: string) => {
  if (!iso) return null;
  const d = new Date(iso + 'T12:00:00');
  return isNaN(d.getTime()) ? null : d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
};

const timeFmt = (ts: number) =>
  new Date(ts).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export default function CateringTab({ locationId }: { locationId?: string }) {
  const { orders: all } = useOrders();
  const { locations } = useLocationCtx();
  const [showDone, setShowDone] = useState(false);

  const mine = useMemo(
    () =>
      (locationId
        ? all.filter((o) => o.type === 'traiteur' && (!o.locationId || o.locationId === locationId))
        : all.filter((o) => o.type === 'traiteur')
      ).sort((a, b) => b.createdAt - a.createdAt),
    [all, locationId]
  );
  const fresh = mine.filter((o) => o.status !== 'terminee');
  const done = mine.filter((o) => o.status === 'terminee');
  const visible = showDone ? done : fresh;

  const setStatus = async (o: Order) => {
    try {
      const res = await fetch('/api/traiteur', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ id: o.id, status: o.status === 'terminee' ? 'nouvelle' : 'terminee' }),
      });
      if (!res.ok) throw new Error();
    } catch {
      alert('Mise à jour impossible — réessayez.');
    }
  };

  const remove = async (o: Order) => {
    if (!confirm(`Supprimer définitivement la demande de ${o.customer?.name || 'ce client'} ?`)) return;
    try {
      const res = await fetch(`/api/traiteur?id=${encodeURIComponent(o.id)}`, { method: 'DELETE', credentials: 'same-origin' });
      if (!res.ok) throw new Error();
    } catch {
      alert('Suppression impossible — réessayez.');
    }
  };

  const loc = locations.find((l) => l.id === locationId) || locations[0];

  return (
    <div className="admin-stack">
      <div className="orders-stats">
        <div className="ostat">
          <b>{fresh.length}</b>
          <span>demandes en attente</span>
        </div>
      </div>

      <div className="ap-toolbar">
        <label className="solid-toggle">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
          Afficher les demandes traitées ({done.length})
        </label>
      </div>

      {visible.length === 0 && (
        <div className="admin-panel">
          <p className="ap-empty">
            Aucune demande traiteur {showDone ? 'traitée' : 'en attente'} pour l&apos;instant. Le formulaire « Traiteur »
            du site {loc ? `de ${loc.city} ` : ''}fera arriver les demandes de devis ici, en temps réel.
          </p>
        </div>
      )}

      {visible.map((o) => {
        const telHref = `tel:+33${(o.customer?.phone || '').replace(/\D/g, '').slice(1)}`;
        const when = dateFmt(o.eventDate);
        return (
          <div className={`order-card st-${o.status === 'terminee' ? 'terminee' : 'nouvelle'}`} key={o.id}>
            <div className="oc-head">
              <b className="oc-num">{o.customer?.name || 'Client'}</b>
              <span className="oc-time">reçue le {timeFmt(o.createdAt)} · {o.num || o.id}</span>
              <span className="chip gold">{o.eventType || 'Événement'}</span>
              <span className={`chip ${o.status === 'terminee' ? 'green' : 'red'}`}>
                {o.status === 'terminee' ? 'Traitée' : 'À rappeler'}
              </span>
            </div>

            <div className="oc-totals">
              {when && <span>📅 {when}</span>}
              {o.guests ? <span>👥 {o.guests} convives</span> : null}
              {o.customer?.email && <span>✉️ {o.customer.email}</span>}
            </div>

            <div className="oc-customer">
              <span>
                <Icon name="phone" size={13} />
                <a href={telHref}>{o.customer?.phone}</a>
              </span>
            </div>

            <div className="oc-items">
              <span style={{ whiteSpace: 'pre-wrap', display: 'block', maxWidth: '100%' }}>{o.message}</span>
            </div>

            <div className="oc-actions">
              <a className="btn btn-ghost small" href={telHref}>
                <Icon name="phone" size={13} /> Appeler
              </a>
              <button className="btn btn-ghost small" onClick={() => setStatus(o)}>
                <Icon name="check" size={13} /> {o.status === 'terminee' ? 'Remettre en attente' : 'Marquer traitée'}
              </button>
              <button className="btn btn-ghost small" onClick={() => remove(o)}>
                <Icon name="trash" size={13} /> Supprimer
              </button>
            </div>
          </div>
        );
      })}

      <p className="ap-help">
        Pas de paiement en ligne pour le traiteur : appelez le client, convenez du devis (à emporter ou sur place),
        puis marquez la demande traitée.
      </p>
    </div>
  );
}
