/**
 * Repertório fictício para o simulador. Letras escritas para este projeto (sem direitos de terceiros),
 * desenhadas para exercitar os casos de teste da Fase 1:
 * acentuação, caracteres especiais, refrão repetido, slides idênticos consecutivos,
 * slide vazio, letras extensas, linha muito longa e tentativa de injeção de código.
 */
export interface MockSlide {
  text: string;
  description?: string;
}

export interface MockSong {
  id: string;
  name: string;
  type?: 'song' | 'text' | 'verse';
  slides: MockSlide[];
}

const REFRAO_AURORA = 'Santo, santo, santo és, Senhor,\ntoda a terra canta o teu louvor';

export const SAMPLE_SONGS: MockSong[] = [
  {
    id: 'sim-aurora',
    name: 'Aurora (simulação)',
    slides: [
      { text: 'Quando a manhã desperta o céu,\nteu nome eu vou cantar', description: 'Verso 1' },
      { text: 'Nas águas calmas do coração\nencontro paz e direção', description: 'Verso 1' },
      { text: REFRAO_AURORA, description: 'Refrão' },
      { text: 'Tua graça é como o sol nascente,\naquece a alma e faz florescer', description: 'Verso 2' },
      { text: REFRAO_AURORA, description: 'Refrão' },
      { text: 'Ô-ô-ô, aleluia!\nÔ-ô-ô, aleluia!', description: 'Ponte' },
      { text: REFRAO_AURORA, description: 'Refrão' },
    ],
  },
  {
    id: 'sim-caracteres',
    name: 'Acentuação & Símbolos (simulação)',
    slides: [
      { text: 'Ação, coração, canção — ímpar fé\nÁgua, ônibus, pão, avô, avó, Pingüim' },
      { text: '“Aspas curvas”, \'simples\' e "retas"…\nR$ 10,00 · 50% · nº 3 · § 2º · & · @ · #' },
      { text: 'Símbolos: <3  >_<  a < b > c\nEmoji: 🙏 ✝️ 🎶' },
      { text: '<script>alert("injeção")</script>\n<img src=x onerror=alert(1)> <b>negrito</b>' },
      { text: 'Linha 1\n\nLinha 3 depois de uma linha em branco' },
    ],
  },
  {
    id: 'sim-identicos',
    name: 'Slides idênticos e vazio (simulação)',
    slides: [
      { text: 'Aleluia, aleluia,\nglória ao Rei' },
      { text: 'Aleluia, aleluia,\nglória ao Rei' },
      { text: '' },
      { text: 'Amém' },
    ],
  },
  {
    id: 'sim-extensa',
    name: 'Letra extensa (simulação)',
    slides: [
      {
        text:
          'Este é um slide propositalmente longo para testar o ajuste automático da fonte\n' +
          'com várias linhas de comprimentos diferentes\n' +
          'curtas\n' +
          'e outras bem mais compridas que precisam caber dentro da área segura da tela\n' +
          'sem cortar nenhuma palavra\n' +
          'nem esconder nenhuma linha\n' +
          'mesmo em projetores Full HD ou 4K',
      },
      {
        text:
          'Umalinhacomumapalavragigantescasemespaçosparaverificarseotextoreduzatécaber e depois continua normalmente',
      },
    ],
  },
  {
    id: 'sim-texto',
    name: 'Texto avulso (simulação)',
    type: 'text',
    slides: [{ text: 'Bem-vindos!\nCulto de celebração — 19h30' }, { text: 'Avisos da semana' }],
  },
];
