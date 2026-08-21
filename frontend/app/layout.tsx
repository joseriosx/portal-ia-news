import './globals.css';

export const metadata = {
  title: 'Portal de Notícias IA',
  description:
    'Agregador de notícias com tradução IA, categorização e relevância em tempo real.',
  keywords: ['IA', 'Notícias', 'Tradução', 'Inovação', 'Tecnologia'],
  authors: [{ name: 'Equipe cao' }],
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="pt-BR">
      <body className="font-sans antialiased bg-slate-50 text-slate-900">
        {children}
      </body>
    </html>
  );
}