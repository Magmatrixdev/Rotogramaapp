// OpenRouteService: geocodificação de cidade e trajeto de caminhão (perfil driving-hgv).
// A chave vem do Secret Manager (ORS_API_KEY) e nunca vai para o app.

// Desde 24/11/2026 o endereço antigo (api.openrouteservice.org) responde 410: a HeiGIT mudou a API
// para api.heigit.org. A mesma chave vale, enviada no cabeçalho Authorization.
const ORS_ROTAS = 'https://api.heigit.org/openrouteservice';
const ORS_GEO = 'https://api.heigit.org/pelias/v1';

export interface Ponto { lat: number; lng: number }

function okCoord(lat: unknown, lng: unknown): boolean {
  return typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)
    && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
}
export { okCoord };

// "Goiânia — GO" → ponto no centro da cidade (só Brasil).
// Tenta, nesta ordem: busca estruturada (cidade + UF), texto completo e só o nome da cidade.
const UFS: Record<string, string> = {
  AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal',
  ES: 'Espírito Santo', GO: 'Goiás', MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul', MG: 'Minas Gerais',
  PA: 'Pará', PB: 'Paraíba', PR: 'Paraná', PE: 'Pernambuco', PI: 'Piauí', RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte',
  RS: 'Rio Grande do Sul', RO: 'Rondônia', RR: 'Roraima', SC: 'Santa Catarina', SP: 'São Paulo', SE: 'Sergipe', TO: 'Tocantins',
};
export function separarCidadeUf(texto: string): { cidade: string; uf: string } {
  const s = texto.trim();
  const m = s.match(/^(.*?)\s*(?:[—–\-\/,]\s*)?\b([A-Z]{2})\s*$/);
  if (m && m[1] && UFS[m[2]]) return { cidade: m[1].replace(/\s*[—–\-\/,]\s*$/, '').trim(), uf: m[2] };
  return { cidade: s.split(/\s+[—–-]\s+/)[0].trim(), uf: '' };
}
async function pelias(url: string, key: string): Promise<Ponto | null> {
  const res = await fetch(url, { headers: { Authorization: key, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) {
    const txt = (await res.text().catch(() => '')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    console.warn('geocodificar: ORS respondeu', res.status, url.split('?')[0], txt.slice(0, 400));
    return null;
  }
  const j = await res.json() as { features?: { geometry?: { coordinates?: number[] } }[] };
  const c = j.features?.[0]?.geometry?.coordinates;
  return c && okCoord(c[1], c[0]) ? { lat: c[1], lng: c[0] } : null;
}
export async function geocodificar(texto: string, key: string): Promise<Ponto | null> {
  const { cidade, uf } = separarCidadeUf(texto);
  const tentativas: string[] = [];
  if (cidade && uf) {
    tentativas.push(`${ORS_GEO}/search/structured?locality=${encodeURIComponent(cidade)}`
      + `&region=${encodeURIComponent(UFS[uf])}&country=BRA&size=1`);
  }
  const txt = [cidade, uf ? UFS[uf] : '', 'Brasil'].filter(Boolean).join(', ');
  tentativas.push(`${ORS_GEO}/search?text=${encodeURIComponent(txt)}&boundary.country=BRA&size=1`);
  if (cidade) tentativas.push(`${ORS_GEO}/search?text=${encodeURIComponent(cidade)}&boundary.country=BRA&size=1`);
  for (const url of tentativas) {
    const p = await pelias(url, key);
    if (p) return p;
  }
  console.warn('geocodificar: nada encontrado para', JSON.stringify(texto));
  return null;
}

export interface Trajeto {
  segmentos: { m: number; s: number }[]; // um por trecho entre pontos seguidos
  total: { m: number; s: number };
  linha: [number, number][];              // [lat, lng] reduzida para desenhar no mapa
}

export async function trajetoCaminhao(pontos: Ponto[], key: string): Promise<Trajeto> {
  const res = await fetch(`${ORS_ROTAS}/v2/directions/driving-hgv/geojson`, {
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
