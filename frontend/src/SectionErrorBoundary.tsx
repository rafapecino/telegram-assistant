import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';

type Props = {
  /** Nombre de la sección, para el aviso y para localizar el fallo en la consola. */
  label: string;
  /** Se espera antes de volver a pintar: así «Reintentar» pide datos nuevos y no repite el mismo fallo al instante. */
  onRetry?: () => Promise<unknown> | void;
  /** Función y no elementos: así el JSX de la sección se calcula dentro de la barrera (ver `RenderInsideBoundary`). */
  children: () => ReactNode;
};

type State = { hasError: boolean; isRetrying: boolean };

/**
 * Con `<Barrera>{jsx}</Barrera>`, el JSX (con sus `.map` y formatos de fechas) se calcularía en el render del padre,
 * antes de que exista la barrera, y un dato roto la saltaría. Como componente aparte, lanza dentro de ella.
 */
function RenderInsideBoundary({ render }: { render: () => ReactNode }) {
  return <>{render()}</>;
}

/**
 * Un dato con forma inesperada lanza al pintar y React desmonta todo el árbol: sin esto, la página queda en blanco.
 * La barrera contiene el fallo en la sección: el menú y el resto del panel siguen vivos. Se usa con `key={section}`
 * para que cambiar de sección empiece limpio.
 */
export class SectionErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, isRetrying: false };

  static getDerivedStateFromError(): Partial<State> {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // El aviso es genérico a propósito (puede salir texto técnico o datos del usuario); el detalle queda en la consola.
    console.error(`Error al pintar la sección «${this.props.label}»`, error, info.componentStack);
  }

  retry = async () => {
    this.setState({ isRetrying: true });
    try {
      await this.props.onRetry?.();
    } finally {
      this.setState({ hasError: false, isRetrying: false });
    }
  };

  render() {
    if (!this.state.hasError) return <RenderInsideBoundary render={this.props.children} />;
    return (
      <div className="alert section-error" role="alert">
        <AlertCircle size={18} aria-hidden="true" />
        <span>Algo ha fallado al mostrar «{this.props.label}». El resto del panel sigue funcionando.</span>
        <button className="retry" disabled={this.state.isRetrying} onClick={() => void this.retry()}>
          {this.state.isRetrying ? 'Reintentando…' : 'Reintentar'}
        </button>
      </div>
    );
  }
}
