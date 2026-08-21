/**
 * PartialAlert.tsx — Portal de Notícias IA
 * Aviso exibido quando o conteúdo da notícia é parcial (não é integral).
 * Sempre mostra o link original para leitura completa.
 */

import { Noticia } from '../types/news'

interface PartialAlertProps {
  noticia: Noticia
  showOriginal?: boolean
}

const PartialAlert: React.FC<PartialAlertProps> = ({
  noticia,
  showOriginal = true,
}) => {
  if (!noticia.parcial) return null

  return (
    <div className="partial-alert p-4 rounded bg-amber-50 border border-amber-200 mb-4">
      <div className="flex items-start gap-3">
        {/* Ícone de aviso */}
        <div className="mt-1 flex-shrink-0">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M10.293 3.293a1 1 0 011.414 0l7 7a1 1 0 010 1.414l-7 7a1 1 0 01-1.414-1.414L13.694 11H7a1 1 0 110-2h6.694l-2.707-2.707z" />
            <path d="M9 17h6v2H9v-2zm3-5h-2v2h2v-2zm0 4h-2v2h2v-2zm0 4h-2v2h2v-2zm-6 4h2v-2H9v2zm3-8v-2h2v2H9v-2zm0 4v-2h2v2H9v-2z" />
          </svg>
        </div>

        <div>
          <p className="font-medium text-amber-800">
            Conteúdo parcial
          </p>
          <p className="text-sm text-amber-600">
            Este resumo não contém o conteúdo integral. <a
              href={noticia.url_original}
              target="_blank"
              rel="noopener noreferrer"
              className="underline text-amber-600 hover:text-amber-800"
            >
              Leia a notícia original
            </a>
          </p>
        </div>
      </div>
    </div>
  )
}

export { PartialAlert }