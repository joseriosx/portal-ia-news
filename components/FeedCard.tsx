/**
 * FeedCard.tsx — Portal de Notícias IA
 * Card horizontal para feed de notícias com layout em linha.
 * 
 * Props:
 * - noticia: NoticiaCard (do tipo Noticia da Spec v5.0)
 * - showOriginal?: boolean - mostra botão "Ver original" no footer do card
 * - onVerOriginal?: () => callback - evento ao clicar em "Ler mais"
 */

import { NoticiaCard } from '@/types/news'

// Mapeia categorias para cores de badge da paleta indigo/violet
const getCategoryBadgeClass = (categoria: string): string => {
  const categoryColors: Record<string, string> = {
    tecnologia: 'bg-indigo-100 text-indigo-800',
    economia: 'bg-violet-100 text-violet-800',
    esportes: 'bg-emerald-100 text-emerald-800',
    entretenimento: 'bg-pink-100 text-pink-800',
    politica: 'bg-rose-100 text-rose-800',
    saude: 'bg-lime-100 text-lime-800',
    ciencia: 'bg-amber-100 text-amber-800',
    cultura: 'bg-fuchsia-100 text-fuchsia-800',
  }
  return categoryColors[categoria] || 'bg-indigo-100 text-indigo-800'
}

export interface FeedCardProps {
  noticia: NoticiaCard
  showOriginal?: boolean
  onVerOriginal?: () => void
}

const FeedCard: React.FC<FeedCardProps> = ({
  noticia,
  showOriginal = false,
  onVerOriginal,
}) => {
  const truncate = (text: string, maxLen: number = 200) => {
    if (!text) return ''
    return text.length > maxLen ? `${text.substring(0, maxLen)}...` : text
  }

  return (
    <div
      className="relative flex flex-col md:flex-row w-full my-6 bg-white shadow-sm border border-slate-200 rounded-lg"
      aria-label={\`Notícia: ${noticia.titulo_pt}\`}
    >
      {/* Image left - ~40% width */}
      <div className="relative p-2 md:w-2/5 shrink-0 overflow-hidden">
        <img
          src={noticia.imagem || '/placeholder-news.jpg'}
          alt={noticia.titulo_pt || 'Notícia de IA'}
          className="h-full w-full rounded-md object-cover"
          loading="lazy"
        />
      </div>

      {/* Content right - title, badge, summary, read more */}
      <div className="p-6 flex flex-col flex-1">
        <div className="mb-4">
          {/* Badge categoria em pill com cor por categoria */}
          <span
            className={`
              rounded-full bg-indigo-100 text-indigo-800 text-xs font-medium px-2.5 py-0.5
              ${getCategoryBadgeClass(noticia.categoria)}
            `}
          >
            {noticia.categoria}
          </span>
        </div>

        <h4 className="mb-2 text-slate-800 text-xl font-serif font-semibold line-clamp-2">
          {noticia.titulo_pt}
        </h4>

<p className="mb-6 text-slate-600 leading-normal font-light">
          {truncate(noticia.resumo_pt || '', 200)}
        </p>

        <a
          href="#"
          className="text-slate-800 font-semibold text-sm hover:underline flex items-center"
        >
          Ler mais →
        </a>
      </div>
    </div>
  )
}

export { FeedCard }
export default FeedCard