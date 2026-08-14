import './globals.css';
import type { Metadata, Viewport } from 'next';

export const metadata: Metadata = {
  title: 'Plano de Domínio',
  description: 'O que estudar agora, e por quê.',
};

/** Tema escuro fixo, sem alternador — a decisão é do plano, não da sessão. */
export const viewport: Viewport = {
  themeColor: '#191919',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
