import { describe, expect, it } from 'vitest';
import { normalizeLyricText } from '../src/core/lyrics-text.ts';

describe('normalizeLyricText', () => {
  it('preserva palavras, acentuação e quebras de linha', () => {
    const r = normalizeLyricText('Ação, coração, canção\nÁgua, ônibus, pão, avô, avó');
    expect(r.lines).toEqual(['Ação, coração, canção', 'Água, ônibus, pão, avô, avó']);
    expect(r.hadMarkup).toBe(false);
  });

  it('converte CRLF/CR em \\n e apara espaços só nas pontas das linhas', () => {
    expect(normalizeLyricText('  linha 1  \r\nlinha  2\rlinha 3 ').lines).toEqual(['linha 1', 'linha  2', 'linha 3']);
  });

  it('remove linhas vazias só no início/fim; mantém as internas', () => {
    expect(normalizeLyricText('\n\nA\n\nB\n\n').lines).toEqual(['A', '', 'B']);
  });

  it('retorna vazio para null, undefined e string vazia', () => {
    for (const v of [null, undefined, '', '   \n  ']) expect(normalizeLyricText(v).lines).toEqual([]);
  });

  it('não interpreta nem remove HTML/JS desconhecido: fica como texto literal', () => {
    const raw = '<script>alert("x")</script>\n<img src=x onerror=alert(1)>';
    expect(normalizeLyricText(raw).lines).toEqual(['<script>alert("x")</script>', '<img src=x onerror=alert(1)>']);
  });

  it('remove só marcações de formatação conhecidas e converte <br> em quebra', () => {
    const r = normalizeLyricText('<b>Santo</b> é o <i>Senhor</i><br>toda a <span style="color:red">terra</span>');
    expect(r.lines).toEqual(['Santo é o Senhor', 'toda a terra']);
    expect(r.hadMarkup).toBe(true);
  });

  it('decodifica entidades apenas quando havia marcação', () => {
    expect(normalizeLyricText('Tom &amp; Jerry').lines).toEqual(['Tom &amp; Jerry']);
    expect(normalizeLyricText('<b>Tom</b> &amp; Jerry &#233; &lt;3').lines).toEqual(['Tom & Jerry é <3']);
  });

  it('preserva símbolos como <3, a < b > c e emojis', () => {
    expect(normalizeLyricText('<3  >_<  a < b > c 🙏').lines).toEqual(['<3  >_<  a < b > c 🙏']);
  });

  it('normaliza para NFC sem mudar o texto visível', () => {
    const decomposed = 'coração'; // "coração" decomposto
    expect(normalizeLyricText(decomposed).text).toBe('coração');
  });

  it('remove caracteres de controle invisíveis e troca tabulação por espaço', () => {
    expect(normalizeLyricText('a\u0000b\u0007c\td').lines).toEqual(['abc d']);
  });

  it('suporta letras extensas sem perder linhas', () => {
    const lines = Array.from({ length: 40 }, (_, i) => `Linha número ${i + 1} com acentuação: ação`);
    expect(normalizeLyricText(lines.join('\n')).lines).toEqual(lines);
  });
});
