/**
 * Palavras de ligação do português (artigos, preposições, pronomes, conjunções, advérbios
 * e verbos auxiliares comuns). Nunca recebem destaque e, com o destaque ligado, ficam menores.
 * Comparação em minúsculas, com acento.
 */
export const STOPWORDS_PT: ReadonlySet<string> = new Set([
  // artigos
  'o', 'a', 'os', 'as', 'um', 'uma', 'uns', 'umas',
  // preposições e contrações
  'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'nos', 'nas', 'num', 'numa', 'por', 'pelo', 'pela',
  'pelos', 'pelas', 'para', 'pra', 'pro', 'pras', 'pros', 'com', 'sem', 'sob', 'sobre', 'ante', 'até',
  'após', 'entre', 'desde', 'ao', 'aos', 'à', 'às', 'dum', 'duma', 'deste', 'desta', 'neste', 'nesta',
  'naquele', 'naquela', 'nisso', 'nisto', 'daquele', 'daquela', 'disso', 'disto',
  // pronomes
  'eu', 'tu', 'ele', 'ela', 'nós', 'vós', 'eles', 'elas', 'me', 'te', 'se', 'lhe', 'vos', 'lhes',
  'mim', 'ti', 'si', 'comigo', 'contigo', 'consigo', 'conosco', 'meu', 'minha', 'meus', 'minhas', 'teu',
  'tua', 'teus', 'tuas', 'seu', 'sua', 'seus', 'suas', 'nosso', 'nossa', 'nossos', 'nossas', 'vosso',
  'vossa', 'você', 'vocês', 'isso', 'isto', 'aquilo', 'esse', 'essa', 'este', 'esta', 'aquele', 'aquela',
  'esses', 'essas', 'estes', 'estas', 'quem', 'qual', 'quais', 'algo', 'alguém', 'tudo', 'todo', 'toda',
  'todos', 'todas', 'nada', 'ninguém', 'outro', 'outra',
  // conjunções
  'e', 'mas', 'ou', 'nem', 'que', 'porque', 'pois', 'quando', 'como', 'porém', 'então', 'logo', 'assim',
  'enquanto', 'embora',
  // advérbios
  'não', 'sim', 'já', 'mais', 'menos', 'muito', 'muita', 'muitos', 'muitas', 'tão', 'tanto', 'só',
  'também', 'aqui', 'ali', 'lá', 'cá', 'aí', 'agora', 'sempre', 'nunca', 'ainda', 'bem', 'mal', 'onde',
  'mesmo', 'meio',
  // verbos auxiliares e muito comuns
  'é', 'és', 'são', 'sou', 'somos', 'era', 'eram', 'foi', 'fui', 'foram', 'ser', 'estar', 'estou', 'está',
  'estás', 'estamos', 'estão', 'há', 'hei', 'vou', 'vai', 'vais', 'vamos', 'vão', 'tem', 'tens', 'temos',
  'têm', 'ter', 'ia', 'iam', 'seja', 'sejam',
  // interjeições
  'oh', 'ó', 'ah', 'ai', 'eis',
]);
