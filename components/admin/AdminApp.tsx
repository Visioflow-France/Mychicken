'use client';

/* ================================================================
   DASHBOARD ADMIN — My Chicken
   • Carte : produits, catégories, prix, images — édition complète
   • Promos : promos produit, codes panier, bandeau du site
   • Commandes : temps réel, statuts, paiement
   • Réglages : ouvert/fermé, frais de livraison, minimum

   Les modifications sont d'abord un BROUILLON local ; le bouton
   « Publier » les pousse en temps réel (Firestore ou localStorage
   en mode démo) sur TOUS les écrans des visiteurs.
   ================================================================ */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMenu } from '@/lib/menu-store';
import { useToast } from '@/lib/toast';
import { checkSession, login, loginFirebase, loginIdentity, logout, publishMenu, resetMenu } from '@/lib/admin-client';
import { sameData, type MenuData } from '@/lib/data';
import Icon, { RoosterMark } from '@/components/Icon';
import ProductsTab from './ProductsTab';
import CategoriesTab from './CategoriesTab';
import PromosTab from './PromosTab';
import OrdersTab from './OrdersTab';
import CateringTab from './CateringTab';
import SettingsTab from './SettingsTab';
import LocationsTab from './LocationsTab';
import { useLocationCtx } from '@/lib/location-store';

type Tab = 'orders' | 'all-orders' | 'catering' | 'products' | 'categories' | 'promos' | 'restaurants' | 'settings';

const TABS: { id: Tab; label: string; icon: Parameters<typeof Icon>[0]['name'] }[] = [
  { id: 'orders', label: 'Commandes', icon: 'bag' },
  { id: 'all-orders', label: 'Toutes les commandes', icon: 'menu' },
  { id: 'catering', label: 'Traiteur', icon: 'heart' },
  { id: 'products', label: 'Carte', icon: 'utensils' },
  { id: 'categories', label: 'Catégories', icon: 'menu' },
  { id: 'promos', label: 'Promos', icon: 'tag' },
  { id: 'restaurants', label: 'Restaurants', icon: 'pin' },
  { id: 'settings', label: 'Réglages', icon: 'scooter' },
];

export default function AdminApp() {
  const toast = useToast();
  const { menu, source } = useMenu();
  const { locations, current, choose, locationId } = useLocationCtx();
  const [authed, setAuthed] = useState<boolean | null>(null); // null = vérification en cours
  const [defaultPassword, setDefaultPassword] = useState(false);
  const [authMode, setAuthMode] = useState<'firebase' | 'users' | 'password'>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);
  const [tab, setTab] = useState<Tab>('orders');
  const [draft, setDraft] = useState<MenuData>(menu);
  const [publishing, setPublishing] = useState(false);

  /* Sous-domaine dédié (ex. persan.mondomaine.fr) : SEULE adresse du
     dashboard — le restaurant est déduit du nom d'hôte et verrouillé.
     hostState : undefined = vérification en cours, null = pas de
     sous-domaine (écran de renvoi), sinon l'id du restaurant.
     Déterminé après montage (pas d'écart d'hydratation). En local
     (localhost), le sélecteur libre est conservé pour le développement. */
  const [hostState, setHostState] = useState<string | null | undefined>();
  useEffect(() => {
    const h = window.location.hostname.toLowerCase();
    /* localhost + *.workers.dev : pas de sous-domaines possibles →
       sélecteur libre (le verrouillage reprendra dès le vrai domaine). */
    if (h === 'localhost' || h === '127.0.0.1' || h.endsWith('.localhost') || h.endsWith('.workers.dev')) return;
    if (h.startsWith('persan.')) setHostState('persan');
    else if (h.startsWith('saint-mard.') || h.startsWith('saintmard.') || h.startsWith('sm.')) setHostState('saint-mard');
    else setHostState(null);
  }, []);
  const lockedLocation = hostState || undefined;
  /* Domaine racine pour proposer les liens vers les sous-domaines */
  const rootDomain = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const parts = window.location.hostname.toLowerCase().split('.');
    return parts.length >= 3 ? parts.slice(1).join('.') : parts.join('.');
  }, []);

  /* Session au chargement */
  useEffect(() => {
    checkSession()
      .then((s) => {
        setAuthed(s.authed);
        setDefaultPassword(Boolean(s.defaultPassword));
        if (s.authMode) setAuthMode(s.authMode);
      })
      .catch(() => setAuthed(false));
  }, []);

  /* Restaurant imposé par le sous-domaine : on force le choix
     à chaque ouverture pour que l'app ouvre toujours sur « son » resto. */
  useEffect(() => {
    if (lockedLocation) choose(lockedLocation);
  }, [lockedLocation, choose]);

  /* Le brouillon suit la carte live tant qu'il n'y a pas de vraie
     modification en cours. Comparaison CANONIQUE (clés triées) :
     Firestore renvoie les champs triés alphabétiquement — sans ça,
     JSON.stringify voyait une « modification » fantôme au premier
     chargement (barre « publier » sans rien avoir touché). Tant que
     l'utilisateur n'a rien édité (touched), le brouillon colle
     toujours au menu live, même s'il change depuis un autre appareil. */
  const touched = useRef(false);
  useEffect(() => {
    setDraft((d) => (touched.current && !sameData(d, menu) ? d : menu));
  }, [menu]);

  const dirty = useMemo(() => !sameData(draft, menu), [draft, menu]);

  const mutate = useCallback((fn: (d: MenuData) => MenuData) => {
    touched.current = true;
    setDraft(fn);
  }, []);

  /* Firebase Auth traduit ses codes d'erreur en messages compréhensibles */
  const firebaseError = (e: unknown): string => {
    const code = (e as { code?: string })?.code || '';
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found')
      return 'E-mail ou mot de passe incorrect';
    if (code === 'auth/too-many-requests') return 'Trop de tentatives — réessayez dans quelques minutes';
    if (code === 'auth/network-request-failed') return 'Connexion réseau impossible';
    if (code === 'auth/operation-not-allowed')
      return 'Connexion e-mail/mot de passe désactivée dans Firebase (Authentication → Sign-in method)';
    return e instanceof Error ? e.message : 'Connexion impossible';
  };

  const doLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setLoggingIn(true);
    try {
      if (authMode === 'firebase') {
        await loginFirebase(email, password);
        setDefaultPassword(false);
      } else if (authMode === 'users') {
        try {
          await loginIdentity(email.trim(), password);
        } catch (err) {
          /* Identifiant inconnu ET ça ressemble à un e-mail → on
             tente le compte Firebase (mail + mot de passe) si le
             propriétaire en a créé un. Les deux systèmes cohabitent. */
          if (email.includes('@')) {
            await loginFirebase(email, password);
          } else {
            throw err;
          }
        }
        setDefaultPassword(false);
      } else {
        const res = await login(password);
        setDefaultPassword(Boolean(res.defaultPassword));
      }
      setAuthed(true);
      setPassword('');
      toast('Bienvenue dans votre dashboard !');
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Connexion impossible');
    } finally {
      setLoggingIn(false);
    }
  };

  const doLogout = async () => {
    await logout().catch(() => {});
    setAuthed(false);
  };

  const publish = async () => {
    setPublishing(true);
    try {
      // Les numéros de catégories suivent leur ordre (01, 02, 03…)
      const toPublish: MenuData = {
        ...draft,
        categories: draft.categories.map((c, i) => ({ ...c, num: String(i + 1).padStart(2, '0') })),
      };
      setDraft(toPublish);
      await publishMenu(toPublish);
      touched.current = false; // publié : le brouillon re-suivra la carte live
      toast('Publié — vos clients voient la carte à jour en direct !');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Publication impossible');
    } finally {
      setPublishing(false);
    }
  };

  const discard = () => {
    touched.current = false;
    setDraft(menu);
  };

  const hardReset = async () => {
    if (!confirm('Remettre toute la carte aux valeurs d\'origine du flyer ? Cette action est immédiate.')) return;
    try {
      await resetMenu();
      toast('Carte réinitialisée');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Réinitialisation impossible');
    }
  };

  /* ---------- Domaine principal : renvoi vers le sous-domaine du resto ---------- */
  if (hostState === null) {
    return (
      <div className="admin-root">
        <div className="admin-login">
          <span className="al-mark" aria-hidden="true">
            <RoosterMark />
          </span>
          <h1>Quel restaurant ?</h1>
          <p className="al-sub">
            Chaque restaurant a son propre dashboard, sur son sous-domaine dédié.
          </p>
          <div className="al-domains">
            <a href={`https://persan.${rootDomain}/admin`} className="al-domain">
              <b>Persan</b>
              <span>persan.{rootDomain}</span>
            </a>
            <a href={`https://saint-mard.${rootDomain}/admin`} className="al-domain">
              <b>Saint-Mard</b>
              <span>saint-mard.{rootDomain}</span>
            </a>
          </div>
        </div>
      </div>
    );
  }

  /* ---------- Écran de connexion ---------- */
  if (authed === null) {
    return (
      <div className="admin-root">
        <div className="admin-loading">Vérification de la session…</div>
      </div>
    );
  }

  if (!authed) {
    return (
      <div className="admin-root">
        <form className="admin-login" onSubmit={doLogin}>
          <span className="al-mark" aria-hidden="true">
            <RoosterMark />
          </span>
          <h1>Espace administrateur</h1>
          <p className="al-sub">My Chicken — gestion de la carte, des promos et des commandes</p>
          {loginError && <p className="al-error">{loginError}</p>}
          {(authMode === 'firebase' || authMode === 'users') && (
            <div className="f-group al-pass">
              <label htmlFor="adminEmail">Identifiant</label>
              <input
                id="adminEmail"
                type="text"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="username"
                autoFocus
                required
              />
            </div>
          )}
          <div className="f-group al-pass">
            <label htmlFor="adminPass">Mot de passe</label>
            <div className="al-pass-wrap">
              <input
                id="adminPass"
                type={showPass ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="current-password"
                autoFocus={authMode !== 'firebase'}
                required
              />
              <button
                type="button"
                className="al-eye"
                onClick={() => setShowPass((v) => !v)}
                aria-label={showPass ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                title={showPass ? 'Masquer' : 'Afficher'}
              >
                <Icon name={showPass ? 'eyeOff' : 'eye'} size={18} />
              </button>
            </div>
          </div>
          <button type="submit" className="btn btn-solid btn-block" disabled={loggingIn}>
            {loggingIn ? 'Connexion…' : 'Entrer'}
          </button>
          {authMode === 'firebase' ? (
            <p className="al-hint">
              Connectez-vous avec le compte du restaurant — mot de passe oublié ? Il se réinitialise depuis la console
              Firebase (Authentication → Users).
            </p>
          ) : authMode === 'users' ? (
            <p className="al-hint">Identifiant et mot de passe du restaurant — la session dure un an.</p>
          ) : (
            <p className="al-hint">
              Mot de passe par défaut : <b>mychicken</b> — à changer via la variable ADMIN_PASSWORD.
            </p>
          )}
        </form>
      </div>
    );
  }

  /* ---------- Dashboard ---------- */
  return (
    <div className="admin-root">
      <header className="admin-top">
        <div className="at-left">
          <span className="at-mark" aria-hidden="true">
            <RoosterMark />
          </span>
          <div>
            <b>Pilotage My Chicken</b>
            <span className={`at-mode ${source}`}>
              {source === 'firebase' ? '● Firebase temps réel' : '● Mode démo (ce navigateur)'}
            </span>
          </div>
        </div>
        <div className="at-right">
          {/* Où êtes-vous ? — filtre les commandes affichées.
              Sous-domaine dédié (persan…/saint-mard…) : restaurant
              VERROUILLÉ — le personnel ne peut pas basculer sur l'autre. */}
          {lockedLocation ? (
            <span className="at-loc at-loc-locked" title="Application dédiée à ce restaurant">
              <Icon name="pin" size={13} />
              <b>{current.city}</b>
              <Icon name="lock" size={12} />
            </span>
          ) : (
            <label className="at-loc" aria-label="Restaurant actif dans ce dashboard">
              <Icon name="pin" size={13} />
              <select
                value={locationId || ''}
                onChange={(e) => choose(e.target.value)}
                aria-label="Restaurant sélectionné"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.city}
                  </option>
                ))}
              </select>
            </label>
          )}
          <a href="/" target="_blank" rel="noreferrer" className="at-link">
            Voir le site <Icon name="arrowRight" size={14} strokeWidth={2.2} />
          </a>
          <button className="at-link" onClick={doLogout}>
            Quitter
          </button>
        </div>
      </header>

      {defaultPassword && (
        <div className="admin-warn">
          ⚠︎ Vous utilisez le mot de passe par défaut. Définissez <code>ADMIN_PASSWORD</code> dans
          les variables d&apos;environnement pour sécuriser l&apos;accès.
        </div>
      )}

      <nav className="admin-tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={`admin-tab${tab === t.id ? ' active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            <Icon name={t.icon} size={15} strokeWidth={2.2} />
            {t.label}
          </button>
        ))}
      </nav>

      <main className="admin-main">
        {tab === 'products' && <ProductsTab draft={draft} mutate={mutate} locationId={current.id} />}
        {tab === 'categories' && <CategoriesTab draft={draft} mutate={mutate} />}
        {tab === 'promos' && <PromosTab draft={draft} mutate={mutate} />}
        {tab === 'orders' && <OrdersTab locationId={current.id} variant='active' />}
        {tab === 'all-orders' && <OrdersTab locationId={current.id} variant='all' />}
        {tab === 'catering' && <CateringTab locationId={current.id} />}
        {tab === 'restaurants' && <LocationsTab locationId={current.id} />}
        {tab === 'settings' && <SettingsTab draft={draft} mutate={mutate} onReset={hardReset} />}
      </main>

      {/* Barre de publication — visible dès qu'un brouillon diffère de la carte en ligne */}
      {dirty && tab !== 'orders' && (
        <div className="admin-publish-bar">
          <span>
            <b>Modifications non publiées</b> — la carte en ligne est inchangée pour l&apos;instant.
          </span>
          <div className="apb-actions">
            <button className="btn btn-ghost" onClick={discard} disabled={publishing}>
              Annuler
            </button>
            <button className="btn btn-solid" onClick={publish} disabled={publishing}>
              {publishing ? 'Publication…' : 'Publier en direct'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
