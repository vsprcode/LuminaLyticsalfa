/**
 * Ponte entre as páginas (painel e telão) e o aplicativo Lumina Lyrics (Fase 8). Só existe dentro
 * do app (window.luminaApp); no navegador fica ausente e tudo funciona como antes.
 * Poucas funções, todas conferidas no processo principal (11.5: IPC com validação).
 */
export interface DisplayChoiceView {
  id: number;
  label: string;
  width: number;
  height: number;
  primary: boolean;
  projection: boolean;
}

export interface LuminaApi {
  isApp: true;
  version: string;
  /** Painel: monitores conectados e qual recebe o telão. */
  listDisplays(): Promise<DisplayChoiceView[]>;
  /** Painel: escolhe o monitor do telão (fica salvo). */
  setProjectionDisplay(id: number): Promise<boolean>;
  /** Painel: abre (ou traz de volta) a janela do telão no monitor escolhido. */
  showProjection(): Promise<boolean>;
  /** Painel: avisado quando um monitor é conectado ou desconectado. Devolve a função para parar. */
  onDisplaysChanged(listener: () => void): () => void;
  /** Telão: a captura do som do PC precisa de um "clique"; o app faz o clique pelo operador. */
  requestAudioGesture(): void;
  /** Painel: preferências do app (11.3) e onde ficam os dados. */
  getPrefs(): Promise<{ startMinimized: boolean; dataDir: string; tokenProtected: boolean }>;
  /** Painel: abrir com o painel minimizado. */
  setStartMinimized(value: boolean): Promise<boolean>;
}

declare global {
  interface Window {
    luminaApp?: LuminaApi;
  }
}
