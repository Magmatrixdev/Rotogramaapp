// OpenRouteService: geocodificação de cidade e trajeto de caminhão (perfil driving-hgv).
// A chave vem do Secret Manager (ORS_API_KEY) e nunca vai para o app.

const ORS = 'https://api.openrouteservice.org';

export interface Ponto { lat: number; lng: number }

function okCoord(lat: unknown, lng: unknown): boolean {
  return typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)
    && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
}
export { okCoord };

// "Goiânia — GO" → ponto no centro da cidade (só Brasil)
export async function geocodificar(texto: string, key: string): Promise<Ponto | null> {
  const q = texto.replace(/\s*[—–]\s*/g, ', ').trim();
  const url = `${ORS}/geocode/search?api_key=${encodeURIComponent(key)}&text=${encodeURIComponent(q)}`
    + '&boundary.country=BR&layers=locality,localadmin,county&size=1';
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) return null;
  const j = await res.json() as { features?: { geometry?: { coordinates?: number[] } }[] };
  const c = j.features?.[0]?.geometry?.coordinates;
  if (!c || !okCoord(c[1], c[0])) return null;
  return { lat: c[1], lng: c[0] };
}

export interface Trajeto {
  segmentos: { m: number; s: number }[]; // um por trecho entre pontos seguidos
  total: { m: number; s: number };
  linha: [number, number][];              // [lat, lng] reduzida para desenhar no mapa
}

export async function trajetoCaminhao(pontos: Ponto[], key: string): Promise<Trajeto> {
  const res = await fetch(`${ORS}/v2/directions/driving-hgv/geojson`, {
    method: 'POST',
    headers: { Authorization: key, 'Content-Type': 'application/json', Accept: 'application/geo+json' },
    body: JSON.stringify({
      coordinates: pontos.map(p => [p.lng, p.lat]),
      radiuses: pontos.map(() => -1), // encaixa cada ponto na estrada mais próxima
      instructions: true, // necessário para vir a distância de cada trecho (segments)
    }),
    signal: AbortSignal.timeout(25000),
  });
  const j = await res.json().catch(() => ({})) as {
    error?: { message?: string } | string;
    features?: { geometry?: { coordinates?: number[][] }; properties?: { segments?: { distance?: number; duration?: number }[]; summary?: { distance?: number; duration?: number } } }[];
  };
  if (!res.ok || !j.features?.length) {
    const msg = typeof j.error === 'string' ? j.error : j.error?.message;
    throw new Error(msg || `OpenRouteService respondeu ${res.status}`);
  }
  const f = j.features[0];
  const segs = (f.properties?.segments || []).map(s => ({ m: Math.round(s.distance || 0), s: Math.round(s.duration || 0) }));
  const sum = f.properties?.summary || {};
  const coords = f.geometry?.coordinates || [];
  // Reduz para no máximo ~2500 pontos (suficiente para desenhar a linha no mapa)
  const passo = Math.max(1, Math.ceil(coords.length / 2500));
  const linha: [number, number][] = [];
  coords.forEach((c, i) => {
    if (i % passo === 0 || i === coords.length - 1) linha.push([+c[1].toFixed(5), +c[0].toFixed(5)]);
  });
  return { segmentos: segs, total: { m: Math.round(sum.distance || 0), s: Math.round(sum.duration || 0) }, linha };
}
