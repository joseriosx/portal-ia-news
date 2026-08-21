/**
 * VerOriginalButton.tsx — Portal de Notícias IA
 * Botão que abre url_original em nova aba.
 * 
 * Props:
 * - url: string - URL do artigo original
 * - titulo?: string - título para o link (tooltip/accessibility)
 * - className?: string - classes adicionais
 */

import { useEffect, useRef } from 'react'

interface VerOriginalButtonProps {
  url: string
  titulo?: string
  className?: string
}

const VerOriginalButton: React.FC<VerOriginalButtonProps> = ({
  url,
  titulo,
  className,
}) => {
  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault()
    const win = window.open(url, '_blank', {
     noopener: true,
      noreferrer: true,
      width: '800',
      height: '600',
    })
    if (win) {
      win.focus()
    } else {
      // Fallback: permitir navegação normal se popup bloqueado
      window.location.href = url
    }
  }

  return (
    <button
      onClick={handleClick}
      className={`btn-ver-original ${className || ''} text-sm font-medium text-primary hover:underline`}
      aria-label={titulo ? `Ver original: ${titulo}` : 'Ver original'}
    >
      Ver original
    </button>
  )
}

export { VerOriginalButton }