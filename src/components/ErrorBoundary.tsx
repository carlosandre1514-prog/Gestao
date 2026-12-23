import { Component, type ReactNode } from 'react'
import { Download, RotateCcw, TriangleAlert } from 'lucide-react'
import { exportBackup } from '../lib/db'
import { shareOrDownload } from '../lib/share'

type Props = { children: ReactNode; /** Só uma área do app: o menu continua funcionando. */ area?: boolean }
type State = { error: Error | null; msg: string }

/** Se algo quebrar, a pessoa vê o que fazer e consegue salvar os dados — nunca uma tela vazia. */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, msg: '' }
  static getDerivedStateFromError(error: Error) { return { error } }
  rescue = async () => {
    try { await shareOrDownload(await exportBackup()); this.setState({ msg: 'Cópia salva.' }) }
    catch (e) { if ((e as Error).name !== 'AbortError') this.setState({ msg: 'Não consegui gerar a cópia agora.' }) }
  }
  render() {
    const { error, msg } = this.state
    if (!error) return this.props.children
    return <div className={this.props.area ? 'panel glass crash' : 'crash full'} role="alert">
      <TriangleAlert size={34}/>
      <h1>{this.props.area ? 'Esta parte do app travou' : 'O app encontrou um problema'}</h1>
      <p>Seus dados continuam salvos neste aparelho. Recarregue para continuar; se quiser garantir, baixe uma cópia antes.</p>
      <div className="crash-actions">
        <button className="button primary" onClick={() => location.reload()}><RotateCcw size={16}/> Recarregar</button>
        <button className="button secondary" onClick={() => void this.rescue()}><Download size={16}/> Salvar uma cópia dos dados</button>
      </div>
      {msg && <p>{msg}</p>}
      <details><summary>Detalhe técnico</summary><code>{error.name}: {error.message}</code></details>
    </div>
  }
}
