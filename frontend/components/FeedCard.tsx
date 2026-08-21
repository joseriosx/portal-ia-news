import Link from 'next/link'
import { NoticiaCard } from '@/types/news'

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
    modelos: 'bg-indigo-100 text-indigo-800',
    produtos: 'bg-violet-100 text-violet-800',
    negocios: 'bg-emerald-100 text-emerald-800',
    pesquisa: 'bg-amber-100 text-amber-800',
    regulamentacao: 'bg-rose-100 text-rose-800',
    hardware: 'bg-slate-200 text-slate-800',
    'open source': 'bg-cyan-100 text-cyan-800',
    startups: 'bg-pink-100 text-pink-800',
  }
  return categoryColors[categoria.toLowerCase()] || 'bg-indigo-100 text-indigo-800'
}

export interface FeedCardProps {
  noticia: NoticiaCard
  showOriginal?: boolean
  onVerOriginal?: () => void
}

export const FeedCard: React.FC<FeedCardProps> = ({ noticia }) => {
  return (
    <Link href={`/noticia/${noticia.id}`} className="block mb-6">
      <article className="bg-white rounded-xl shadow-md border border-slate-200 overflow-hidden hover:shadow-xl transition-shadow duration-300">
        {noticia.imagem && (
          <div className="w-full h-64 md:h-80 overflow-hidden bg-slate-100">
            <img
              src={noticia.imagem}
              alt={noticia.titulo_pt || 'Notícia'}
              className="w-full h-full object-cover"
              loading="lazy"
            />
          </div>
        )}

        <div className="p-6 md:p-8">
          <div className="flex items-center gap-3 mb-3">
            <span className={`rounded-full text-xs font-medium px-3 py-1 ${getCategoryBadgeClass(noticia.categoria)}`}>
              {noticia.categoria}
            </span>
            <span className="text-xs text-slate-500">{noticia.fonte}</span>
          </div>

          <h3 className="text-2xl md:text-3xl font-bold text-slate-900 mb-3 leading-tight">
            {noticia.titulo_pt}
          </h3>

          {noticia.resumo_pt && (
            <p className="text-slate-600 leading-relaxed mb-4 line-clamp-3 text-base md:text-lg">
              {noticia.resumo_pt}
            </p>
          )}

          <span className="text-violet-600 font-semibold text-sm hover:underline">
            Ler mais →
          </span>
        </div>
      </article>
    </Link>
  )
}

export default FeedCard
