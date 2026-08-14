import { getBoard } from '@/lib/service';
import App from './ui/App';

/**
 * A primeira leitura acontece no servidor, então a fila já chega pronta na primeira
 * pintura: nada de tela vazia piscando antes do conteúdo. Daí em diante o cliente
 * conversa com as rotas, e cada mutação devolve o board inteiro de volta.
 */
export const dynamic = 'force-dynamic';

export default async function Home() {
  const board = await getBoard(new Date());
  return <App initial={board} />;
}
