/**
 * Escolha do endereço de rede local para o celular (modo "celular como telão").
 *
 * O PC costuma ter vários adaptadores: o Wi-Fi/cabo de verdade e adaptadores virtuais
 * (WSL, Hyper-V, VirtualBox), que o celular nunca alcança. Aqui eles são pontuados:
 * - nome de adaptador virtual ou endereço típico de virtual (192.168.56.x, 169.254.x): excluído;
 * - nome de Wi-Fi: na frente; nome de cabo (Ethernet): em seguida;
 * - endereço terminado em .1 (normalmente o lado "roteador" de uma rede virtual): para o fim.
 * No Windows em português o nome pode vir genérico ("Ethernet 2"), por isso o endereço também conta.
 * Se tudo for excluído, devolve a lista completa ordenada (melhor um endereço duvidoso que nenhum).
 */

export interface NetInterfaceInfo {
  address: string;
  family: string | number;
  internal: boolean;
}

const VIRTUAL_NAME =
  /(vethernet|virtualbox|vbox|vmware|hyper-v|wsl|docker|loopback|bluetooth|tailscale|zerotier|vpn|tap-|tunnel|npcap|host-only)/i;
const WIRELESS_NAME = /(wi-?fi|wlan|wireless|sem fio)/i;
const WIRED_NAME = /(ethernet|^eth\d|^en\d|^eno|^enp)/i;

const EXCLUDED = -100;

export function scoreAddress(name: string, address: string): number {
  if (VIRTUAL_NAME.test(name)) return EXCLUDED;
  if (address.startsWith('192.168.56.') || address.startsWith('169.254.')) return EXCLUDED;
  let score = 0;
  if (WIRELESS_NAME.test(name)) score += 30;
  else if (WIRED_NAME.test(name)) score += 10;
  if (address.startsWith('192.168.')) score += 5;
  else if (address.startsWith('10.')) score += 3;
  if (address.endsWith('.1')) score -= 20;
  return score;
}

export function rankLanAddresses(interfaces: Record<string, NetInterfaceInfo[] | undefined>): string[] {
  const candidates: { address: string; score: number; order: number }[] = [];
  for (const [name, list] of Object.entries(interfaces)) {
    for (const info of list ?? []) {
      const isV4 = info.family === 'IPv4' || info.family === 4;
      if (!isV4 || info.internal) continue;
      candidates.push({ address: info.address, score: scoreAddress(name, info.address), order: candidates.length });
    }
  }
  candidates.sort((a, b) => b.score - a.score || a.order - b.order);
  const kept = candidates.filter((c) => c.score > EXCLUDED);
  return (kept.length > 0 ? kept : candidates).map((c) => c.address);
}
