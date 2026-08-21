/**
 * Botão "Ver original" que abre a URL da notícia em uma nova aba.
 * Apenas deve ser renderizado quando a notícia tiver conteúdo parcial
 * ou quando o conteúdo em PT não estiver disponível.
 *
 * Props:
 * - url_original: string - URL para abrir
 * - parcial?: boolean - indica se o conteúdo é parcial
 * - conteudo_pt?: string - indica se há conteúdo traduzido
 */
export const VerOriginalButton: React.FC<{
  url_original: string;
  parcial?: boolean;
  conteudo_pt?: string;
}> = ({ url_original, parcial = false, conteudo_pt }) => {
  const shouldShow = parcial || !conteudo_pt;

  if (!shouldShow) return null;

  const handleClick = () => {
    window.open(url_original, '_blank');
  };

  return (
    <button
      onClick={handleClick}
      className="mt-2 px-3 py-1.5 bg-blue-600 text-white text-sm rounded hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-white"
      aria-label="Acessar notícia original em nova aba"
    >
      Ver original
    </button>
  );
};