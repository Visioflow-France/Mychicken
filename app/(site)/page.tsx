import Hero from '@/components/Hero';

/* Données structurées Schema.org — c'est ce qui alimente la fiche
   Google (horaires, adresse, téléphone, itinéraire, menus) pour les
   DEUX restaurants. Aucun rendu visuel : un simple script JSON. */
const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      '@id': 'https://mychicken.fr/#website',
      url: 'https://mychicken.fr/',
      name: 'My Chicken',
      inLanguage: 'fr-FR',
    },
    ...[
      {
        id: 'saint-mard',
        nom: 'My Chicken Saint-Mard',
        voie: 'ZAC de la Fontaine du Berger',
        cp: '77230',
        ville: 'Saint-Mard',
        tel: '+33751503900',
        lat: 49.0946,
        lng: 2.6553,
        zones: 'Saint-Mard, Dammartin-en-Goële, Othis, Juilly, Montgé-en-Goële, Thieux, Marchémoret, Rouvres, Mitry-Mory, Roissy-en-France…',
      },
      {
        id: 'persan',
        nom: 'My Chicken Persan',
        voie: 'Avenue Jacques Vogt',
        cp: '95340',
        ville: 'Persan',
        tel: '+33751565951',
        lat: 49.156,
        lng: 2.2856,
        zones: 'Persan, Chambly, Champagne-sur-Oise, Beaumont-sur-Oise, Mours, Nointel, Bruyères-sur-Oise, Bernes-sur-Oise',
      },
    ].map((r) => ({
      '@type': 'Restaurant',
      '@id': `https://mychicken.fr/#restaurant-${r.id}`,
      name: r.nom,
      url: 'https://mychicken.fr/',
      telephone: r.tel,
      servesCuisine: ['Poulet braisé', 'Poulet frit', 'Fast food', 'Cuisine française'],
      priceRange: '€€',
      currenciesAccepted: 'EUR',
      paymentAccepted: 'Espèces, Carte bancaire, Paiement en ligne',
      address: {
        '@type': 'PostalAddress',
        streetAddress: r.voie,
        postalCode: r.cp,
        addressLocality: r.ville,
        addressCountry: 'FR',
      },
      geo: { '@type': 'GeoCoordinates', latitude: r.lat, longitude: r.lng },
      openingHoursSpecification: [
        {
          '@type': 'OpeningHoursSpecification',
          dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
          opens: '11:30',
          closes: '21:30',
        },
      ],
      hasMenu: { '@type': 'Menu', name: 'La carte My Chicken', url: 'https://mychicken.fr/la-carte' },
      areaServed: {
        '@type': 'GeoCircle',
        geoMidpoint: { '@type': 'GeoCoordinates', latitude: r.lat, longitude: r.lng },
        description: `Livraison à domicile : ${r.zones} et communes alentour, dès 25 € d'achat.`,
      },
      acceptsReservations: 'False',
      potentialAction: {
        '@type': 'OrderAction',
        target: {
          '@type': 'EntryPoint',
          urlTemplate: 'https://mychicken.fr/commander',
          inLanguage: 'fr-FR',
          actionPlatform: ['http://schema.org/DesktopWebPlatform', 'http://schema.org/MobileWebPlatform'],
        },
        deliveryMethod: ['http://purl.org/goodrelations/v1#DeliveryModeOwnFleet'],
      },
    })),
  ],
};

export default function Home() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      {/* ================= ACCUEIL ================= */}
      <Hero />
    </>
  );
}
