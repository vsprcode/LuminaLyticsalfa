import { describe, expect, it } from 'vitest';
import { rankLanAddresses } from '../src/server/lan-addresses.ts';

const v4 = (address: string, internal = false) => ({ address, family: 'IPv4', internal });

describe('escolha do endereço para o celular', () => {
  it('situação real do PC de testes: o Wi-Fi vem primeiro e os virtuais somem', () => {
    const ranked = rankLanAddresses({
      'VirtualBox Host-Only Network': [v4('192.168.56.1')],
      'vEthernet (WSL (Hyper-V firewall))': [v4('172.29.240.1')],
      'vEthernet (Default Switch)': [v4('172.24.64.1')],
      'Wi-Fi': [v4('192.168.3.39'), { address: 'fe80::1', family: 'IPv6', internal: false }],
      'Loopback Pseudo-Interface 1': [v4('127.0.0.1', true)],
    });
    expect(ranked).toEqual(['192.168.3.39']);
  });

  it('mesmo com nomes genéricos (Windows em português), o endereço do Wi-Fi vem primeiro', () => {
    const ranked = rankLanAddresses({
      'Ethernet 2': [v4('192.168.56.1')],
      'Ethernet 3': [v4('172.29.240.1')],
      'Ethernet 4': [v4('172.24.64.1')],
      'Conexão local': [v4('192.168.3.39')],
    });
    expect(ranked[0]).toBe('192.168.3.39');
    expect(ranked).not.toContain('192.168.56.1');
  });

  it('Wi-Fi tem prioridade sobre cabo, e cabo sobre nome desconhecido', () => {
    const ranked = rankLanAddresses({
      Outro: [v4('10.0.0.50')],
      Ethernet: [v4('192.168.0.20')],
      'Wi-Fi': [v4('192.168.0.21')],
    });
    expect(ranked).toEqual(['192.168.0.21', '192.168.0.20', '10.0.0.50']);
  });

  it('aceita a família numérica (versões antigas do Node) e ignora endereços internos', () => {
    const ranked = rankLanAddresses({ eth0: [{ address: '10.1.2.3', family: 4, internal: false }], lo: [v4('127.0.0.1', true)] });
    expect(ranked).toEqual(['10.1.2.3']);
  });

  it('endereço automático do Windows (169.254.x) é excluído', () => {
    expect(rankLanAddresses({ 'Wi-Fi': [v4('169.254.10.20')], Ethernet: [v4('192.168.1.40')] })).toEqual(['192.168.1.40']);
  });

  it('se só houver adaptadores virtuais, ainda devolve algo (melhor que nada)', () => {
    expect(rankLanAddresses({ 'vEthernet (WSL)': [v4('172.29.240.1')] })).toEqual(['172.29.240.1']);
  });

  it('sem rede nenhuma: lista vazia', () => {
    expect(rankLanAddresses({ lo: [v4('127.0.0.1', true)] })).toEqual([]);
  });
});
